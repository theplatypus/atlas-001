import { beforeAll, describe, expect, it } from 'vitest';
import { createWorldDetail, snapshotForDetail } from '../../src/lib/world/detail/index.js';
import type { DetailSnapshot, WorldDetail } from '../../src/lib/world/detail/index.js';
import type { CubeSphereGrid } from '../../src/lib/world/fields/cubeSphere.js';
import { KM_PER_DEGREE } from '../../src/lib/world/fields/lonLatGrid.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { GLOBE_EXTENT } from '../../src/lib/world/model/planetGrid.js';
import { FIELD_HEIGHT, FIELD_LAKES, FIELD_LAND_MASK } from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';

const RADIANS = Math.PI / 180;
const place = ([lon, lat]: Position): [number, number, number] => [
	Math.cos(lat * RADIANS) * Math.cos(lon * RADIANS),
	Math.cos(lat * RADIANS) * Math.sin(lon * RADIANS),
	Math.sin(lat * RADIANS)
];
const lonLat = ([x, y, z]: number[]): Position => [
	Math.atan2(y!, x!) / RADIANS,
	Math.atan2(z!, Math.hypot(x!, y!)) / RADIANS
];
/** Degrees of arc between two places. */
const apart = (a: Position, b: Position): number => {
	const [p, q] = [place(a), place(b)];
	return (2 * Math.asin(Math.hypot(...p.map((v, c) => v - q[c]!)) / 2)) / RADIANS;
};
const fromLine = (p: Position, line: Position[]): number => {
	const at = place(p);
	let best = Infinity;
	for (let i = 1; i < line.length; i++) {
		const [a, b] = [place(line[i - 1]!), place(line[i]!)];
		const d = b.map((v, c) => v - a[c]!);
		const long = d.reduce((s, v) => s + v * v, 0);
		const dot = d.reduce((s, v, c) => s + v * (at[c]! - a[c]!), 0);
		const t = long > 0 ? Math.min(1, Math.max(0, dot / long)) : 0;
		best = Math.min(best, Math.hypot(...at.map((v, c) => v - a[c]! - t * d[c]!)));
	}
	return best / RADIANS;
};

