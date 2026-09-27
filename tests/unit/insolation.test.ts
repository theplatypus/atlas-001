import { describe, expect, it } from 'vitest';
import {
	insolationGradient,
	latitudeTemperature,
	meanRadiativeShape,
	relativeInsolation
} from '../../src/lib/world/generation/climate/insolation.js';

const EARTH_TILT = 23.44;

describe('annual-mean insolation', () => {
	it('reproduces the published coefficient for Earth', () => {
		// s2 = -0.477 is the value quoted in the energy-balance literature.
		expect(insolationGradient(EARTH_TILT)).toBeCloseTo(-0.477, 3);
	});

	it('reproduces the observed equator-to-pole insolation ratio', () => {
		const ratio = relativeInsolation(0, EARTH_TILT) / relativeInsolation(90, EARTH_TILT);
		// Observed is about 2.4.
		expect(ratio).toBeGreaterThan(2.2);
		expect(ratio).toBeLessThan(2.6);
	});

	it('is steepest with no tilt at all', () => {
		expect(insolationGradient(0)).toBeCloseTo(-0.625, 3);
		expect(insolationGradient(0)).toBeLessThan(insolationGradient(EARTH_TILT));
	});

	it('flattens completely at 54.7 degrees', () => {
		// Where 3 sin^2(tilt) = 2, every latitude receives the same annual total.
		expect(insolationGradient(54.7356)).toBeCloseTo(0, 4);
		expect(relativeInsolation(0, 54.7356)).toBeCloseTo(relativeInsolation(90, 54.7356), 4);
	});

	it('inverts above that: a planet on its side has sunnier poles', () => {
		expect(insolationGradient(90)).toBeGreaterThan(0);
		expect(relativeInsolation(90, 90)).toBeGreaterThan(relativeInsolation(0, 90));
	});

	it('averages to the planetary mean over the sphere', () => {
		for (const tilt of [0, 23.44, 54.7, 90]) {
			let weighted = 0;
			let weight = 0;
			for (let i = 0; i < 1800; i++) {
				const latitude = -90 + ((i + 0.5) * 180) / 1800;
				const area = Math.cos((latitude * Math.PI) / 180);
				weighted += relativeInsolation(latitude, tilt) * area;
				weight += area;
			}
			// The expansion is normalised, so the area-weighted mean is 1.
			expect(weighted / weight, `tilt ${tilt}`).toBeCloseTo(1, 3);
		}
	});

	it('is symmetric about the equator', () => {
		for (const latitude of [10, 35, 60, 85]) {
			expect(relativeInsolation(latitude, EARTH_TILT)).toBeCloseTo(
				relativeInsolation(-latitude, EARTH_TILT),
				10
			);
		}
	});
});

describe('latitude temperature profile', () => {
	// The transport that fits Earth's observed profile once the ice-albedo
	// feedback is in the model: a weaker one leaves the poles far colder than
	// they are, because the feedback then has the whole gradient to work on.
	const earth = { meanTemperature: 16, axialTilt: EARTH_TILT, heatTransport: 0.4 };

	it('lands near the observed profile with Earth-like settings', () => {
		const at = latitudeTemperature(earth);
		// Observed annual means: about 26 at the equator, 10 at 45, -18 at the pole.
		expect(at(0)).toBeGreaterThan(24);
		expect(at(0)).toBeLessThan(31);
		expect(at(45)).toBeGreaterThan(2);
		expect(at(45)).toBeLessThan(14);
		expect(at(90)).toBeGreaterThan(-28);
		expect(at(90)).toBeLessThan(-12);
	});

	it('holds the global mean whatever the tilt and transport', () => {
		for (const axialTilt of [0, 23.44, 60, 90]) {
			for (const heatTransport of [0, 0.3, 0.9]) {
				const at = latitudeTemperature({ meanTemperature: 14, axialTilt, heatTransport });
				let weighted = 0;
				let weight = 0;
				for (let i = 0; i < 900; i++) {
					const latitude = -90 + ((i + 0.5) * 180) / 900;
					const area = Math.cos((latitude * Math.PI) / 180);
					weighted += at(latitude) * area;
					weight += area;
				}
				// Mean temperature is the knob for the overall level, so changing the
				// gradient must not drag the whole world warmer or colder.
				expect(weighted / weight, `tilt ${axialTilt} transport ${heatTransport}`).toBeCloseTo(
					14,
					0
				);
			}
		}
	});

	it('narrows the gradient as heat transport rises', () => {
		const spread = (heatTransport: number): number => {
			const at = latitudeTemperature({ ...earth, heatTransport });
			return at(0) - at(90);
		};
		expect(spread(0)).toBeGreaterThan(spread(0.3));
		expect(spread(0.3)).toBeGreaterThan(spread(0.7));
		// Full transport is an isothermal planet.
		expect(spread(1)).toBeCloseTo(0, 6);
	});

	it('narrows the gradient as the tilt approaches 54.7 degrees', () => {
		const spread = (axialTilt: number): number => {
			const at = latitudeTemperature({ ...earth, axialTilt });
			return at(0) - at(90);
		};
		expect(spread(0)).toBeGreaterThan(spread(23.44));
		expect(spread(23.44)).toBeGreaterThan(spread(45));
		expect(spread(54.7356)).toBeCloseTo(0, 1);
	});

	it('gives a heavily tilted planet warm poles and a cold equator', () => {
		const at = latitudeTemperature({ ...earth, axialTilt: 85 });
		expect(at(90)).toBeGreaterThan(at(0));
	});

	it('normalises over the sphere, not over the world extent', () => {
		// A regional world samples the planet's profile; it does not redefine it.
		expect(meanRadiativeShape(EARTH_TILT)).toBeCloseTo(meanRadiativeShape(EARTH_TILT, 3600), 4);
	});
});
