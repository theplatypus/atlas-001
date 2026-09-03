import { describe, expect, it } from 'vitest';
import {
	chamferDistance,
	signedCoastDistance
} from '../../src/lib/world/generation/distanceField.js';

const square = { width: 5, height: 5, cellWidth: 1, cellHeight: 1 };

describe('chamfer distance', () => {
	it('is zero on the seeds and grows away from them', () => {
		// Single seed in the middle of a 5x5 grid.
		const dist = chamferDistance((i) => i === 12, square);
		expect(dist[12]).toBe(0);
		expect(dist[11]).toBeCloseTo(1, 5);
		expect(dist[7]).toBeCloseTo(1, 5);
		expect(dist[6]).toBeCloseTo(Math.SQRT2, 5);
		// Corner is further than any edge-adjacent cell.
		expect(dist[0]!).toBeGreaterThan(dist[6]!);
	});

	it('honours non-square cells', () => {
		const dist = chamferDistance((i) => i === 12, {
			...square,
			cellWidth: 2,
			cellHeight: 0.5
		});
		expect(dist[11]).toBeCloseTo(2, 5);
		expect(dist[7]).toBeCloseTo(0.5, 5);
	});

	it('approximates Euclidean distance within chamfer error', () => {
		const dist = chamferDistance((i) => i === 0, { ...square, width: 9, height: 9 });
		const exact = Math.hypot(8, 8);
		// The 3x3 chamfer over-estimates diagonals slightly. The lower bound is
		// relative because distances accumulate in Float32.
		expect(dist[80]!).toBeGreaterThan(exact * (1 - 1e-5));
		expect(dist[80]!).toBeLessThan(exact * 1.09);
	});
});

describe('signed coast distance', () => {
	it('is positive on land, negative at sea and near zero at the shore', () => {
		// Left half land, right half ocean.
		const mask = new Float32Array(25);
		for (let row = 0; row < 5; row++) {
			for (let col = 0; col < 5; col++) mask[row * 5 + col] = col < 2 ? 1 : 0;
		}
		const signed = signedCoastDistance(mask, square);
		for (let row = 0; row < 5; row++) {
			expect(signed[row * 5 + 0]!).toBeGreaterThan(0);
			expect(signed[row * 5 + 1]!).toBeCloseTo(1, 5);
			expect(signed[row * 5 + 2]!).toBeCloseTo(-1, 5);
			expect(signed[row * 5 + 4]!).toBeLessThan(0);
		}
	});

	it('handles an all-land grid without producing NaN', () => {
		const mask = new Float32Array(25).fill(1);
		const signed = signedCoastDistance(mask, square);
		for (const value of signed) expect(Number.isFinite(value)).toBe(true);
	});
});
