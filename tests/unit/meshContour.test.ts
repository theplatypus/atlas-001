import { describe, expect, it } from 'vitest';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import {
	traceAreaLevelsOnSphere,
	traceAreasOnSphere,
	traceLinesOnSphere
} from '../../src/lib/world/generation/vector/meshContour.js';
import type { TracedPolygon } from '../../src/lib/world/generation/vector/contour.js';
import {
	pointInRing,
	ringSignedArea,
	ringSphericalArea
} from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';

const grid = cubeSphereGrid(96);
const at = grid.directions();
const field = (value: (x: number, y: number, z: number) => number): Float32Array =>
	Float32Array.from({ length: grid.cellCount }, (_, i) =>
		value(at[3 * i]!, at[3 * i + 1]!, at[3 * i + 2]!)
	);
const SPHERE = 4 * Math.PI * (180 / Math.PI) ** 2;
/** The area of a cap reaching `degrees` from its middle, in square degrees. */
const cap = (degrees: number) => (SPHERE / 2) * (1 - Math.cos((degrees * Math.PI) / 180));
const areaOf = (polygons: TracedPolygon[]): number =>
	polygons.reduce(
		(sum, { rings: [outer, ...holes] }) =>
			sum + ringSphericalArea(outer!) - holes.reduce((s, hole) => s + ringSphericalArea(hole), 0),
		0
	);
const covers = ({ rings: [outer, ...holes] }: TracedPolygon, x: number, y: number): boolean =>
	[-360, 0, 360].some(
		(turn) => pointInRing(outer!, x + turn, y) && !holes.some((h) => pointInRing(h, x + turn, y))
	);

/** How many pairs of a ring's pieces cross, looked for by cells of 5 degrees. */
function crossings(ring: Position[]): number {
	const buckets = new Map<string, number[]>();
	let count = 0;
	const side = (a: Position, b: Position, c: Position) =>
		Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
	const seen = new Set<string>();
	for (let i = 0; i + 1 < ring.length; i++) {
		const [a, b] = [ring[i]!, ring[i + 1]!];
		for (let x = Math.floor(Math.min(a[0], b[0]) / 5); x <= Math.max(a[0], b[0]) / 5; x++)
			for (let y = Math.floor(Math.min(a[1], b[1]) / 5); y <= Math.max(a[1], b[1]) / 5; y++) {
				const key = `${x},${y}`;
				const bucket = buckets.get(key) ?? [];
				buckets.set(key, bucket);
				for (const j of bucket) {
					if (i - j < 2 || (j === 0 && i === ring.length - 2) || seen.has(`${i},${j}`)) continue;
					seen.add(`${i},${j}`);
					const [c, d] = [ring[j]!, ring[j + 1]!];
					if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) count++;
				}
				bucket.push(i);
			}
	}
	return count;
}

const rough = field(
	(x, y, z) =>
		Math.sin(3 * x + 1) * Math.cos(4 * y - 2) +
		0.6 * Math.sin(5 * z + 2 * x) +
		0.3 * Math.sin(17 * x + 11 * y) +
		0.25 * Math.cos(19 * z - 13 * y)
);

