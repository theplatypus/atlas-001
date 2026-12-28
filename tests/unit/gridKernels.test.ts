import { describe, expect, it } from 'vitest';
import { cubeSphereGrid, newLocated, readBetween } from '../../src/lib/world/fields/grid.js';
import {
	blurOn,
	boxBlurOn,
	distanceOn,
	nearestOn,
	signedCoastOn
} from '../../src/lib/world/generation/gridKernels.js';

const SIZE = 96;
const grid = cubeSphereGrid(SIZE);
const CELL = grid.cellSize;
const RADIANS = Math.PI / 180;
const directions = grid.directions();

type Vector = [number, number, number];
const unit = ([x, y, z]: Vector): Vector => {
	const length = Math.hypot(x, y, z);
	return [x / length, y / length, z / length];
};
const cross = (a: Vector, b: Vector): Vector => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];

/** Places on the cube: all but the first have cells of other faces about them. */
const PLACES: [string, Vector][] = [
	["a face's middle", [1, 0, 0]],
	['an edge', unit([1, 1, 0])],
	['an edge of a polar face', unit([1, 0.3, 1])],
	['a corner', unit([1, 1, 1])],
	['beside a corner', unit([-1, 1, -0.93])]
];

/** Degrees of arc from a place to a cell. */
function arcTo(place: Vector, i: number): number {
	const dx = directions[3 * i]! - place[0];
	const dy = directions[3 * i + 1]! - place[1];
	const dz = directions[3 * i + 2]! - place[2];
	return (2 * Math.asin(Math.min(1, Math.hypot(dx, dy, dz) / 2))) / RADIANS;
}

const at = newLocated();

