import { describe, expect, it } from 'vitest';
import {
	meanAnomaly,
	orbitalYear,
	trueAnomaly
} from '../../src/lib/world/generation/climate/orbit.js';

const TWO_PI = Math.PI * 2;

describe('orbit', () => {
	/** Difference between two angles, in (-pi, pi]. */
	const apart = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

	it('reduces to uniform motion on a circular orbit', () => {
		for (let i = 0; i < 12; i++) {
			const m = (TWO_PI * i) / 12;
			expect(apart(trueAnomaly(m, 0), m)).toBeCloseTo(0, 10);
		}
	});

	it('inverts Kepler’s equation: mean -> true -> mean returns the input', () => {
		for (const e of [0, 0.0167, 0.1, 0.4, 0.8]) {
			for (let i = 0; i < 16; i++) {
				const m = -Math.PI + (TWO_PI * i) / 16;
				expect(apart(meanAnomaly(trueAnomaly(m, e), e), m), `e=${e}`).toBeCloseTo(0, 8);
			}
		}
	});

	it('puts the planet closest to its star at perihelion', () => {
		const samples = 720;
		const year = orbitalYear({ eccentricity: 0.2, perihelion: 90 }, samples);
		let brightest = 0;
		for (let k = 1; k < samples; k++) {
			if (year.distanceFactor[k]! > year.distanceFactor[brightest]!) brightest = k;
		}
		// Perihelion at a solar longitude of 90 degrees: a quarter turn on.
		const longitude = Math.atan2(
			Math.sin(year.longitude[brightest]!),
			Math.cos(year.longitude[brightest]!)
		);
		expect((longitude * 180) / Math.PI).toBeCloseTo(90, 0);
	});

	it('varies the sunlight by the amount Earth’s orbit does', () => {
		// (a/r)^2 runs from (1-e)^-2 to (1+e)^-2: about 6.9 per cent for Earth.
		const year = orbitalYear({ eccentricity: 0.0167, perihelion: 283 }, 360);
		const values = Array.from(year.distanceFactor);
		const spread = Math.max(...values) / Math.min(...values) - 1;
		expect(spread).toBeGreaterThan(0.06);
		expect(spread).toBeLessThan(0.08);
	});

	it('starts the year at the vernal equinox whatever the orbit', () => {
		for (const orbit of [
			{ eccentricity: 0, perihelion: 0 },
			{ eccentricity: 0.3, perihelion: 137 }
		]) {
			const year = orbitalYear(orbit, 360);
			expect(Math.sin(year.longitude[0]!), JSON.stringify(orbit)).toBeCloseTo(0, 6);
			expect(Math.cos(year.longitude[0]!)).toBeCloseTo(1, 6);
		}
	});

	it('sweeps exactly one turn per year', () => {
		const samples = 360;
		const year = orbitalYear({ eccentricity: 0.4, perihelion: 40 }, samples);
		let turned = 0;
		for (let k = 1; k < samples; k++) {
			const step = year.longitude[k]! - year.longitude[k - 1]!;
			turned += Math.atan2(Math.sin(step), Math.cos(step));
			// An eccentric orbit never runs backwards, only faster and slower.
			expect(step).toBeGreaterThan(0);
		}
		expect(turned).toBeCloseTo(TWO_PI - (year.longitude[1]! - year.longitude[0]!), 2);
	});
});
