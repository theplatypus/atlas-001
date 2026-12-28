import { describe, expect, it } from 'vitest';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import { computeFlow } from '../../src/lib/world/generation/flow/computeFlow.js';
import { channelCells } from '../../src/lib/world/generation/flow/mfd.js';
import type { FlowOutput, FlowParams } from '../../src/lib/world/generation/flow/types.js';
import { burnValleys } from '../../src/lib/world/skeleton/burn.js';
import type { SkeletonCurves } from '../../src/lib/world/skeleton/curves.js';

const grid = cubeSphereGrid(48);
const extent = { minX: -180, minY: -90, maxX: 180, maxY: 90 };
const at = grid.directions();

/** Routes water over ground given by a cell's direction, in metres; land is what lies above 0. */
function route(
	ground: (x: number, y: number, z: number) => number,
	params: Partial<FlowParams> = {},
	burned: { burn?: Float32Array; route?: Int32Array } = {}
): { height: Float32Array; land: Float32Array; flow: FlowOutput } {
	const height = Float32Array.from({ length: grid.cellCount }, (_, i) =>
		ground(at[3 * i]!, at[3 * i + 1]!, at[3 * i + 2]!)
	);
	const land = height.map((h) => (h > 0 ? 1 : 0));
	const flow = computeFlow({
		extent,
		grid: grid.spec,
		height,
		landMask: land,
		params: {
			fillEpsilon: 0.01,
			drainAtBorder: true,
			wander: 0,
			diffuseFlow: 0,
			channelArea: 2,
			...params
		},
		seed: 5,
		...burned
	});
	return { height, land, flow };
}

/** The cells water passes from a cell down to its outlet. */
function pathFrom(i: number, { direction }: FlowOutput): number[] {
	const path = [i];
	while (direction[i]! > 0) {
		i = grid.neighbour(i, direction[i]!);
		path.push(i);
		if (path.length > grid.cellCount) throw new Error('water goes round in circles');
	}
	return path;
}

const faceOf = (i: number) => Math.floor(i / (48 * 48));
const lonLat = (i: number) => grid.lonLatOf(i, [0, 0]);

/** Rough ground with seas, the same whatever the grid. */
const rough = (x: number, y: number, z: number) =>
	900 * Math.sin(3 * x + 1) * Math.cos(4 * y - 2) +
	500 * Math.sin(5 * z + 2 * x) +
	60 * Math.sin(31 * x + 17 * y) +
	45 * Math.cos(29 * z - 23 * y);