describe('contours on a cube-sphere', () => {
	it.each([-88.7, -45, -10, 0, 30, 44.9, 70, 88.7])('follows the parallel %f', (latitude) => {
		const values = field((_x, _y, z) => (Math.asin(z) * 180) / Math.PI);
		const [north, ...none] = traceAreasOnSphere(grid, values, latitude, 0);
		expect(none).toEqual([]);
		expect(north!.rings).toHaveLength(1);
		// A circle of 1.3 degrees is under a cell and a half from its middle: no rounder than that.
		const exact = latitude > 85 ? 0.05 : 0.005;
		expect(Math.abs(areaOf([north!]) / cap(90 - latitude) - 1)).toBeLessThan(exact);
		// One line, once round the world, and closed along the pole.
		expect(north!.shores).toHaveLength(1);
		const [shore] = north!.shores;
		expect(shore!.at(-1)![0] - shore![0]![0]).toBeCloseTo(360, 9);
		expect(shore!.at(-1)![1]).toBe(shore![0]![1]);
		for (const [, y] of shore!) expect(Math.abs(y - latitude)).toBeLessThan(0.1 * grid.cellSize);
		expect(Math.max(...north!.rings[0]!.map((p) => p[1]))).toBe(90);
		expect(ringSignedArea(north!.rings[0]!)).toBeGreaterThan(0);
		expect(crossings(north!.rings[0]!)).toBe(0);
		// And the ground on its other side, by the very same line.
		const [south] = traceAreasOnSphere(
			grid,
			values.map((v) => -v),
			-latitude,
			0
		);
		expect(areaOf([north!]) + areaOf([south!])).toBeCloseTo(SPHERE, 3);
	});

	it.each([6, 20, 50, 60, 110, 170])('draws a cap of %f degrees about a corner', (reach) => {
		const s = 1 / Math.sqrt(3);
		const values = field((x, y, z) => (-Math.acos((x + y - z) * s) * 180) / Math.PI);
		const traced = traceAreasOnSphere(grid, values, -reach, 0);
		expect(traced).toHaveLength(1);
		expect(Math.abs(areaOf(traced) / cap(reach) - 1)).toBeLessThan(0.005);
		for (const ring of traced[0]!.rings) {
			expect(ring[0]).toEqual(ring.at(-1));
			expect(crossings(ring)).toBe(0);
			for (const [x, y] of ring) {
				expect(Math.abs(y)).toBeLessThanOrEqual(90);
				expect(Math.abs(x)).toBeLessThan(361);
			}
		}
		const [line, ...none] = traceLinesOnSphere(grid, values, [-reach], 0).get(-reach)!;
		expect(none).toEqual([]);
		for (let k = 1; k < line!.length; k++) {
			expect(line![k]).not.toEqual(line![k - 1]);
			// Never further than across a square of cells, on the ground.
			const [[x0, y0], [x1, y1]] = [line![k - 1]!, line![k]!];
			const across = (x1 - x0) * Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
			expect(Math.hypot(across, y1 - y0)).toBeLessThan(1.6 * grid.cellSize);
		}
	});

	it.each([0, 0.1 * grid.cellSize])('tiles the planet with both sides, simplified by %f', (by) => {
		const above = traceAreasOnSphere(grid, rough, 0.1, by);
		const below = traceAreasOnSphere(
			grid,
			rough.map((v) => -v),
			-0.1,
			by
		);
		expect(above.length).toBeGreaterThan(3);
		expect(above.length + below.length).toBeGreaterThan(8);
		expect(Math.abs((areaOf(above) + areaOf(below)) / SPHERE - 1)).toBeLessThan(0.001);
		let wrong = 0;
		let held = 0;
		for (let i = 0; i < grid.cellCount; i += 7) {
			// A simplified line may pass on the other side of a cell just beside it.
			if (by > 0 && Math.abs(rough[i]! - Math.fround(0.1)) < 0.03) continue;
			const [x, y] = grid.lonLatOf(i, [0, 0]);
			const own = above.some((p) => covers(p, x, y));
			const other = below.some((p) => covers(p, x, y));
			held++;
			if (own !== rough[i]! > 0.1 || other === own) wrong++;
		}
		expect(held).toBeGreaterThan(5000);
		expect(wrong).toBe(0);
	});

	it('gives each area its own holes, across the antimeridian too', () => {
		// Two islands off a ring of land about the point at 180 degrees, one inside it.
		const values = field((x) => {
			const away = (Math.acos(-x) * 180) / Math.PI;
			return away < 8
				? 8 - away
				: away < 20
					? -Math.min(away - 8, 20 - away)
					: 10 - Math.abs(30 - away);
		});
		const traced = traceAreasOnSphere(grid, values, 0, 0);
		expect(traced.map(({ rings }) => rings.length).sort()).toEqual([1, 2]);
		const ring = traced.find(({ rings }) => rings.length === 2)!;
		expect(ringSignedArea(ring.rings[1]!)).toBeLessThan(0);
		expect(Math.abs(areaOf([ring]) / (cap(40) - cap(20)) - 1)).toBeLessThan(0.005);
		// Its hole lies where it does, not a turn away.
		for (const p of ring.rings[1]!) expect(pointInRing(ring.rings[0]!, p[0], p[1])).toBe(true);
	});

	it('covers a planet with no line at all, and nothing where none is above', () => {
		const all = traceAreasOnSphere(
			grid,
			field(() => 1),
			0,
			0
		);
		expect(all).toHaveLength(1);
		expect(all[0]!.shores).toEqual([]);
		expect(areaOf(all)).toBeCloseTo(SPHERE, 3);
		expect(
			traceAreasOnSphere(
				grid,
				field(() => -1),
				0,
				0
			)
		).toEqual([]);
	});

	it('traces many levels as it traces each, and a few cells as it traces all', () => {
		const many = traceAreaLevelsOnSphere(grid, rough, [0.5, -0.3, 0.1], 0.05);
		for (const level of [0.5, -0.3, 0.1])
			expect(many.get(level)).toEqual(traceAreasOnSphere(grid, rough, level, 0.05));
		// A small area about a corner of the cube.
		const s = 1 / Math.sqrt(3);
		const values = field((x, y, z) => (x + y + z) * s - 0.997);
		const cells = Array.from(values.keys()).filter((i) => values[i]! > -0.01);
		expect(cells.length).toBeLessThan(500);
		expect(traceAreasOnSphere(grid, values, 0, 0, cells)).toEqual(
			traceAreasOnSphere(grid, values, 0, 0)
		);
	});
});
