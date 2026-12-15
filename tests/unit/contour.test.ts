import { describe, expect, it } from 'vitest';
import { traceAreas, traceLines } from '../../src/lib/world/generation/vector/contour.js';
import type { ContourGrid, TracedPolygon } from '../../src/lib/world/generation/vector/contour.js';
import { pointInRing, ringSignedArea } from '../../src/lib/world/geometry/geometry.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';
import { createNoise2D } from '../../src/lib/world/generation/noise.js';

const REGION = { minX: 0, minY: 0, maxX: 40, maxY: 30 };
const PLANET = { minX: -180, minY: -85, maxX: 180, maxY: 85 };

function grid(
	width: number,
	height: number,
	extent: typeof REGION,
	wrapX: boolean,
	f: (col: number, row: number) => number
): ContourGrid {
	const values = new Float32Array(width * height);
	for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) values[r * width + c] = f(c, r);
	return { values, width, height, extent, wrapX };
}

/** Cell-centre position, the same mapping every kernel uses. */
function centre(g: ContourGrid, col: number, row: number): [number, number] {
	const { extent, width, height } = g;
	return [
		extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX),
		extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY)
	];
}

/** Even-odd membership across every ring of every polygon. */
function covered(polygons: TracedPolygon[], x: number, y: number): boolean {
	let inside = false;
	for (const polygon of polygons)
		for (const ring of polygon.rings) if (pointInRing(ring, x, y)) inside = !inside;
	return inside;
}

function allPositions(polygons: TracedPolygon[]): Array<[number, number]> {
	return polygons.flatMap((p) => [...p.rings.flat(), ...p.shores.flat()]);
}

