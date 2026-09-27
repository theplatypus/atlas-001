import { describe, expect, it } from 'vitest';
import { climateStep } from '../../src/lib/world/generation/steps/climate.js';
import {
	latitudeTemperature,
	surfaceAlbedo
} from '../../src/lib/world/generation/climate/insolation.js';
import {
	createSeasonalForcing,
	equilibriumHarmonics,
	responseTime,
	seasonalAnomaly
} from '../../src/lib/world/generation/climate/seasons.js';

/**
 * Guards the shipped temperature calibration against observations.
 *
 * Deliberately tied to `climateStep.defaultParams` rather than to numbers
 * written out here: the other climate tests pin the mechanisms at a stated
 * damping, and would go on passing if the defaults drifted away from anything
 * real. This one fails if they do.
 */
const P = climateStep.defaultParams;

/** Observed zonal-mean annual surface air temperature, band midpoints. */
const ANNUAL: [number, number][] = [
	[5, 26.2],
	[15, 25.8],
	[25, 22.5],
	[35, 17.5],
	[45, 11.5],
	[55, 4.5],
	[65, -3.0],
	[75, -11.0]
];

/** Observed annual range over land: warmest month minus coldest. */
const SWING: [number, number][] = [
	[5, 2],
	[25, 15],
	[45, 25],
	[65, 38]
];

describe('temperature calibration', () => {
	const profile = latitudeTemperature(P);
	const samples = 48;
	const forcing = createSeasonalForcing(P, samples, 3);
	const scratch = new Float64Array(samples);
	const cos = new Float64Array(3);
	const sin = new Float64Array(3);
	const out = new Float64Array(samples);

	/**
	 * Warmest and coldest the year gets over continental land at a latitude.
	 *
	 * Follows the same path the kernel does, so this measures what the world
	 * will actually be given rather than what the physics could give.
	 */
	function land(latitude: number): { summer: number; winter: number; swing: number } {
		const mean = profile(latitude);
		equilibriumHarmonics(latitude, P.axialTilt, P.seasonalDamping, forcing, scratch, cos, sin);
		seasonalAnomaly(cos, sin, responseTime(P.landHeatDepth, P.seasonalDamping), forcing, out);
		let high = -Infinity;
		let low = Infinity;
		for (let k = 0; k < samples; k++) {
			if (out[k]! > high) high = out[k]!;
			if (out[k]! < low) low = out[k]!;
		}
		return { summer: mean + high, winter: mean + low, swing: high - low };
	}

	it('follows the observed annual profile to within a degree and a half', () => {
		let squared = 0;
		let weight = 0;
		for (const [latitude, observed] of ANNUAL) {
			const area = Math.cos((latitude * Math.PI) / 180);
			squared += area * (profile(latitude) - observed) ** 2;
			weight += area;
		}
		expect(Math.sqrt(squared / weight)).toBeLessThan(1.5);
	});

	it('is within four degrees at every latitude, not just on average', () => {
		for (const [latitude, observed] of ANNUAL) {
			expect(Math.abs(profile(latitude) - observed), `${latitude} degrees`).toBeLessThan(4);
		}
	});

	it('swings the way land actually swings, from the tropics to the arctic', () => {
		for (const [latitude, observed] of SWING) {
			// Within a third, or two degrees where the swing is small enough that
			// a third of it is not a meaningful quantity.
			const tolerance = Math.max(observed / 3, 2);
			expect(land(latitude).swing, `${latitude} degrees`).toBeGreaterThan(observed - tolerance);
			expect(land(latitude).swing, `${latitude} degrees`).toBeLessThan(observed + tolerance);
		}
	});

	it('gives the arctic a summer above freezing, which is why it has trees', () => {
		// The failure this calibration was written to fix: the interior at 65
		// degrees used to peak near 1 C, below the 10 C tree line, so every
		// high-latitude continent came out as tundra whatever else was true.
		// The observed July mean over land there is about 13 C.
		expect(land(65).summer).toBeGreaterThan(10);
		expect(land(65).summer).toBeLessThan(18);
	});

	it('does not melt the pole to do it', () => {
		// The other side of the same dial. Moving heat poleward to warm the
		// arctic will happily take the ice cap with it if nothing holds it
		// down, and what holds it down is that the cap is white.
		// Bare land at sea level this far north does get a real summer - Eureka
		// sits at 80 degrees and ten metres and reaches +6 in July, against an
		// annual mean of -19. What must not happen is the +13 this gave before
		// the feedback, and the ground is colder again once it has any height.
		expect(land(85).summer).toBeLessThan(11);
		expect(profile(85)).toBeLessThan(-13);
		// The polar year is a tall narrow summer over a long flat winter, so
		// the peak sits well above half the range.
		expect(land(85).summer - profile(85)).toBeGreaterThan(land(85).swing * 0.55);
	});

	it('swings the arctic as hard as the arctic really swings', () => {
		// Continental arctic stations run from 30 K at Cape Chelyuskin through
		// 42 K at Eureka to 62 K in the Verkhoyansk valley. A model that damps
		// the swing to flatter the summer is solving the wrong problem.
		expect(land(78).swing).toBeGreaterThan(30);
		expect(land(85).swing).toBeGreaterThan(30);
	});

	it('lets the ice-albedo feedback cool the poles without seizing up', () => {
		// The feedback is why the poles are 45 degrees below the equator rather
		// than the 25 that sunlight alone buys. Left sharp it gives this model
		// a runaway ice line, so the profile is checked for the jump.
		for (let latitude = 0; latitude < 90; latitude += 1) {
			const drop = profile(latitude) - profile(latitude + 1);
			expect(drop, `${latitude} to ${latitude + 1} degrees`).toBeLessThan(2);
			expect(drop, `${latitude} to ${latitude + 1} degrees`).toBeGreaterThan(-0.5);
		}
	});

	it('reflects more where it is colder, and stays bounded', () => {
		let previous = Infinity;
		for (let t = -60; t <= 40; t += 1) {
			expect(surfaceAlbedo(t)).toBeLessThanOrEqual(previous);
			expect(surfaceAlbedo(t)).toBeGreaterThan(0.2);
			expect(surfaceAlbedo(t)).toBeLessThan(0.55);
			previous = surfaceAlbedo(t);
		}
	});

	it('stays stable for any tilt a world could be given', () => {
		for (const axialTilt of [0, 10, 23.4, 45, 70, 90]) {
			const other = latitudeTemperature({ ...P, axialTilt });
			for (let latitude = 0; latitude <= 90; latitude += 5) {
				expect(Number.isFinite(other(latitude)), `tilt ${axialTilt}`).toBe(true);
				expect(other(latitude), `tilt ${axialTilt}`).toBeGreaterThan(-120);
				expect(other(latitude), `tilt ${axialTilt}`).toBeLessThan(90);
			}
		}
	});
});