describe('water on a planet', () => {
	it('crosses the pole', () => {
		// Land above 70 degrees north, falling from longitude 0 over the pole to
		// longitude 180, with a rim along its shore but at the low end.
		const { flow, land } = route((x, _y, z) => {
			const lat = (Math.asin(z) * 180) / Math.PI;
			if (lat < 70) return -100;
			const rim = lat < 74 && x > -0.2 ? 2000 : 0;
			return 400 + 1000 * x + rim;
		});
		const from = grid.cellAt(5, 78);
		const path = pathFrom(from, flow);
		const highest = Math.max(...path.map((i) => lonLat(i)[1]));
		expect(highest).toBeGreaterThan(87);
		const end = path.at(-1)!;
		expect(land[end]).toBe(0);
		expect(Math.abs(lonLat(end)[0])).toBeGreaterThan(90);
		// Nothing drains off an edge: there is none.
		for (let i = 0; i < grid.cellCount; i++)
			if (land[i] === 1) expect(flow.direction[i]).toBeGreaterThan(0);
	});

	it.each([0, 1])('crosses the edges between faces and keeps the water, diffuse flow %f', (d) => {
		const { flow, land } = route(rough, { diffuseFlow: d });
		let crossing = 0;
		let landCells = 0;
		let out = 0;
		const upstream = new Float64Array(grid.cellCount);
		for (let i = 0; i < grid.cellCount; i++) {
			if (land[i] === 0) {
				out += flow.accumulation[i]!;
				continue;
			}
			landCells++;
			// The steepest way down, by the straight line over the ground.
			let best = 0;
			let steepest = 0;
			for (let k = 1; k <= 8; k++) {
				const j = grid.neighbour(i, k);
				if (j < 0) continue;
				const apart = Math.hypot(
					at[3 * i]! - at[3 * j]!,
					at[3 * i + 1]! - at[3 * j + 1]!,
					at[3 * i + 2]! - at[3 * j + 2]!
				);
				const slope = (flow.filled[i]! - flow.filled[j]!) / apart;
				if (slope > steepest * (1 + 1e-6)) {
					steepest = slope;
					best = j;
				}
			}
			const to = grid.neighbour(i, flow.direction[i]!);
			if (faceOf(best) !== faceOf(i)) {
				crossing++;
				expect(to).toBe(best);
			}
			upstream[to] = upstream[to]! + flow.accumulation[i]!;
		}
		expect(crossing).toBeGreaterThan(100);
		expect(Math.abs(out / landCells - 1)).toBeLessThan(1e-4);
		if (d === 0)
			for (let i = 0; i < grid.cellCount; i++)
				expect(Math.abs(flow.accumulation[i]! - upstream[i]! - land[i]!)).toBeLessThan(0.5);
	});

	it.each([0, 1])('drains evenly round a corner of the cube, diffuse flow %f', (diffuseFlow) => {
		// A basin about the corner between faces 0, 1 and 4, with a small sea at its bottom.
		const s = 1 / Math.sqrt(3);
		const { flow, land } = route((x, y, z) => 4000 * (1 - (x + y + z) * s) - 20, { diffuseFlow });
		const into = new Map<number, number>();
		for (let i = 0; i < grid.cellCount; i++) {
			if (land[i] === 1) continue;
			into.set(faceOf(i), (into.get(faceOf(i)) ?? 0) + flow.accumulation[i]!);
		}
		expect([...into.keys()].sort()).toEqual([0, 1, 4]);
		const all = [...into.values()].reduce((a, b) => a + b);
		for (const share of into.values()) expect(share / all).toBeCloseTo(1 / 3, 1);
	});

	it.each([0, 0.01])(
		'drains every land cell to the sea, at a fill epsilon of %f',
		(fillEpsilon) => {
			const { flow, land } = route(rough, { fillEpsilon });
			const drains = new Uint8Array(land.map((v) => 1 - v));
			for (let i = 0; i < grid.cellCount; i++) {
				if (drains[i]) continue;
				const path = pathFrom(i, flow);
				expect(land[path.at(-1)!]).toBe(0);
				for (const j of path) drains[j] = 1;
			}
		}
	);

	it('gathers in the lowest cell of a planet with no sea', () => {
		const { flow, height } = route((x, y, z) => rough(x, y, z) + 3000);
		const lowest = height.indexOf(height.reduce((a, b) => Math.min(a, b)));
		expect(flow.direction.reduce((n, d) => n + (d === 0 ? 1 : 0), 0)).toBe(1);
		expect(flow.direction[lowest]).toBe(0);
		expect(flow.accumulation[lowest]).toBe(grid.cellCount);
	});

	it('counts areas in square degrees by the sphere', () => {
		expect(channelCells(grid, 41252.96)).toBeCloseTo(grid.cellCount, 0);
	});

	it('follows a valley over the edge between two faces and over a corner', () => {
		const along: [number, number][] = [
			[20, 30],
			[35, 33],
			[44, 34.5],
			[52, 38],
			[60, 50],
			[80, 62]
		];
		// Curves run from the mouth up.
		const points = [...along].reverse();
		const curves: SkeletonCurves = {
			spacingKm: 0,
			valleys: {
				offsets: Int32Array.of(0, points.length),
				x: Float64Array.from(points, (p) => p[0]),
				y: Float64Array.from(points, (p) => p[1]),
				z: Float32Array.from(points, (_, k) => 100 + 100 * k),
				salt: Int32Array.of(1),
				area: Float32Array.from(points, (_, k) => 100 - k),
				glacial: new Float32Array(points.length),
				order: Int32Array.of(1)
			},
			ridges: {
				offsets: Int32Array.of(0),
				x: new Float64Array(0),
				y: new Float64Array(0),
				z: new Float32Array(0),
				salt: new Int32Array(0)
			}
		};
		const burned = burnValleys(curves, grid);
		const cells = burned.cells[0]!;
		expect(new Set(Array.from(cells, faceOf))).toEqual(new Set([0, 1, 4]));
		for (let k = 1; k < cells.length; k++) {
			const beside = Array.from({ length: 8 }, (_, d) => grid.neighbour(cells[k - 1]!, d + 1));
			expect(beside).toContain(cells[k]);
		}
		// High ground everywhere but a sea about the valley's mouth.
		const mouth = grid.cellAt(80, 62);
		const [mx, my, mz] = [at[3 * mouth]!, at[3 * mouth + 1]!, at[3 * mouth + 2]!];
		const { flow } = route(
			(x, y, z) => (x * mx + y * my + z * mz > 0.997 ? -50 : 2000 + 100 * x),
			{},
			{ burn: burned.bed, route: burned.route }
		);
		const path = pathFrom(cells[0]!, flow);
		const inValley = new Set(cells);
		const until = path.findIndex((i) => !inValley.has(i));
		expect(until < 0 ? path.length : until).toBeGreaterThan(0.85 * cells.length);
	});
});