describe('areas', () => {
	it('traces a disc as one polygon of the right size', () => {
		const g = grid(40, 30, REGION, false, (c, r) => 8 - Math.hypot(c - 20, r - 15));
		const polygons = traceAreas(g, 0, 0);
		expect(polygons).toHaveLength(1);
		expect(polygons[0]!.rings).toHaveLength(1);
		// Cells are one degree, so a radius of 8 cells is 8 degrees: the
		// interpolated outline should enclose very nearly pi r squared.
		expect(Math.abs(ringSignedArea(polygons[0]!.rings[0]!))).toBeCloseTo(Math.PI * 64, -1);
		// A shape touching no edge has one closed shore.
		expect(polygons[0]!.shores).toHaveLength(1);
		const shore = polygons[0]!.shores[0]!;
		expect(shore[0]).toEqual(shore[shore.length - 1]);
	});

	it('cuts a lake out of the land around it', () => {
		const g = grid(40, 30, REGION, false, (c, r) => {
			const d = Math.hypot(c - 20, r - 15);
			return d < 4 ? -1 : d < 10 ? 1 : -1;
		});
		const polygons = traceAreas(g, 0, 0);
		expect(polygons).toHaveLength(1);
		expect(polygons[0]!.rings).toHaveLength(2);
		// Both the outer coast and the lake shore are shoreline.
		expect(polygons[0]!.shores).toHaveLength(2);
	});

	it('keeps an island in a lake as land of its own', () => {
		const g = grid(40, 30, REGION, false, (c, r) => {
			const d = Math.hypot(c - 20, r - 15);
			return d < 2.5 ? 1 : d < 6 ? -1 : d < 12 ? 1 : -1;
		});
		const polygons = traceAreas(g, 0, 0);
		expect(polygons).toHaveLength(2);
		expect(polygons.map((p) => p.rings.length).sort()).toEqual([1, 2]);
	});

	it('winds outer rings counter-clockwise and holes clockwise, closed', () => {
		const g = grid(40, 30, REGION, false, (c, r) => {
			const d = Math.hypot(c - 20, r - 15);
			return d < 4 ? -1 : d < 10 ? 1 : -1;
		});
		const [polygon] = traceAreas(g, 0, 0);
		const [outer, hole] = polygon!.rings;
		expect(ringSignedArea(outer!)).toBeGreaterThan(0);
		expect(ringSignedArea(hole!)).toBeLessThan(0);
		for (const ring of polygon!.rings) expect(ring[0]).toEqual(ring[ring.length - 1]);
	});

	it('closes land that runs off the map along the map edge, without calling it coast', () => {
		const g = grid(40, 30, REGION, false, (c) => 10 - c);
		const polygons = traceAreas(g, 0, 0);
		expect(polygons).toHaveLength(1);
		const xs = polygons[0]!.rings[0]!.map((p) => p[0]);
		expect(Math.min(...xs)).toBe(REGION.minX);
		// The shore is the one real crossing, a vertical line near x = 10.5.
		expect(polygons[0]!.shores).toHaveLength(1);
		for (const [x] of polygons[0]!.shores[0]!) expect(x).toBeCloseTo(10.5, 6);
		// And it runs the full height of the map.
		const ys = polygons[0]!.shores[0]!.map((p) => p[1]);
		expect(Math.min(...ys)).toBe(REGION.minY);
		expect(Math.max(...ys)).toBe(REGION.maxY);
	});

	it('never places a vertex outside the world', () => {
		const g = grid(40, 30, REGION, false, (c, r) => Math.sin(c * 0.7) + Math.cos(r * 0.5));
		for (const [x, y] of allPositions(traceAreas(g, 0.3, 0))) {
			expect(x).toBeGreaterThanOrEqual(REGION.minX);
			expect(x).toBeLessThanOrEqual(REGION.maxX);
			expect(y).toBeGreaterThanOrEqual(REGION.minY);
			expect(y).toBeLessThanOrEqual(REGION.maxY);
		}
	});

	it('splits land at the antimeridian and meets itself there exactly', () => {
		// Land around column 0, which on a planet continues past column 359.
		const width = 360;
		const g = grid(width, 170, PLANET, true, (c, r) => {
			const dc = Math.min(c, width - c);
			return 12 - Math.hypot(dc, r - 85);
		});
		const polygons = traceAreas(g, 0, 0);
		expect(polygons).toHaveLength(2);
		const west = polygons.find((p) => p.rings[0]!.some(([x]) => x === PLANET.minX))!;
		const east = polygons.find((p) => p.rings[0]!.some(([x]) => x === PLANET.maxX))!;
		expect(west).toBeDefined();
		expect(east).toBeDefined();
		// Where the coast reaches the seam on one side, it leaves the other at
		// the same latitudes.
		const seamYs = (p: TracedPolygon, x: number) =>
			p.shores
				.flatMap((s) => [s[0]!, s[s.length - 1]!])
				.filter(([px]) => px === x)
				.map(([, y]) => y)
				.sort((a, b) => a - b);
		expect(seamYs(west, PLANET.minX)).toEqual(seamYs(east, PLANET.maxX));
		expect(seamYs(west, PLANET.minX)).toHaveLength(2);
		// The seam is not coastline.
		for (const shore of [...west.shores, ...east.shores]) {
			for (let i = 1; i < shore.length; i++) {
				const onSeam = (x: number) => x === PLANET.minX || x === PLANET.maxX;
				expect(onSeam(shore[i - 1]![0]) && onSeam(shore[i]![0])).toBe(false);
			}
		}
	});

	it('closes a polar ice cap along the edge of the world', () => {
		const g = grid(360, 170, PLANET, true, (c, r) => r - 150 + 3 * Math.sin(c * 0.1));
		const polygons = traceAreas(g, 0, 0);
		expect(polygons).toHaveLength(1);
		// Its coast runs all the way round, from seam to seam.
		expect(polygons[0]!.shores).toHaveLength(1);
		const shore = polygons[0]!.shores[0]!;
		const ends = [shore[0]!, shore[shore.length - 1]!];
		expect(ends.map(([x]) => x).sort((a, b) => a - b)).toEqual([PLANET.minX, PLANET.maxX]);
		expect(ends[0]![1]).toBeCloseTo(ends[1]![1], 9);
	});

	for (const [label, extent, wrapX] of [
		['a bounded region', REGION, false],
		['a planet', PLANET, true]
	] as const) {
		it(`puts every cell centre on the right side of the line, on ${label}`, () => {
			// The property everything else rests on: with no simplification,
			// a cell is inside the traced land exactly when it is above the level.
			for (const seed of ['one', 'two', 'three']) {
				const noise = createNoise2D(rngFromString(seed));
				const width = 72;
				const height = 40;
				const g = grid(width, height, extent, wrapX, (c, r) => {
					const angle = (c / width) * Math.PI * 2;
					// Periodic in x on a planet, so the field itself is seamless.
					const x = wrapX ? Math.cos(angle) * 3 : c * 0.25;
					const z = wrapX ? Math.sin(angle) * 3 : 0;
					return noise(x + z * 0.37, r * 0.25 + z) + 0.1;
				});
				const polygons = traceAreas(g, 0, 0);
				for (let r = 0; r < height; r++) {
					for (let c = 0; c < width; c++) {
						const [x, y] = centre(g, c, r);
						const above = g.values[r * width + c]! > 0;
						expect(covered(polygons, x, y), `${seed} at ${c},${r}`).toBe(above);
					}
				}
			}
		});
	}

	it('nests lakes and islands right inside a coast of thousands of vertices', () => {
		// Rings this long are indexed before they are tested for what they hold.
		const noise = createNoise2D(rngFromString('long coast'));
		const width = 240;
		const height = 160;
		const g = grid(width, height, REGION, false, (c, r) => {
			const dx = (c - width / 2) / (width / 2);
			const dy = (r - height / 2) / (height / 2);
			return 0.75 - Math.hypot(dx, dy) + 0.35 * noise(c * 0.09, r * 0.09);
		});
		const polygons = traceAreas(g, 0, 0);
		const longest = Math.max(...polygons.map((p) => p.rings[0]!.length));
		expect(longest).toBeGreaterThan(1000);
		expect(polygons.some((p) => p.rings.length > 1)).toBe(true);
		for (let r = 0; r < height; r++) {
			for (let c = 0; c < width; c++) {
				const [x, y] = centre(g, c, r);
				expect(covered(polygons, x, y), `at ${c},${r}`).toBe(g.values[r * width + c]! > 0);
			}
		}
	});

	it('resolves saddles without leaving a ring open', () => {
		const g = grid(20, 20, REGION, false, (c, r) => ((c + r) % 2 === 0 ? 1 : -1));
		const polygons = traceAreas(g, 0, 0);
		for (const polygon of polygons)
			for (const ring of polygon.rings) expect(ring[0]).toEqual(ring[ring.length - 1]);
		for (let r = 0; r < 20; r++) {
			for (let c = 0; c < 20; c++) {
				const [x, y] = centre(g, c, r);
				expect(covered(polygons, x, y)).toBe((c + r) % 2 === 0);
			}
		}
	});

	it('simplifies to a subset of the traced vertices, within tolerance', () => {
		const noise = createNoise2D(rngFromString('simplify'));
		const g = grid(80, 60, REGION, false, (c, r) => noise(c * 0.08, r * 0.08) + 0.05);
		const exact = traceAreas(g, 0, 0);
		const loose = traceAreas(g, 0, 0.3);
		const vertices = (ps: TracedPolygon[]) => ps.reduce((n, p) => n + p.rings.flat().length, 0);
		expect(vertices(loose)).toBeLessThan(vertices(exact) * 0.7);
		const original = new Set(exact.flatMap((p) => p.rings.flat()).map(([x, y]) => `${x},${y}`));
		for (const [x, y] of loose.flatMap((p) => p.rings.flat()))
			expect(original.has(`${x},${y}`)).toBe(true);
	});

	it('is deterministic', () => {
		const g = grid(40, 30, REGION, false, (c, r) => Math.sin(c * 0.4) * Math.cos(r * 0.3));
		expect(JSON.stringify(traceAreas(g, 0, 0.2))).toBe(JSON.stringify(traceAreas(g, 0, 0.2)));
	});
});

