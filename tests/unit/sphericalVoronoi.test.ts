import { describe, expect, it } from 'vitest';
import {
	lonLatOf,
	nearestSite,
	ringSphericalCentroid,
	sphericalCells,
	sphericalDelaunay,
	unitVector,
	unitVectors
} from '../../src/lib/world/geometry/sphericalVoronoi.js';
import type { SphericalDiagram } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import { ringSphericalArea } from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';

const DEGREES = 180 / Math.PI;
/** Square degrees on a sphere. */
const WHOLE = 4 * Math.PI * DEGREES * DEGREES;

/** Random places, even over the sphere, the first two at the poles. */
function randomSites(count: number, seed = 'sites'): Float64Array {
	const random = rngFromString(seed);
	const sites = new Float64Array(2 * count);
	for (let i = 0; i < count; i++) {
		sites[2 * i] = random.range(-180, 180);
		sites[2 * i + 1] = Math.asin(random.range(-1, 1)) * DEGREES;
	}
	sites.set([0, 90, 0, -90]);
	return sites;
}

const at = (vectors: Float64Array, i: number) =>
	[vectors[3 * i]!, vectors[3 * i + 1]!, vectors[3 * i + 2]!] as const;
type Vector = ReturnType<typeof at>;
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const det = (a: Vector, b: Vector, c: Vector) =>
	a[0] * (b[1] * c[2] - b[2] * c[1]) +
	a[1] * (b[2] * c[0] - b[0] * c[2]) +
	a[2] * (b[0] * c[1] - b[1] * c[0]);

/** Signed area of a spherical triangle, in square degrees. */
const triangleArea = (a: Vector, b: Vector, c: Vector) =>
	2 * Math.atan2(det(a, b, c), 1 + dot(a, b) + dot(b, c) + dot(c, a)) * DEGREES * DEGREES;

/** The area of a whole cell, from the corners the diagram gives it. */
function cellArea(diagram: SphericalDiagram, i: number): number {
	let area = 0;
	const from = diagram.starts[i]!;
	const to = diagram.starts[i + 1]!;
	for (let k = from; k < to; k++) {
		area += triangleArea(
			at(diagram.sites, i),
			at(diagram.centres, diagram.corners[k === from ? to - 1 : k - 1]!),
			at(diagram.centres, diagram.corners[k]!)
		);
	}
	return area;
}

/** The nearest site by trying them all. */
function nearestOfAll(sites: Float64Array, p: Vector): number {
	let best = 0;
	for (let i = 1; i < sites.length / 3; i++) {
		if (dot(at(sites, i), p) > dot(at(sites, best), p)) best = i;
	}
	return best;
}

describe('the triangulation of sites on the sphere', () => {
	it.each([4, 10, 1000, 4000])('is Delaunay, with cells covering the sphere (%i sites)', (n) => {
		const diagram = sphericalDelaunay(unitVectors(randomSites(n)))!;
		expect(diagram.triangles.length / 3).toBe(2 * n - 4);
		let inside = 0;
		for (let t = 0; t < diagram.triangles.length / 3; t++) {
			const centre = at(diagram.centres, t);
			const reach = dot(centre, at(diagram.sites, diagram.triangles[3 * t]!));
			for (let i = 0; i < n; i++) if (dot(centre, at(diagram.sites, i)) > reach + 1e-12) inside++;
		}
		expect(inside).toBe(0);
		let total = 0;
		for (let i = 0; i < n; i++) total += cellArea(diagram, i);
		expect(Math.abs(total / WHOLE - 1)).toBeLessThan(1e-9);
	});

	it('gives every neighbour both ways, and both the same border', () => {
		const { starts, neighbours, corners } = sphericalDelaunay(unitVectors(randomSites(500)))!;
		const border = (i: number, j: number) => {
			const k = neighbours.subarray(starts[i], starts[i + 1]).indexOf(j) + starts[i]!;
			return [corners[k === starts[i] ? starts[i + 1]! - 1 : k - 1], corners[k]];
		};
		for (let i = 0; i < 500; i++) {
			for (const j of neighbours.subarray(starts[i], starts[i + 1])) {
				expect(border(j, i)).toEqual(border(i, j).reverse());
			}
		}
	});

	it('leaves a site without a cell where an earlier one stands', () => {
		const lonLat = randomSites(50);
		// The same place as site 7, a turn away; and the pole at another longitude.
		lonLat.set([lonLat[14]! + 360, lonLat[15]!], 2 * 30);
		lonLat.set([123, 90], 2 * 31);
		const diagram = sphericalDelaunay(unitVectors(lonLat))!;
		const alone = Array.from({ length: 50 }, (_, i) => i).filter(
			(i) => diagram.starts[i] === diagram.starts[i + 1]
		);
		expect(alone).toEqual([30, 31]);
		expect(diagram.triangles.length / 3).toBe(2 * 48 - 4);
		const cells = sphericalCells(diagram, -85, 85);
		expect(cells[30]).toBeNull();
		expect(cells[7]).not.toBeNull();
		// A walk started from it still finds its way.
		const p = unitVector(10, 20);
		expect(nearestSite(diagram, ...p, 30)).toBe(nearestOfAll(diagram.sites, p));
	});

	it('is absent where no triangle can be made', () => {
		expect(sphericalDelaunay(unitVectors(randomSites(3)))).toBeUndefined();
		const equator = Float64Array.from([0, 0, 50, 0, 120, 0, -140, 0, -60, 0]);
		expect(sphericalDelaunay(unitVectors(equator))).toBeUndefined();
	});
});