/** How far from a place a field crosses a level, in degrees, along 24 bearings. */
function outline(field: Float32Array, place: Vector, level: number, upTo: number): number[] {
	const east = unit(cross(Math.abs(place[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], place));
	const north = cross(place, east);
	return Array.from({ length: 24 }, (_, k) => {
		const bearing = (k / 24) * 2 * Math.PI;
		const read = (arc: number): number => {
			const [c, s] = [Math.cos(arc * RADIANS), Math.sin(arc * RADIANS)];
			const [e, n] = [s * Math.cos(bearing), s * Math.sin(bearing)];
			const [x, y, z] = [0, 1, 2].map((a) => c * place[a]! + e * east[a]! + n * north[a]!);
			return readBetween(field, grid.locateDirection(x!, y!, z!, at));
		};
		const inside = read(0) > level;
		const step = CELL / 20;
		let arc = 0;
		while (arc < upTo && read(arc) > level === inside) arc += step;
		return arc;
	});
}

describe.each(PLACES)('about %s', (_name, place) => {
	it('blurs a disc to the same shape', () => {
		const radius = 12 * CELL;
		const disc = Float32Array.from({ length: grid.cellCount }, (_, i) =>
			Math.min(1, Math.max(0, (radius - arcTo(place, i)) / CELL + 0.5))
		);
		const middle = Float32Array.from({ length: grid.cellCount }, (_, i) =>
			Math.min(1, Math.max(0, (radius - arcTo([1, 0, 0], i)) / CELL + 0.5))
		);
		const blurred = blurOn(grid, disc, 3);
		const usual = blurOn(grid, middle, 3);
		for (const level of [0.2, 0.5, 0.8]) {
			const wanted = outline(usual, [1, 0, 0], level, 30 * CELL);
			const mean = wanted.reduce((a, b) => a + b) / wanted.length;
			for (const arc of outline(blurred, place, level, 30 * CELL))
				expect(Math.abs(arc - mean) / CELL, `level ${level}`).toBeLessThan(0.5);
		}
		// Read at a few cells only, it is the same.
		const few = [5, grid.cellCount - 7, grid.cellOf(...place)];
		const only = blurOn(grid, disc, 3, few);
		for (const i of few) expect(only[i]).toBe(blurred[i]);
	});

	it('measures the same distances', () => {
		const seed = grid.cellOf(...place);
		const from: Vector = [
			directions[3 * seed]!,
			directions[3 * seed + 1]!,
			directions[3 * seed + 2]!
		];
		const distance = distanceOn(grid, (i) => i === seed);
		let worst = 0;
		for (let i = 0; i < distance.length; i++)
			worst = Math.max(worst, Math.abs(distance[i]! - arcTo(from, i)));
		expect(worst / CELL).toBeLessThan(0.01);
		for (const arc of outline(distance, from, 15 * CELL, 30 * CELL))
			expect(Math.abs(arc / CELL - 15)).toBeLessThan(0.5);
	});
});

describe('the nearest of many', () => {
	it('is the one a search of all of them finds, or as near to within a tenth of a cell', () => {
		const seeds = Array.from({ length: 60 }, (_, k) => (k * 7919 + 13) % grid.cellCount);
		const chosen = new Set(seeds);
		const { distance, source } = nearestOn(grid, (i) => chosen.has(i));
		let wrong = 0;
		for (let i = 0; i < grid.cellCount; i += 7) {
			const place: Vector = [directions[3 * i]!, directions[3 * i + 1]!, directions[3 * i + 2]!];
			const nearest = Math.min(...seeds.map((s) => arcTo(place, s)));
			expect(chosen.has(source[i]!)).toBe(true);
			if (Math.abs(distance[i]! - nearest) > 0.1 * CELL) wrong++;
		}
		expect(wrong).toBe(0);
	});

	it('is none without any', () => {
		const { distance, source } = nearestOn(grid, () => false);
		expect(source.every((s) => s === -1)).toBe(true);
		expect(distance[0]).toBeGreaterThan(1e9);
	});
});

describe('the distance to the coast', () => {
	it('is that to the nearest cell of the other kind, on either side', () => {
		// Continents, bays and islands down to a cell, over sides and corners.
		const land = Float32Array.from({ length: grid.cellCount }, (_, i) => {
			const [x, y, z] = [directions[3 * i]!, directions[3 * i + 1]!, directions[3 * i + 2]!];
			const wide = Math.sin(3 * x + 1) * Math.cos(4 * y) + 0.6 * Math.sin(5 * z + 2 * x);
			return wide + 0.5 * Math.sin(17 * x) * Math.sin(19 * y + 3 * z) > 0.2 || i % 997 === 0
				? 1
				: 0;
		});
		const signed = signedCoastOn(grid, land);
		let wrong = 0;
		for (let i = 0; i < grid.cellCount; i += 7) {
			let closest = 0;
			for (let j = 0; j < grid.cellCount; j++) {
				if (land[j] === land[i]) continue;
				const dot =
					directions[3 * i]! * directions[3 * j]! +
					directions[3 * i + 1]! * directions[3 * j + 1]! +
					directions[3 * i + 2]! * directions[3 * j + 2]!;
				if (dot > closest) closest = dot;
			}
			const nearest = Math.acos(Math.min(1, closest)) / RADIANS;
			expect(signed[i]! > 0).toBe(land[i] === 1);
			if (Math.abs(Math.abs(signed[i]!) - nearest) > 0.1 * CELL) wrong++;
		}
		expect(wrong / (grid.cellCount / 7)).toBeLessThan(0.01);
	});

	it('is far where there is none', () => {
		const sea = signedCoastOn(grid, new Float32Array(grid.cellCount));
		expect(sea.every((d) => d < -1e9)).toBe(true);
	});
});

describe('the width of a blur on the ground', () => {
	/** Root mean square distance of a blurred point from where it was, in degrees. */
	const spread = (lon: number, lat: number, sigma: number): number => {
		const cell = grid.cellAt(lon, lat);
		const point = new Float32Array(grid.cellCount);
		point[cell] = 1;
		const blurred = blurOn(grid, point, sigma);
		const from: Vector = [
			directions[3 * cell]!,
			directions[3 * cell + 1]!,
			directions[3 * cell + 2]!
		];
		let sum = 0;
		let total = 0;
		for (let i = 0; i < blurred.length; i++) {
			sum += blurred[i]! * arcTo(from, i) ** 2;
			total += blurred[i]!;
		}
		return Math.sqrt(sum / total);
	};

	it.each([2, 3.5, 6])('is alike at the equator and at 75 degrees, %f cells wide', (sigma) => {
		const equator = spread(1, 0, sigma);
		for (const lon of [0, 45, 100, -160])
			expect(Math.abs(spread(lon, 75, sigma) / equator - 1), `at ${lon}`).toBeLessThan(0.05);
	});
});

describe('a mean over a square', () => {
	it('leaves an even field as it is, and reaches over edges', () => {
		const even = new Float32Array(grid.cellCount).fill(3);
		expect(boxBlurOn(grid, even, 2).every((v) => Math.abs(v - 3) < 1e-5)).toBe(true);
		const point = new Float32Array(grid.cellCount);
		const cell = (SIZE / 2) * SIZE + SIZE - 1;
		point[cell] = 1;
		const over = grid.edgeNeighbour(cell, 5);
		expect(boxBlurOn(grid, point, 2)[over]).toBeCloseTo(1 / 25, 2);
	});
});