describe('lines', () => {
	it('draws a level of a ramp as a straight line across the map', () => {
		// Value equals the column index, so level 9.5 sits exactly on x = 10.
		const g = grid(40, 30, REGION, false, (c) => c);
		const lines = traceLines(g, [9.5], 0).get(9.5)!;
		expect(lines).toHaveLength(1);
		for (const [x] of lines[0]!) expect(x).toBeCloseTo(10, 9);
		const ys = lines[0]!.map((p) => p[1]);
		expect(Math.min(...ys)).toBe(REGION.minY);
		expect(Math.max(...ys)).toBe(REGION.maxY);
	});

	it('traces several levels in one pass', () => {
		const g = grid(40, 30, REGION, false, (c) => c);
		const lines = traceLines(g, [5.5, 15.5, 25.5], 0.5);
		expect([...lines.keys()].sort((a, b) => a - b)).toEqual([5.5, 15.5, 25.5]);
		for (const level of [5.5, 15.5, 25.5]) expect(lines.get(level)).toHaveLength(1);
	});

	it('runs a parallel all the way round a planet, seam to seam', () => {
		const g = grid(360, 170, PLANET, true, (_c, r) => r);
		const [line] = traceLines(g, [84.5], 0).get(84.5)!;
		const xs = line!.map((p) => p[0]);
		expect(Math.min(...xs)).toBe(PLANET.minX);
		expect(Math.max(...xs)).toBe(PLANET.maxX);
		for (const [, y] of line!) expect(y).toBeCloseTo(0, 9);
	});

	it('collapses a straight line to its two ends when simplified', () => {
		const g = grid(40, 30, REGION, false, (c) => c);
		const [line] = traceLines(g, [9.5], 0.1).get(9.5)!;
		expect(line).toHaveLength(2);
	});

	it('closes loops round a summit', () => {
		const g = grid(40, 30, REGION, false, (c, r) => 10 - Math.hypot(c - 20, r - 15));
		const loops = traceLines(g, [2, 6], 0).get(6)!;
		expect(loops).toHaveLength(1);
		expect(loops[0]![0]).toEqual(loops[0]![loops[0]!.length - 1]);
	});
});