describe('the nearest site', () => {
	it('is found from any starting site, poles and antimeridian included', () => {
		const diagram = sphericalDelaunay(unitVectors(randomSites(1500)))!;
		const random = rngFromString('places');
		let wrong = 0;
		for (let n = 0; n < 20_000; n++) {
			const longitude = n % 10 === 0 ? 180 - random.range(-1, 1) : random.range(-180, 180);
			const latitude =
				n % 10 === 1
					? random.range(88, 90) * (n % 20 === 1 ? 1 : -1)
					: Math.asin(random.range(-1, 1)) * DEGREES;
			const p = unitVector(longitude, latitude);
			const hint = Math.floor(random.range(0, 1500));
			if (nearestSite(diagram, ...p, hint) !== nearestOfAll(diagram.sites, p)) wrong++;
		}
		expect(wrong).toBe(0);
	});
});

/** The area of a cell between two latitudes, by counting a fine lattice of it. */
function countedArea(diagram: SphericalDiagram, i: number, south: number, north: number): number {
	const low = Math.sin(south / DEGREES);
	const high = Math.sin(north / DEGREES);
	// Rows of equal area, each cut exactly where the cell's borders cross it.
	const rows = 40_000;
	let total = 0;
	const cuts: Array<[number, number, number]> = [];
	for (let k = diagram.starts[i]!; k < diagram.starts[i + 1]!; k++) {
		const own = at(diagram.sites, i);
		const other = at(diagram.sites, diagram.neighbours[k]!);
		cuts.push([own[0] - other[0], own[1] - other[1], own[2] - other[2]]);
	}
	for (let r = 0; r < rows; r++) {
		const z = low + ((r + 0.5) / rows) * (high - low);
		const across = Math.sqrt(1 - z * z);
		// Along the row the cell is where every bisector says so: each allows an
		// arc about its own longitude.
		let pieces: Array<[number, number]> = [[-Math.PI, Math.PI]];
		for (const [x, y, w] of cuts) {
			const size = Math.hypot(x, y) * across;
			const need = (-w * z) / size;
			if (need <= -1) continue;
			if (need >= 1) {
				pieces = [];
				break;
			}
			const middle = Math.atan2(y, x);
			const half = Math.acos(need);
			const kept: Array<[number, number]> = [];
			for (const [a, b] of pieces) {
				for (const turn of [-2 * Math.PI, 0, 2 * Math.PI]) {
					const from = Math.max(a, middle - half + turn);
					const to = Math.min(b, middle + half + turn);
					if (to > from) kept.push([from, to]);
				}
			}
			pieces = kept;
		}
		for (const [a, b] of pieces) total += b - a;
	}
	return ((total * (high - low)) / rows) * DEGREES * DEGREES;
}

