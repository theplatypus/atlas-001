import { afterEach, describe, expect, it } from 'vitest';
import { createRowPool, serveRows } from '../../src/lib/world/parallel/pool.js';
import type { PoolPort, PoolReply, PoolRequest } from '../../src/lib/world/parallel/pool.js';
import { ROW_KERNELS } from '../../src/lib/world/parallel/kernels.js';
import {
	bandsFor,
	joinBands,
	onePass,
	runInline,
	runOnPool,
	runRows,
	setRowPoolFactory,
	THREADED_CELLS
} from '../../src/lib/world/parallel/rows.js';
import type { RowKernel, RowPass, RowPool } from '../../src/lib/world/parallel/rows.js';
import { createWorld, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';

/**
 * A pool of `size` pretend threads in this one: every message is cloned and
 * delivered later, as between real threads, and each thread keeps its own
 * jobs and memo. Only the timing is not a real thread's.
 */
function pretendPool(size: number): {
	pool: RowPool;
	bands: () => number;
	kernels: Set<string>;
} {
	let served = 0;
	const kernels = new Set<string>();
	const ports: PoolPort[] = Array.from({ length: size }, () => {
		let reply: (message: PoolReply) => void = () => {};
		const handle = serveRows((message) => {
			if (!('error' in message)) served++;
			const copy = structuredClone(message);
			setTimeout(() => reply(copy), 0);
		});
		return {
			post(message: PoolRequest) {
				if (message.type === 'job') kernels.add(message.kernel);
				const copy = structuredClone(message);
				setTimeout(() => handle(copy), 0);
			},
			listen(onMessage) {
				reply = onMessage;
			},
			terminate() {}
		};
	});
	return { pool: createRowPool(ports), bands: () => served, kernels };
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

	it('join rows of different lengths where each starts', () => {
		const joined = joinBands(
			[
				{ from: 1, to: 3, out: { at: Float64Array.of(3, 4, 5) } },
				{ from: 0, to: 1, out: { at: Float64Array.of(1, 2) } }
			],
			1,
			3,
			// Two values, then none, then three.
			Int32Array.of(0, 2, 2, 5)
		);
		expect(Array.from(joined.at!)).toEqual([1, 2, 3, 4, 5]);
	});
});

/** A pass that doubles its row numbers, two values a row. */
const doubles: RowKernel<never> = (_shared, from, to) => ({
	twice: Float64Array.from({ length: 2 * (to - from) }, (_, i) => 2 * (from + (i >> 1)))
});
const pass = (rows: number): RowPass => ({
	name: 'doubles',
	kernel: doubles,
	shared: {},
	rows,
	width: 2
});

describe('a pool that cannot run a pass', () => {
	/** Threads that take jobs and never answer; `fail` makes the first one die. */
	const silentPool = () => {
		const errors: Array<(error: Error) => void> = [];
		const ports: PoolPort[] = Array.from({ length: 2 }, () => ({
			post() {},
			listen(_onMessage, onError) {
				errors.push(onError);
			},
			terminate() {}
		}));
		return { pool: createRowPool(ports), fail: () => errors[0]!(new Error('thread died')) };
	};

	it('gives an empty grid without waiting for its threads', async () => {
		const { pool } = silentPool();
		expect(await runOnPool(onePass(pass(0)), pool)).toEqual({ twice: new Float64Array(0) });
		expect(await pool.run('doubles', {}, 0)).toEqual([]);
	});

	it('runs the kernel here when a thread dies, then and later', async () => {
		const { pool, fail } = silentPool();
		const whole = runInline(onePass(pass(5)));
		const waiting = runOnPool(onePass(pass(5)), pool);
		fail();
		expect(await waiting).toEqual(whole);
		expect(await runOnPool(onePass(pass(5)), pool)).toEqual(whole);
	});

	it('is not asked for light work on a small grid', async () => {
		const { pool, bands } = pretendPool(2);
		setRowPoolFactory(() => pool);
		expect(await runRows(onePass(pass(5)), THREADED_CELLS - 1)).toEqual(
			runInline(onePass(pass(5)))
		);
		expect(bands()).toBe(0);
	});
});

describe('the row pool', () => {
	it('gives a world identical to the bit to one computed inline', async () => {
		const inline = await outputHashes('region', 'row-pool');
		const { pool, bands } = pretendPool(3);
		setRowPoolFactory(() => pool);
		const pooled = await outputHashes('region', 'row-pool');
		expect(bands()).toBeGreaterThan(0);
		expect(pooled).toEqual(inline);
	}, 60_000);

	it('runs every kernel on a planet, with the same world to the bit', async () => {
		const inline = await outputHashes('planet', 'row-pool');
		const { pool, kernels } = pretendPool(3);
		setRowPoolFactory(() => pool);
		const pooled = await outputHashes('planet', 'row-pool');
		// Each is listed where the threads find it.
		expect([...kernels].sort()).toEqual(Object.keys(ROW_KERNELS).sort());
		expect(pooled).toEqual(inline);
	}, 120_000);

	it('passes a kernel’s error back to the caller', async () => {
		const { pool } = pretendPool(2);
		await expect(pool.run('noSuchKernel', {}, 4)).rejects.toThrow('Unknown row kernel');
	});
});
