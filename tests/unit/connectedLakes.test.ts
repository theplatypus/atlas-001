import { describe, expect, it } from 'vitest';
import { BENCH_SEEDS } from '../../src/lib/world/bench/benchmark.js';
import { gridOf } from '../../src/lib/world/fields/grid.js';
import type { GridSpec } from '../../src/lib/world/fields/grid.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import type { RiverNodeAttributes } from '../../src/lib/world/generation/steps/rivers.js';
import type { LakeAttributes } from '../../src/lib/world/generation/steps/water.js';
import { computeWater } from '../../src/lib/world/generation/water/computeWater.js';
import {
	FIELD_FLOW_DIRECTION,
	FIELD_LAKES,
	GRAPH_LAKES,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import { createWorld, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { lakePieces, lakesInPieces } from './helpers/lakePieces.js';

const EAST = 5;
const NORTH = 2;
const SOUTH = 7;
const RIM = 100;

const flat = (width: number, height: number): GridSpec => ({
	kind: 'lonlat',
	width,
	height,
	extent: { minX: 0, minY: 0, maxX: width, maxY: height }
});

/** Cells from a drawing: a digit is a lake's number, anything else dry. */
const drawn = (rows: string[]): number[] =>
	rows.flatMap((row) => [...row].map((c) => Number(c) || 0));

/**
 * A basin from a drawing of its ground, a digit for tens of metres and `#` for
 * the rim, which is 100 m high and spills at 95. Its floor runs to the middle
 * row and east along it, out of the last column but one into the sea. As much
 * water as `inflow` cells of its floor evaporate reaches it.
 */
function basin(rows: string[], inflow: number, sillErosion = 0) {
	const width = rows[0]!.length + 1;
	const height = rows.length;
	const middle = height >> 1;
	const cells = width * height;
	const elevation = new Float32Array(cells).fill(-10);
	const filled = new Float32Array(cells).fill(-10);
	const direction = new Float32Array(cells);
	const landMask = new Float32Array(cells);
	const precipitation = new Float32Array(cells);
	const evaporation = new Float32Array(cells);
	rows.forEach((row, r) =>
		[...row].forEach((c, col) => {
			const i = r * width + col;
			const floor = c !== '#';
			landMask[i] = 1;
			elevation[i] = floor ? Number(c) * 10 : RIM;
			filled[i] = floor ? RIM - 5 : RIM;
			direction[i] = !floor || r === middle ? EAST : r < middle ? SOUTH : NORTH;
			// Open water loses exactly one cell of reference runoff here.
			if (floor) evaporation[i] = 450 / 1.2;
		})
	);
	precipitation[middle * width] = 450 * inflow;
	const grid = flat(width, height);
	const out = computeWater({
		grid,
		direction,
		elevation,
		filled,
		landMask,
		precipitation,
		evaporation,
		params: { climateInfluence: 1, channelLoss: 0, sillErosion }
	});
	const lake = Array.from(out.lake, (id) => id + 1);
	return { ...out, lake, width, height, pieces: lakePieces(lake, grid) };
}

describe('counting the pieces of a lake', () => {
	it('finds one in a square, and two where cells only touch at a corner', () => {
		expect(lakePieces(drawn(['....', '.11.', '.11.']), flat(4, 3))).toEqual(new Map([[1, 1]]));
		expect(lakePieces(drawn(['1...', '.1..', '.22.']), flat(4, 3))).toEqual(
			new Map([
				[1, 2],
				[2, 1]
			])
		);
	});

	it('joins them across the antimeridian of a planet, and nowhere else', () => {
		const across = drawn(['1..1', '1..1']);
		const planet: GridSpec = {
			kind: 'lonlat',
			width: 4,
			height: 2,
			extent: { minX: -180, minY: -90, maxX: 180, maxY: 90 }
		};
		expect(lakePieces(across, planet).get(1)).toBe(1);
		expect(lakePieces(across, flat(4, 2)).get(1)).toBe(2);
	});
});

describe('a lake is one body of water', () => {
	it('is one round patch of a level floor, as large as its water allows', () => {
		const floor = `#${'0'.repeat(30)}#`;
		const rows = ['#'.repeat(32), ...Array.from({ length: 13 }, () => floor), '#'.repeat(32)];
		const { lakes, lake, pieces, width } = basin(rows, 69.5);
		expect(lakes).toHaveLength(1);
		expect(lakes[0]).toMatchObject({ kind: 'saline', cells: 70, outflow: 0 });
		expect(pieces.get(1)).toBe(1);
		// Round, not a strip along one side: about as tall as it is wide.
		const covered = lake.flatMap((id, i) => (id ? [i] : []));
		const across = covered.map((i) => i % width);
		const down = covered.map((i) => Math.floor(i / width));
		const wide = Math.max(...across) - Math.min(...across) + 1;
		const tall = Math.max(...down) - Math.min(...down) + 1;
		expect(Math.max(wide, tall) / Math.min(wide, tall)).toBeLessThan(1.5);
	});

	it('starts on the broadest of the lowest ground, not in a pocket as low', () => {
		const { lakes, lake, width } = basin(
			['##########', '#05000000#', '#55000000#', '#55000000#', '##########'],
			9.5
		);
		expect(lakes).toHaveLength(1);
		expect(lakes[0]).toMatchObject({ kind: 'saline', cells: 10, level: 0 });
		expect(lake[1 * width + 1]).toBe(0);
	});

	it('gives each of two hollows a lake, with its own level and its own name', () => {
		// The overflow cuts the rim to below the 80 m of ground between them. The
		// basin drains through the smaller, which comes first.
		const { lakes, lake, pieces, width } = basin(
			['##########', '#00008111#', '#00008111#', '#00008122#', '##########'],
			200,
			20
		);
		expect(lakes.map((l) => [l.kind, l.cells, l.level])).toEqual([
			['fresh', 9, 20],
			['fresh', 12, 0]
		]);
		expect([...pieces.values()]).toEqual([1, 1]);
		expect(lake[1 * width + 1]).not.toBe(lake[1 * width + 6]);
		expect(new Set(lakes.map((l) => l.key)).size).toBe(2);
	});

	it('lets the pool a basin drains through stand for it, though another is bigger', () => {
		// The exit is the last floor cell of the middle row: the lowest cell of
		// the small pool, whose own name would be the basin's.
		const { lakes, lake, width } = basin(
			['##########', '#00000811#', '#00000810#', '#00000811#', '##########'],
			200,
			20
		);
		const exit = 2 * width + 8;
		expect(lakes.map((l) => l.cells)).toEqual([6, 15]);
		expect(lakes[0]!.key).toBe(exit);
		expect(lake[exit]).toBe(1);
		expect(lakes[0]!.outflow).toBeGreaterThan(0);
		expect(lakes[1]).toMatchObject({ inflow: 0, outflow: 0 });
		expect(lakes[1]!.key).not.toBe(exit);
	});

	it('keeps no pool too small to show, nor joins two over a corner', () => {
		const { lakes, pieces } = basin(
			['########', '#000####', '#00000##', '#000##11', '########'],
			200
		);
		expect(lakes).toHaveLength(1);
		expect([...pieces.values()]).toEqual([1]);
	});

	for (const preset of WORLD_PRESETS)
		it(`holds on every ${preset.id}`, async () => {
			for (const seed of BENCH_SEEDS) {
				const world = createWorld({ seed, extent: preset.extent });
				await runStale(world);
				const at = `${preset.id} ${seed}`;
				expect(lakesInPieces(world), at).toEqual([]);

				const lakes = new Map<number, LakeAttributes>();
				world.graphs.require(GRAPH_LAKES).forEachNode((id, raw) => {
					const lake = raw as unknown as LakeAttributes;
					lakes.set(lake.index, lake);
					const { coordinates } = world.geometries.get(lake.geometryId) as {
						coordinates: Position[][][];
					};
					// Outlines are cut where they cross the antimeridian, and only there.
					const cut = (polygon: Position[][]) => polygon[0]!.some(([x]) => Math.abs(x) === 180);
					expect(coordinates.length === 1 || coordinates.every(cut), `${at} ${id}`).toBe(true);
				});
				const stored = world.fields.require(FIELD_LAKES);
				expect(lakes.size, at).toBe(Math.max(...new Set(stored.data)));

				// Every river that water leaving an open lake starts, starts in it.
				const flow = world.fields.require(FIELD_FLOW_DIRECTION);
				const grid = gridOf(flow.grid.spec);
				const leaves = new Set<number>();
				for (let i = 0; i < grid.cellCount; i++) {
					if (lakes.get(stored.data[i]! - 1)?.kind !== 'fresh') continue;
					const j = grid.neighbour(i, flow.data[i]!);
					if (j >= 0 && stored.data[j] === 0) leaves.add(j);
				}
				world.graphs.require(GRAPH_RIVERS).forEachNode((id, raw) => {
					const node = raw as unknown as RiverNodeAttributes;
					const [, row, column] = /^rv_r(\d+)c(\d+)$/.exec(id) ?? [];
					if (node.kind !== 'source' || row === undefined) return;
					const cell = Number(row) * grid.columns + Number(column);
					if (leaves.has(cell)) expect(node.lake, `${at} ${id}`).toBeDefined();
				});
			}
		});
});
