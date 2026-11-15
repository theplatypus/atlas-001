import { describe, expect, it } from 'vitest';
import { distanceKm, formatDistance, greatCirclePath } from '../../src/lib/editor/measure.js';

describe('ruler measures', () => {
	it('measures great-circle distances on an Earth-sized world', () => {
		// A degree of latitude, and a quarter of the way round the equator.
		expect(distanceKm([0, 0], [0, 1])).toBeCloseTo(111.19, 1);
		expect(distanceKm([0, 0], [90, 0])).toBeCloseTo(10_007, -1);
		// A degree of longitude shrinks towards the poles.
		expect(distanceKm([0, 60], [1, 60])).toBeCloseTo(55.6, 0);
		// The short way round, across the antimeridian.
		expect(distanceKm([179, 0], [-179, 0])).toBeCloseTo(222.4, 0);
	});

	it('writes distances as a person reads them', () => {
		expect(formatDistance(0.25)).toBe('250 m');
		expect(formatDistance(12.345)).toBe('12.3 km');
		expect(formatDistance(4321.6)).toBe('4,322 km');
	});

	it('draws the great circle, ends included, continuous across the antimeridian', () => {
		const path = greatCirclePath([170, 10], [-170, 20]);
		expect(path[0]![0]).toBeCloseTo(170);
		expect(path[path.length - 1]![0]).toBeCloseTo(190);
		expect(path[path.length - 1]![1]).toBeCloseTo(20);
		for (let i = 1; i < path.length; i++) {
			expect(Math.abs(path[i]![0] - path[i - 1]![0])).toBeLessThan(5);
		}
		// Between two points at the same latitude, it bows towards the pole.
		const arc = greatCirclePath([-40, 50], [40, 50]);
		expect(arc[32]![1]).toBeGreaterThan(55);
	});
});
