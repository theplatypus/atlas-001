import { describe, expect, it } from 'vitest';
import type { FeatureCollection } from '../../src/lib/rendering/geojson.js';
import { CAP_LATITUDE, toCapPlane } from '../../src/lib/rendering/poles/capPlane.js';
import { pixelsPerDegree } from '../../src/lib/rendering/poles/capLayer.js';
import { cutAtRims } from '../../src/lib/rendering/poles/capRim.js';

const line = (coordinates: [number, number][]): FeatureCollection =>
	({
		type: 'FeatureCollection',
		features: [
			{
				type: 'Feature',
				id: 'a',
				properties: { level: 3 },
				geometry: { type: 'LineString', coordinates }
			}
		]
	}) as FeatureCollection;
const pointsOf = (collection: FeatureCollection): [number, number][] =>
	(collection.features[0]!.geometry as { coordinates: [number, number][] }).coordinates;

describe('lines that cross the rim of a cap', () => {
	it('end on the rim, on the line the cap draws', () => {
		for (const pole of [1, -1] as const) {
			const from: [number, number] = [172, pole * 86.4];
			const to: [number, number] = [189, pole * 84.7];
			const [rim, end, ...more] = pointsOf(cutAtRims(line([from, to])));
			expect(more).toEqual([]);
			expect(end).toEqual(to);
			expect(rim![1]).toBeCloseTo(pole * CAP_LATITUDE, 9);
			expect(rim![0]).toBeGreaterThan(172);
			expect(rim![0]).toBeLessThan(189);
			const [a, r, b] = [from, rim!, to].map(([x, y]) => toCapPlane(pole, x, y));
			const aside = (b![0] - a![0]) * (r![1] - a![1]) - (b![1] - a![1]) * (r![0] - a![0]);
			expect(aside / Math.hypot(b![0] - a![0], b![1] - a![1])).toBeCloseTo(0, 6);
		}
	});

	it('go on where they come back out, and keep what they are', () => {
		const cut = cutAtRims(
			line([
				[0, 84],
				[5, 86],
				[6, 87],
				[10, 84]
			])
		);
		const { geometry, ...rest } = cut.features[0]!;
		expect(rest).toMatchObject({ id: 'a', properties: { level: 3 } });
		expect(geometry.type).toBe('MultiLineString');
		const lines = geometry.coordinates as [number, number][][];
		expect(lines.map((part) => part.length)).toEqual([2, 2]);
		expect(lines[0]![0]).toEqual([0, 84]);
		expect(lines[1]![1]).toEqual([10, 84]);
	});

	it('are gone from the map where they lie in the cap alone', () => {
		const inside = line([
			[0, 86],
			[5, 87]
		]);
		expect(cutAtRims(inside).features).toEqual([]);
	});

	it('are left alone where they cross none', () => {
		const below = line([
			[0, 84],
			[5, 85]
		]);
		expect(cutAtRims(below)).toBe(below);
	});
});

type Ring = [number, number][];
const areaOf = (...polygons: Ring[][]): FeatureCollection =>
	({
		type: 'FeatureCollection',
		features: [
			{
				type: 'Feature',
				id: 'a',
				properties: {},
				geometry: { type: 'MultiPolygon', coordinates: polygons }
			}
		]
	}) as FeatureCollection;
const partsOf = (collection: FeatureCollection): Ring[][] =>
	collection.features.flatMap(({ geometry }) =>
		geometry.type === 'Polygon'
			? [geometry.coordinates]
			: (geometry.coordinates as unknown as Ring[][])
	);
const inRing = (ring: Ring, x: number, y: number): boolean => {
	let inside = false;
	for (let i = 1; i < ring.length; i++) {
		const [[ax, ay], [bx, by]] = [ring[i - 1]!, ring[i]!];
		if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
	}
	return inside;
};
const covers = (parts: Ring[][], x: number, y: number): boolean =>
	parts.some(([outer, ...holes]) => inRing(outer!, x, y) && !holes.some((h) => inRing(h, x, y)));

describe('areas that reach over the rim of a cap', () => {
	/** Every place below the rims is in the cut area just where it was in the whole one. */
	const expectSame = (before: Ring[][], after: Ring[][]): void => {
		for (let x = -179.3; x < 180; x += 3.1)
			for (let y = -84.9; y < 85; y += 2.3)
				expect(covers(after, x, y), `${x}, ${y}`).toBe(covers(before, x, y));
		for (const ring of after.flat()) {
			expect(ring[0]).toEqual(ring[ring.length - 1]);
			for (const [, lat] of ring) expect(Math.abs(lat)).toBeLessThanOrEqual(CAP_LATITUDE);
		}
	};
	const sea: Ring = [
		[-180, -90],
		[180, -90],
		[180, 90],
		[-180, 90],
		[-180, -90]
	];
	const continent = (west: number, pole: 1 | -1): Ring => [
		[west, pole * 40],
		[west + 40, pole * 50],
		[west + 40, pole * 84.8],
		[west + 38, pole * 85.5],
		[west + 20, pole * 89],
		[west + 2, pole * 85.4],
		[west, pole * 84.9],
		[west, pole * 40]
	];
	const island: Ring = [
		[-100, 10],
		[-90, 10],
		[-90, 20],
		[-100, 10]
	];

	it('leave the continents in a sea out of it, whichever way their rings run', () => {
		for (const turned of [false, true]) {
			const holes = [continent(-60, 1), continent(30, 1), continent(10, -1), island].map((ring) =>
				turned ? [...ring].reverse() : ring
			);
			const before = [[sea, ...holes]];
			const after = partsOf(cutAtRims(areaOf(...before)));
			expectSame(before, after);
			// The continents are bays in its edge now, and only the island a hole.
			expect(after.map((rings) => rings.length)).toEqual([2]);
		}
	});

	it('come apart where only the cap held them together', () => {
		const arch: Ring = [
			[-40, 60],
			[-20, 60],
			[-20, 86],
			[20, 86],
			[20, 60],
			[40, 60],
			[40, 88],
			[-40, 88],
			[-40, 60]
		];
		const after = partsOf(cutAtRims(areaOf([arch])));
		expect(after).toHaveLength(2);
		expectSame([[arch]], after);
	});

	it('are gone from the map where they lie in the cap alone', () => {
		const inside: Ring = [
			[0, 86],
			[20, 86],
			[20, 88],
			[0, 86]
		];
		expect(cutAtRims(areaOf([inside])).features).toEqual([]);
	});
});

describe('the size of a cap on the screen', () => {
	it('stays the same as the view goes on past where Mercator stops', () => {
		const at = (lat: number) =>
			pixelsPerDegree({ getZoom: () => 2, getCenter: () => ({ lng: 0, lat }) } as never);
		expect(at(89)).toBeCloseTo(at(CAP_LATITUDE), 9);
		expect(at(-89)).toBeCloseTo(at(-CAP_LATITUDE), 9);
		expect(at(0)).toBeLessThan(at(60));
	});
});
