import { describe, expect, it } from 'vitest';
import {
	circulationFactor,
	convergence,
	moistureSupply,
	saturationRatio
} from '../../src/lib/world/generation/climate/circulation.js';

describe('saturation', () => {
	it('matches published saturation vapour pressures', () => {
		// Relative to 15 C, where es is 17.04 hPa. Published values: 6.11 hPa at
		// 0 C, 23.39 at 20, 42.43 at 30.
		expect(saturationRatio(0)).toBeCloseTo(6.11 / 17.04, 2);
		expect(saturationRatio(20)).toBeCloseTo(23.39 / 17.04, 2);
		expect(saturationRatio(30)).toBeCloseTo(42.43 / 17.04, 2);
		expect(saturationRatio(15)).toBeCloseTo(1, 6);
	});

	it('roughly doubles every ten degrees, as Clausius-Clapeyron requires', () => {
		for (const base of [-10, 0, 10, 20]) {
			const ratio = saturationRatio(base + 10) / saturationRatio(base);
			expect(ratio, `${base} C`).toBeGreaterThan(1.7);
			expect(ratio, `${base} C`).toBeLessThan(2.3);
		}
	});

	it('rises everywhere and keeps a trace of moisture in the coldest air', () => {
		let previous = 0;
		for (let t = -80; t <= 40; t += 2) {
			expect(saturationRatio(t), `${t} C`).toBeGreaterThanOrEqual(previous);
			previous = saturationRatio(t);
		}
		// The old linear law reached its floor at -10 C and cut every cold sea
		// off as a source of rain. This one still has something left at -40.
		expect(saturationRatio(-40)).toBeGreaterThan(0);
		expect(saturationRatio(-10)).toBeGreaterThan(0.1);
	});
});

describe('moisture supply', () => {
	it('is the reference at the reference temperature', () => {
		expect(moistureSupply(15)).toBeCloseTo(1, 6);
	});

	it('flattens the equator-to-pole contrast to what is observed', () => {
		// Air at 27 C holds about nine times what air at -8 C does, but the
		// energy budget will not let nine times as much rain fall. The observed
		// ratio between tropical and polar precipitation is nearer two.
		const held = saturationRatio(27) / saturationRatio(-8);
		const falls = moistureSupply(27) / moistureSupply(-8);
		expect(held).toBeGreaterThan(8);
		expect(falls).toBeGreaterThan(1.8);
		expect(falls).toBeLessThan(2.6);
	});

	it('still rises with temperature, just more slowly', () => {
		let previous = 0;
		for (let t = -40; t <= 40; t += 2) {
			expect(moistureSupply(t)).toBeGreaterThanOrEqual(previous);
			previous = moistureSupply(t);
		}
		expect(moistureSupply(30)).toBeGreaterThan(moistureSupply(10));
	});
});

describe('overturning cells', () => {
	it('rises at the equator and the polar front, sinks at the ridge and the pole', () => {
		expect(convergence(0)).toBeCloseTo(1, 10);
		expect(convergence(30)).toBeCloseTo(-1, 10);
		expect(convergence(60)).toBeCloseTo(1, 10);
		expect(convergence(90)).toBeCloseTo(-1, 10);
	});

	it('is symmetric about the equator', () => {
		for (const latitude of [7, 23, 41, 58, 77]) {
			expect(convergence(-latitude)).toBeCloseTo(convergence(latitude), 12);
		}
	});

	it('turns over exactly where the surface wind turns', () => {
		// The cells and the wind bands are the same structure seen two ways, so
		// the sign changes must line up with the 30 and 60 degree boundaries
		// that `prevailingWind` uses.
		expect(convergence(29)).toBeLessThan(0);
		expect(convergence(31)).toBeLessThan(0);
		expect(convergence(15)).toBeCloseTo(0, 10);
		expect(convergence(45)).toBeCloseTo(0, 10);
		expect(convergence(75)).toBeCloseTo(0, 10);
	});

	it('does nothing at all when the circulation is switched off', () => {
		for (const latitude of [0, 25, 50, 90]) {
			expect(circulationFactor(latitude, 0)).toBeCloseTo(1, 12);
		}
	});

	it('makes the wet belts exp(2s) times rainier than the dry ones', () => {
		for (const strength of [0.25, 0.55, 1]) {
			const wet = circulationFactor(0, strength);
			const dry = circulationFactor(30, strength);
			expect(wet / dry, `strength ${strength}`).toBeCloseTo(Math.exp(2 * strength), 6);
		}
	});

	it('puts the driest belt at the subtropical ridge, not at the pole', () => {
		// The point of the whole thing: without it rainfall can only fall away
		// from the equator, and there is no Sahara at 25 degrees.
		const strength = 0.55;
		expect(circulationFactor(25, strength)).toBeLessThan(circulationFactor(50, strength));
		expect(circulationFactor(25, strength)).toBeLessThan(circulationFactor(5, strength));
	});
});
