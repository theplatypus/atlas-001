import { describe, expect, it } from 'vitest';
import {
	closeRing,
	polygonArea,
	ringCentroid,
	ringSignedArea
} from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';

const SQUARE: Position[] = [
	[0, 0],
	[2, 0],
	[2, 2],
	[0, 2],
	[0, 0]
];

describe('geometry helpers', () => {
	it('computes ring area and centroid', () => {
		expect(Math.abs(ringSignedArea(SQUARE))).toBe(4);
		expect(ringCentroid(SQUARE)).toEqual([1, 1]);
	});

	it('subtracts holes from the polygon area', () => {
		const hole: Position[] = [
			[0.5, 0.5],
			[1.5, 0.5],
			[1.5, 1.5],
			[0.5, 1.5],
			[0.5, 0.5]
		];
		expect(polygonArea({ type: 'Polygon', coordinates: [SQUARE, hole] })).toBe(3);
	});

	it('closes an open ring exactly once', () => {
		const open: Position[] = [
			[0, 0],
			[1, 0],
			[1, 1]
		];
		expect(closeRing(open)).toHaveLength(4);
		expect(closeRing(closeRing(open))).toHaveLength(4);
	});
});

describe('scalar field sampling', () => {
	const field = new ScalarField({
		width: 2,
		height: 2,
		extent: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
		data: Float32Array.from([0, 1, 2, 3])
	});

	it('samples at cell centres, not grid corners', () => {
		// Every generation stage writes cell-centre samples; reading them as
		// corner values would shift the whole field by half a cell.
		expect(field.sample(0.25, 0.25)).toBe(0);
		expect(field.sample(0.75, 0.25)).toBe(1);
		expect(field.sample(0.25, 0.75)).toBe(2);
		expect(field.sample(0.75, 0.75)).toBe(3);
		expect(field.sampleNormalized(0.25, 0.75)).toBe(2);
	});

	it('reads by row/column with clamping', () => {
		expect(field.get(0, 0)).toBe(0);
		expect(field.get(1, 1)).toBe(3);
		expect(field.get(-5, 99)).toBe(1);
	});

	it('interpolates in world coordinates', () => {
		expect(field.sample(0, 0)).toBe(0);
		expect(field.sample(1, 1)).toBe(3);
		expect(field.sample(0.5, 0.5)).toBeCloseTo(1.5, 6);
	});

	it('reports its min and max', () => {
		expect(field.minMax()).toEqual([0, 3]);
	});
});