describe('cells cut at a latitude', () => {
	const EXACT = 1e-4;
	/** Finely drawn, so that what is measured is the cut and not its straight pieces. */
	const FINE = 2e-4;
	const holds = (ring: Position[], x: number) => {
		const xs = ring.map((p) => p[0]);
		return Math.min(...xs) < x && Math.max(...xs) > x;
	};

	it('have the area they have on the sphere, wherever they lie', () => {
		const diagram = sphericalDelaunay(unitVectors(randomSites(60, 'cut')))!;
		// The two sites at the poles: cells round a pole.
		const rings = sphericalCells(diagram, -70, 70, undefined, FINE);
		const stored = sphericalCells(diagram, -70, 70);
		let cut = 0;
		let seam = 0;
		let whole = 0;
		rings.forEach((ring, i) => {
			const expected = countedArea(diagram, i, -70, 70);
			if (!ring) {
				expect(expected, `cell ${i}`).toBeLessThan(1e-3);
				return;
			}
			const measured = ringSphericalArea(ring);
			expect(Math.abs(measured / expected - 1), `cell ${i}`).toBeLessThan(EXACT);
			// As it is stored, with far fewer points.
			expect(Math.abs(ringSphericalArea(stored[i]!) / expected - 1), `cell ${i}`).toBeLessThan(
				1e-3
			);
			if (Math.abs(cellArea(diagram, i) / expected - 1) > 0.01) cut++;
			else whole++;
			if (holds(ring, 180) || holds(ring, -180)) seam++;
		});
		expect(cut).toBeGreaterThan(3);
		expect(whole).toBeGreaterThan(20);
		expect(seam).toBeGreaterThan(3);
	});

	it('run once round the planet about a pole, closed along the limit', () => {
		const lonLat = Float64Array.from([
			30, 88, 0, 40, 90, 45, 180, 38, -90, 42, 45, -20, 135, -25, -135, -30, -45, -22, 10, -87
		]);
		const diagram = sphericalDelaunay(unitVectors(lonLat))!;
		const rings = sphericalCells(diagram, -85, 85, undefined, FINE);
		for (const [i, limit] of [
			[0, 85],
			[9, -85]
		] as const) {
			const ring = rings[i]!;
			const xs = ring.map((p) => p[0]);
			expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(360, 9);
			expect(ring.filter((p) => p[1] === limit).length).toBe(2);
			const expected = countedArea(diagram, i, -85, 85);
			expect(Math.abs(ringSphericalArea(ring) / expected - 1)).toBeLessThan(EXACT);
		}
		const total = rings.reduce((sum, ring) => sum + ringSphericalArea(ring!), 0);
		const band = WHOLE * Math.sin(85 / DEGREES);
		expect(Math.abs(total / band - 1)).toBeLessThan(EXACT);
	});

	it('hold exactly the same points as their neighbours, whole turns apart', () => {
		const diagram = sphericalDelaunay(unitVectors(randomSites(300, 'shared')))!;
		const rings = sphericalCells(diagram, -85, 85);
		const key = ([x, y]: Position) => `${(Math.round(x * 1e5) + 72_000_000) % 36_000_000},${y}`;
		// Every point off the limits is on at least two rings.
		const seen = new Map<string, number>();
		for (const ring of rings) {
			for (const k of new Set((ring ?? []).map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
		}
		const alone = [...seen].filter(([k, n]) => n < 2 && !k.endsWith(',85') && !k.endsWith(',-85'));
		expect(alone).toEqual([]);
	});
});

describe('the centre of a ring on the sphere', () => {
	it('is the middle of a cap, wherever it lies', () => {
		// Circles about a place, one across the antimeridian, one near a pole.
		for (const [x, y] of [
			[20, 10],
			[179, -50],
			[-60, 80]
		] as const) {
			const [a, b, c] = unitVector(x, y);
			const east = [-Math.sin(x / DEGREES), Math.cos(x / DEGREES), 0];
			const north = [b * 0 - c * east[1]!, c * east[0]! - a * 0, a * east[1]! - b * east[0]!];
			const ring: Position[] = [];
			let last = x as number;
			for (let k = 0; k <= 720; k++) {
				const turn = (k / 720) * 2 * Math.PI;
				const s = Math.sin(5 / DEGREES);
				const at = (n: number, o: number) =>
					o * Math.cos(5 / DEGREES) + s * (Math.cos(turn) * east[n]! + Math.sin(turn) * north[n]!);
				const [lon, lat] = lonLatOf([at(0, a), at(1, b), at(2, c)]);
				last = lon + 360 * Math.round((last - lon) / 360);
				ring.push([last, lat]);
			}
			const [cx, cy] = ringSphericalCentroid(ring);
			expect(Math.abs(cx - x)).toBeLessThan(1e-3);
			expect(Math.abs(cy - y)).toBeLessThan(1e-3);
		}
	});

	it('is at the pole for a cell round it', () => {
		const ring: Position[] = [
			[-180, 60],
			[180, 60],
			[180, 85],
			[-180, 85],
			[-180, 60]
		];
		expect(ringSphericalCentroid(ring)[1]).toBeCloseTo(90, 6);
	});
});