describe('the detail of a planet', () => {
	let world: World;
	let snapshot: DetailSnapshot;
	let detail: WorldDetail;
	let grid: CubeSphereGrid;
	let cell: number;
	beforeAll(async () => {
		// Land over both poles.
		world = createWorld({ seed: 'bench-2', extent: GLOBE_EXTENT });
		await runStale(world);
		snapshot = snapshotForDetail(world);
		detail = createWorldDetail(snapshot);
		grid = world.fields.require(FIELD_HEIGHT).grid as CubeSphereGrid;
		cell = grid.cellSize;
	});

	it('follows the grid in its level of detail', () => {
		expect(cell).toBeCloseTo(0.234, 3);
		expect(detail.levelForZoom(detail.thresholdZoom)).toBe(1);
		expect(cell * 512 * (2 ** detail.thresholdZoom / 360)).toBeGreaterThan(8);
	});

	it('matches the stored land at every cell within 5 degrees of a pole at level 0', () => {
		const mask = landFromElevation(world, grid.columns, grid.rows);
		expect(mask.length).toBe(world.fields.require(FIELD_LAND_MASK).data.length);
		let cells = 0;
		let wrong = 0;
		const at: Position = [0, 0];
		for (let i = 0; i < mask.length; i++) {
			const [x, y] = grid.lonLatOf(i, at);
			if (Math.abs(y) < 85) continue;
			cells++;
			if (detail.isLand(x, y, 0) !== mask[i]! >= 0.5) wrong++;
		}
		expect(cells).toBeGreaterThan(2500);
		expect(wrong).toBe(0);
	});

	it('has no step in its elevation across the edges of faces and round their corners', () => {
		// Across an edge, from a place on it: the two faces' middles give the way.
		const ways: [number[], number[]][] = [];
		for (const t of [-0.9, -0.55, -0.1, 0.35, 0.72, 0.97]) {
			for (const [a, b, along] of [
				[
					[1, 0, 0],
					[0, 1, 0],
					[0, 0, 1]
				],
				[
					[0, 1, 0],
					[-1, 0, 0],
					[0, 0, 1]
				],
				[
					[1, 0, 0],
					[0, 0, 1],
					[0, 1, 0]
				],
				[
					[0, -1, 0],
					[0, 0, 1],
					[1, 0, 0]
				],
				[
					[-1, 0, 0],
					[0, 0, -1],
					[0, 1, 0]
				],
				[
					[0, 1, 0],
					[0, 0, -1],
					[1, 0, 0]
				]
			])
				ways.push([a!.map((v, c) => v + b![c]! + t * along![c]!), a!.map((v, c) => b![c]! - v)]);
		}
		let onLand = 0;
		for (const [edge, way] of ways) {
			const n = Math.hypot(...edge);
			const w = Math.hypot(...way);
			const at = (km: number) =>
				lonLat(edge.map((v, c) => v / n + ((way[c]! / w) * km * RADIANS) / KM_PER_DEGREE));
			const height = (km: number) => detail.elevation(...at(km), 6);
			// Where the coast is crossed the ground steps to 1 m either side of the sea.
			const steps: number[] = [];
			for (let k = -50; k < 50; k++) {
				const [h0, h1] = [height(k / 10), height((k + 1) / 10)];
				steps.push(h0 > 0 === h1 > 0 ? Math.abs(h1 - h0) : 0);
			}
			if (height(0) > 0) onLand++;
			const across = Math.max(steps[49]!, steps[50]!);
			const beside = Math.max(...steps.filter((_, k) => k !== 49 && k !== 50));
			expect(across).toBeLessThanOrEqual(2 * beside + 1e-6);
			// Nor right at the edge, where only the noise's own jumps are left:
			// some centimetres, on planes that the cube's edges happen to lie in.
			expect(Math.abs(height(1e-8) - height(-1e-8))).toBeLessThan(0.05);
		}
		expect(onLand).toBeGreaterThan(5);
	});

	it('answers the same from a view gathered for a tile, by an edge, a corner and a pole', () => {
		for (const [x, y] of [
			[45, 10],
			[135, 34.9],
			[-45, 35.2],
			[20, 84.5],
			[179.9, -60],
			...detail.rivers
				.filter((_, r) => r % 400 === 0)
				.map(({ points }) => points[points.length >> 1]!)
		] as Position[]) {
			const wide = 0.35 / Math.max(0.08, Math.cos(y * RADIANS));
			const box = { minX: x - wide, maxX: x + wide, minY: y - 0.35, maxY: y + 0.35 };
			const view = detail.within(box);
			for (let k = 0; k < 200; k++) {
				const px = box.minX + 2 * wide * ((k * 0.754877666) % 1);
				const py = box.minY + 0.7 * ((k * 0.569840291) % 1);
				expect(view.elevation(px, py, 5)).toBe(detail.elevation(px, py, 5));
			}
		}
	});

	it('keeps its rivers to their nodes and close to their lines, up to the poles', () => {
		let high = 0;
		let furthest = 0;
		detail.rivers.forEach(({ points, head, tail, distributary }, r) => {
			const north = Math.max(...points.map(([, y]) => Math.abs(y)));
			if (north < 75 && r % 40 !== 0) return;
			if (north > 80) high++;
			const line = detail.riverLine(r, 4);
			for (const [k, p] of line.entries()) {
				expect(Number.isFinite(p[0]) && Math.abs(p[1]) <= 90).toBe(true);
				if (k > 0 && Math.abs(p[1]) < 89) {
					expect(Math.abs(p[0] - line[k - 1]![0])).toBeLessThan(180);
					expect(apart(p, line[k - 1]!)).toBeLessThan(distributary ? 2 * cell : cell);
				}
			}
			if (line.length === 0) return;
			if (head === undefined) expect(apart(line[0]!, points[0]!)).toBeLessThan(1e-9);
			if (tail === undefined) expect(apart(line.at(-1)!, points.at(-1)!)).toBeLessThan(1e-9);
			for (let k = 0; k < line.length; k += 9) {
				// Past its ends it may be lengthened into water by up to a cell.
				const off = fromLine(line[k]!, points);
				if (head === undefined && tail === undefined) furthest = Math.max(furthest, off);
			}
		});
		expect(high).toBeGreaterThan(20);
		expect(furthest).toBeGreaterThan(0.02 * cell);
		expect(furthest).toBeLessThan(0.0901 * cell);
	});

	it('bends its rivers as much near a pole as near the equator', () => {
		/** How much longer the detailed lines are than the stored ones. */
		const longer = (from: number, to: number): number => {
			let stored = 0;
			let detailed = 0;
			const long = (line: Position[]) =>
				line.slice(1).reduce((sum, p, i) => sum + apart(line[i]!, p), 0);
			detail.rivers.forEach(({ points, valley, distributary, head, tail }, r) => {
				if (valley || distributary || head !== undefined || tail !== undefined) return;
				if (!points.every(([, y]) => Math.abs(y) >= from && Math.abs(y) <= to)) return;
				stored += long(points);
				detailed += long(detail.riverLine(r, 5));
			});
			expect(stored).toBeGreaterThan(5);
			return detailed / stored - 1;
		};
		const [low, high] = [longer(0, 40), longer(72, 88)];
		expect(low).toBeGreaterThan(0.005);
		expect(high / low).toBeGreaterThan(0.6);
		expect(high / low).toBeLessThan(1.7);
	});

	it('draws the same detailed border from both sides, waved alike near a pole', () => {
		const key = ([x, y]: Position) => {
			const [a, b, c] = place([x, y]);
			return `${a.toFixed(7)} ${b.toFixed(7)} ${c.toFixed(7)}`;
		};
		let shared = 0;
		let added = 0;
		for (const [a, b] of snapshot.neighbours) {
			const ringOf = (id: string) => snapshot.regions.find((r) => r.id === id)!.ring;
			if (Math.max(...ringOf(a).map(([, y]) => Math.abs(y))) < 78) continue;
			const stored = new Set(ringOf(b).map(key));
			const common = ringOf(a).filter((p) => stored.has(key(p)) && Math.abs(p[1]) < 89.9);
			if (common.length < 3) continue;
			const one = new Set(detail.regionRing(a, 3)!.map(key));
			const other = detail.regionRing(b, 3)!.map(key);
			// The points both rings hold: the stored ones they share, and many more.
			const both = other.filter((k) => one.has(k)).length;
			expect(both).toBeGreaterThanOrEqual(common.length);
			added += both - common.length;
			shared++;
		}
		expect(shared).toBeGreaterThan(10);
		expect(added).toBeGreaterThan(50 * shared);
	});

	it('is in some region everywhere, over the poles too', () => {
		for (const y of [90, 89.95, 87, -86, -89.99, -90, 45]) {
			for (let x = -180; x < 180; x += 47) {
				expect(detail.regionAt(x, y, 0), `${x} ${y}`).toBeDefined();
				expect(detail.regionAt(x, y, 3), `${x} ${y}`).toBeDefined();
			}
		}
	});

	it('keeps its lakes and sea ice as stored at level 0, and whole across the edges of faces', () => {
		const lakes = world.fields.require(FIELD_LAKES).data;
		const at: Position = [0, 0];
		let inside = 0;
		for (let i = 0; i < lakes.length; i++) {
			if (!(lakes[i]! > 0)) continue;
			const [x, y] = grid.lonLatOf(i, at);
			expect(detail.lakeAt(x, y, 0), `${x} ${y}`).toBeDefined();
			inside++;
		}
		expect(inside).toBeGreaterThan(1000);
		// Every place just either side of an edge is in the same lake, or in none.
		let onEdge = 0;
		for (let i = 0; i < lakes.length; i++) {
			if (!(lakes[i]! > 0)) continue;
			for (const d of [2, 4, 5, 7]) {
				const j = grid.neighbour(i, d);
				if (Math.floor(j / grid.size ** 2) === Math.floor(i / grid.size ** 2)) continue;
				const [a, b] = [place(grid.lonLatOf(i, [0, 0])), place(grid.lonLatOf(j, [0, 0]))];
				const near = (t: number) => lonLat(a.map((v, c) => v + (b[c]! - v) * t));
				for (const level of [0, 3, 6]) {
					// The two centres lie the same way from the edge between them.
					const [p, q] = [near(0.5 - 1e-9), near(0.5 + 1e-9)];
					expect(detail.lakeAt(...p, level)?.id).toBe(detail.lakeAt(...q, level)?.id);
					const gap = detail.lakePotential(...p, level) - detail.lakePotential(...q, level);
					// Finer levels keep the noise's own small jumps.
					expect(Math.abs(gap)).toBeLessThan(level === 0 ? 1e-6 : 5e-3);
				}
				onEdge++;
			}
		}
		expect(onEdge).toBeGreaterThan(0);
		// Ice is drawn near both poles, and nowhere on land.
		let ice = 0;
		for (let k = 0; k < 4000; k++) {
			const x = -180 + 360 * ((k * 0.754877666) % 1);
			const y = (k % 2 ? 1 : -1) * (60 + 30 * ((k * 0.569840291) % 1));
			if (detail.isLand(x, y, 4)) continue;
			if (detail.seaIce(x, y, 4) > 0) ice++;
		}
		expect(ice).toBeGreaterThan(100);
	});
});
