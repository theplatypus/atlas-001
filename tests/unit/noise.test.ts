import { describe, expect, it } from 'vitest';
import {
	createNoise2D,
	fbm2D,
	ridged2D,
	smoothstep,
	toUnit
} from '../../src/lib/world/generation/noise.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';

const params = { octaves: 5, frequency: 0.05, persistence: 0.5, lacunarity: 2 };

describe('noise', () => {
	it('is deterministic for the same seed', () => {
		const a = createNoise2D(rngFromString('noise'));
		const b = createNoise2D(rngFromString('noise'));
		for (let i = 0; i < 50; i++) {
			expect(a(i * 0.37, i * -0.61)).toBe(b(i * 0.37, i * -0.61));
		}
	});

	it('differs for a different seed', () => {
		const a = createNoise2D(rngFromString('noise-a'));
		const b = createNoise2D(rngFromString('noise-b'));
		const differences = Array.from({ length: 50 }, (_, i) => a(i, i) !== b(i, i)).filter(Boolean);
		expect(differences.length).toBeGreaterThan(40);
	});

	it('stays within roughly [-1, 1] and is not constant', () => {
		const noise = createNoise2D(rngFromString('range'));
		let min = Infinity;
		let max = -Infinity;
		for (let y = 0; y < 60; y++) {
			for (let x = 0; x < 60; x++) {
				const v = noise(x * 0.13, y * 0.17);
				min = Math.min(min, v);
				max = Math.max(max, v);
			}
		}
		expect(min).toBeGreaterThanOrEqual(-1.05);
		expect(max).toBeLessThanOrEqual(1.05);
		expect(max - min).toBeGreaterThan(0.5);
	});

	it('is continuous: nearby samples stay close', () => {
		const noise = createNoise2D(rngFromString('continuity'));
		for (let i = 0; i < 200; i++) {
			const x = i * 0.31;
			const y = i * -0.19;
			expect(Math.abs(noise(x, y) - noise(x + 1e-4, y + 1e-4))).toBeLessThan(0.01);
		}
	});

	it('normalises fBm and ridged output into their stated ranges', () => {
		const noise = createNoise2D(rngFromString('fbm'));
		for (let i = 0; i < 500; i++) {
			const x = i * 0.7;
			const y = i * -0.4;
			const f = fbm2D(noise, x, y, params);
			expect(f).toBeGreaterThanOrEqual(-1.05);
			expect(f).toBeLessThanOrEqual(1.05);
			const r = ridged2D(noise, x, y, params);
			expect(r).toBeGreaterThanOrEqual(0);
			expect(r).toBeLessThanOrEqual(1.05);
			expect(toUnit(f)).toBeGreaterThanOrEqual(0);
			expect(toUnit(f)).toBeLessThanOrEqual(1);
		}
	});

	it('clamps smoothstep at its edges', () => {
		expect(smoothstep(0, 1, -5)).toBe(0);
		expect(smoothstep(0, 1, 5)).toBe(1);
		expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 10);
	});
});
