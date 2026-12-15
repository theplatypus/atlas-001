import { afterEach, describe, expect, it } from 'vitest';
import { createRowPool, serveRows } from '../../src/lib/world/parallel/pool.js';
import type { PoolPort, PoolReply, PoolRequest } from '../../src/lib/world/parallel/pool.js';
import { bandsFor, joinBands, setRowPoolFactory } from '../../src/lib/world/parallel/rows.js';
import type { RowPool } from '../../src/lib/world/parallel/rows.js';
import { createWorld, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';

/**
 * A pool of `size` pretend threads in this one: every message is cloned and
 * delivered later, as between real threads, and each thread keeps its own
 * jobs and memo. Only the timing is not a real thread's.
 */
function pretendPool(size: number): { pool: RowPool; bands: () => number } {
	let served = 0;
	const ports: PoolPort[] = Array.from({ length: size }, () => {
		let reply: (message: PoolReply) => void = () => {};
		const handle = serveRows((message) => {
			if (!('error' in message)) served++;
			const copy = structuredClone(message);
			setTimeout(() => reply(copy), 0);
		});
		return {
			post(message: PoolRequest) {
				const copy = structuredClone(message);
				setTimeout(() => handle(copy), 0);
			},
			listen(onMessage) {
				reply = onMessage;
			},
			terminate() {}
		};
	});
	return { pool: createRowPool(ports), bands: () => served };
}

/** Every stage's output hashes once a world of `preset` is generated from `seed`. */
async function outputHashes(preset: string, seed: string): Promise<Record<string, string>> {
	const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
	const world = createWorld({ seed, extent });
	await runStale(world);
	const hashes: Record<string, string> = {};
	for (const [step, provenance] of Object.entries(world.pipeline.provenance))
		for (const [output, hash] of Object.entries(provenance.outputHashes))
			hashes[`${step}.${output}`] = hash;
	return hashes;
}

afterEach(() => setRowPoolFactory(undefined));

describe('row bands', () => {
	it('cover every row once, in order', () => {
		for (const [rows, size] of [
			[1, 4],
			[7, 3],
			[725, 10],
			[100, 1]
		] as const) {
			const bands = bandsFor(rows, size);
			expect(bands[0]![0]).toBe(0);
			expect(bands.at(-1)![1]).toBe(rows);
			for (let k = 1; k < bands.length; k++) expect(bands[k]![0]).toBe(bands[k - 1]![1]);
			for (const [from, to] of bands) expect(to).toBeGreaterThan(from);
		}
	});

	it('join into whole grids, with one value a row for per-row outputs', () => {
		const joined = joinBands(
			[
				{ from: 2, to: 3, out: { cell: Float32Array.of(5, 6), most: Float64Array.of(6) } },
				{ from: 0, to: 2, out: { cell: Float32Array.of(1, 2, 3, 4), most: Float64Array.of(2, 4) } }
			],
			2,
			3
		);
		expect(Array.from(joined.cell!)).toEqual([1, 2, 3, 4, 5, 6]);
		expect(joined.cell).toBeInstanceOf(Float32Array);
		expect(Array.from(joined.most!)).toEqual([2, 4, 6]);
	});
});

describe('the row pool', () => {
	it('gives a world identical to the bit to one computed inline', async () => {
		const inline = await outputHashes('region', 'row-pool');
		const { pool, bands } = pretendPool(3);
		setRowPoolFactory(() => pool);
		const pooled = await outputHashes('region', 'row-pool');
		// Every kernel ran on the pool, so each is listed where its threads find it.
		expect(bands()).toBeGreaterThan(0);
		expect(pooled).toEqual(inline);
	}, 60_000);

	it('passes a kernel’s error back to the caller', async () => {
		const { pool } = pretendPool(2);
		await expect(pool.run('noSuchKernel', {}, 4)).rejects.toThrow('Unknown row kernel');
	});
});
