import { describe, expect, it } from 'vitest';
import {
	dailyInsolation,
	relativeInsolation
} from '../../src/lib/world/generation/climate/insolation.js';
import { orbitalYear } from '../../src/lib/world/generation/climate/orbit.js';
import {
	createSeasonalForcing,
	equilibriumHarmonics,
	responseTime,
	seasonalAnomaly
} from '../../src/lib/world/generation/climate/seasons.js';

const EARTH_TILT = 23.44;
const SOLAR_CONSTANT = 1361;
const SOLSTICE = Math.PI / 2;

describe('daily insolation', () => {
	it('matches the textbook value at the equator on an equinox', () => {
		// With the sun overhead and a twelve hour day the daily mean is S0/pi.
		expect(dailyInsolation(0, 0, EARTH_TILT) * SOLAR_CONSTANT).toBeCloseTo(
			SOLAR_CONSTANT / Math.PI,
			3
		);
	});

	it('gives the summer pole more sun in a day than the equator ever gets', () => {
		// Under a sun that never sets the daily mean is S0 sin(tilt) - 541 W/m2,
		// which is more than the 433 the equator receives at an equinox.
		const pole = dailyInsolation(90, SOLSTICE, EARTH_TILT) * SOLAR_CONSTANT;
		expect(pole).toBeCloseTo(SOLAR_CONSTANT * Math.sin((EARTH_TILT * Math.PI) / 180), 0);
		expect(pole).toBeGreaterThan(dailyInsolation(0, 0, EARTH_TILT) * SOLAR_CONSTANT);
	});

	it('puts the opposite pole in darkness', () => {
		expect(dailyInsolation(-90, SOLSTICE, EARTH_TILT)).toBe(0);
		expect(dailyInsolation(-75, SOLSTICE, EARTH_TILT)).toBe(0);
	});

	it('averages over the sphere and the year to what the orbit dictates', () => {
		// The sphere intercepts a disc and radiates from its whole surface, so a
		// circular orbit gives a global mean of exactly S0/4, and an eccentric
		// one gives S0/4 divided by sqrt(1 - e^2) - the planet spends longer on
		// the far leg of the orbit, but not long enough to make up for it. This
		// is the check that the geometry and the orbit are both right.
		for (const orbit of [
			{ eccentricity: 0, perihelion: 0 },
			{ eccentricity: 0.3, perihelion: 137 }
		]) {
			for (const tilt of [0, EARTH_TILT, 70]) {
				const year = orbitalYear(orbit, 400);
				let weighted = 0;
				let weight = 0;
				for (let i = 0; i < 400; i++) {
					const latitude = -90 + ((i + 0.5) * 180) / 400;
					const area = Math.cos((latitude * Math.PI) / 180);
					let sum = 0;
					for (let k = 0; k < 400; k++) {
						sum += dailyInsolation(latitude, year.longitude[k]!, tilt, year.distanceFactor[k]!);
					}
					weighted += (sum / 400) * area;
					weight += area;
				}
				const expected = 0.25 / Math.sqrt(1 - orbit.eccentricity ** 2);
				expect(weighted / weight, `tilt ${tilt} e ${orbit.eccentricity}`).toBeCloseTo(expected, 3);
			}
		}
	});

	it('averages over the year to the annual-mean profile it sits beside', () => {
		// The annual mean is modelled in closed form, truncated at the second
		// Legendre polynomial; this integrates the exact daily values instead.
		// They must agree, or the seasons would swing about the wrong average.
		const year = orbitalYear({ eccentricity: 0, perihelion: 0 }, 400);
		for (const latitude of [0, 15, 30, 45, 60, 75, 90]) {
			let sum = 0;
			for (let k = 0; k < 400; k++)
				sum += dailyInsolation(latitude, year.longitude[k]!, EARTH_TILT);
			const exact = sum / 400 / 0.25;
			const closedForm = relativeInsolation(latitude, EARTH_TILT);
			// Within 5 per cent: the residual is the P4 term the expansion drops.
			expect(closedForm / exact, `${latitude} degrees`).toBeCloseTo(1, 1);
		}
	});
});

describe('seasonal response', () => {
	const samples = 48;
	const harmonics = 3;
	const forcing = createSeasonalForcing(
		{ eccentricity: 0.0167, perihelion: 283 },
		samples,
		harmonics
	);
	const scratch = new Float64Array(samples);
	const cos = new Float64Array(harmonics);
	const sin = new Float64Array(harmonics);
	const out = new Float64Array(samples);

	/** Seasonal swing and the delay of its peak, for one latitude and surface. */
	function cycle(latitude: number, depth: number, tilt = EARTH_TILT, damping = 12) {
		equilibriumHarmonics(latitude, tilt, damping, forcing, scratch, cos, sin);
		seasonalAnomaly(cos, sin, responseTime(depth, damping), forcing, out);
		let high = -Infinity;
		let low = Infinity;
		let peak = 0;
		let mean = 0;
		for (let k = 0; k < samples; k++) {
			mean += out[k]!;
			if (out[k]! > high) {
				high = out[k]!;
				peak = k;
			}
			if (out[k]! < low) low = out[k]!;
		}
		// The June solstice falls a quarter of the way through the year.
		const lagDays = ((peak / samples - 0.25) * 365.25 + 365.25) % 365.25;
		return { range: high - low, lagDays, mean: mean / samples, high, low };
	}

	it('leaves the annual mean untouched, whatever the surface', () => {
		// The whole design rests on this: heat capacity moves warmth between the
		// seasons and never changes the average, so the seasonal pass can be
		// layered onto the annual-mean temperature without disturbing it.
		for (const depth of [0.5, 4, 60, 200]) {
			for (const latitude of [0, 35, 70]) {
				expect(cycle(latitude, depth).mean, `${latitude} at ${depth} m`).toBeCloseTo(0, 9);
			}
		}
	});

	it('gives a deep ocean a small late swing and dry land a large prompt one', () => {
		const ocean = cycle(53, 60);
		const land = cycle(53, 4);
		expect(ocean.range).toBeLessThan(land.range / 2);
		expect(ocean.lagDays).toBeGreaterThan(land.lagDays + 30);
	});

	it('reproduces the observed maritime and continental extremes', () => {
		// Open ocean near 53N swings about 6 K over the year; a continental
		// interior at the same latitude swings about 25 K.
		expect(cycle(53, 60).range).toBeGreaterThan(4);
		expect(cycle(53, 60).range).toBeLessThan(9);
		expect(cycle(56, 4).range).toBeGreaterThan(20);
		expect(cycle(56, 4).range).toBeLessThan(30);
	});

	it('delays the peak of summer past the solstice', () => {
		// Nowhere warms fastest on the longest day: the ground is still catching
		// up. Land peaks a few weeks after, the ocean a couple of months.
		expect(cycle(45, 4).lagDays).toBeGreaterThan(7);
		expect(cycle(45, 4).lagDays).toBeLessThan(45);
		expect(cycle(45, 60).lagDays).toBeGreaterThan(45);
	});

	it('has no seasons on an upright planet in a circular orbit', () => {
		const upright = createSeasonalForcing({ eccentricity: 0, perihelion: 0 }, samples, harmonics);
		const a = new Float64Array(harmonics);
		const b = new Float64Array(harmonics);
		const anomaly = new Float64Array(samples);
		for (const latitude of [0, 45, 80]) {
			equilibriumHarmonics(latitude, 0, 12, upright, scratch, a, b);
			seasonalAnomaly(a, b, responseTime(4, 12), upright, anomaly);
			for (let k = 0; k < samples; k++) {
				expect(Math.abs(anomaly[k]!), `${latitude} degrees`).toBeLessThan(1e-9);
			}
		}
	});

	it('makes the seasons fiercer as the planet tips further over', () => {
		let previous = 0;
		for (const tilt of [5, 15, 25, 40, 60]) {
			const range = cycle(45, 4, tilt).range;
			expect(range, `tilt ${tilt}`).toBeGreaterThan(previous);
			previous = range;
		}
	});

	it('swings the equator twice a year once the tropics pass under the sun', () => {
		// At high tilt the sun crosses the equator twice, so the equator has two
		// summers: the semiannual harmonic outgrows the annual one.
		equilibriumHarmonics(0, 45, 12, forcing, scratch, cos, sin);
		const annual = Math.hypot(cos[0]!, sin[0]!);
		const semiannual = Math.hypot(cos[1]!, sin[1]!);
		expect(semiannual).toBeGreaterThan(annual);
	});

	it('makes one hemisphere’s seasons harsher than the other’s on an eccentric orbit', () => {
		// Perihelion in northern winter: the north gets a mild short winter and
		// the south a fierce one. Nothing else in the model can do this.
		const eccentric = createSeasonalForcing(
			{ eccentricity: 0.25, perihelion: 283 },
			samples,
			harmonics
		);
		const a = new Float64Array(harmonics);
		const b = new Float64Array(harmonics);
		const anomaly = new Float64Array(samples);
		const extremes = (latitude: number) => {
			equilibriumHarmonics(latitude, EARTH_TILT, 12, eccentric, scratch, a, b);
			seasonalAnomaly(a, b, responseTime(4, 12), eccentric, anomaly);
			let high = -Infinity;
			let low = Infinity;
			for (let k = 0; k < samples; k++) {
				if (anomaly[k]! > high) high = anomaly[k]!;
				if (anomaly[k]! < low) low = anomaly[k]!;
			}
			return high - low;
		};
		expect(extremes(-50)).toBeGreaterThan(extremes(50) * 1.15);
	});

	it('has no hemispheric asymmetry on a circular orbit', () => {
		const circular = createSeasonalForcing(
			{ eccentricity: 0, perihelion: 283 },
			samples,
			harmonics
		);
		const a = new Float64Array(harmonics);
		const b = new Float64Array(harmonics);
		const anomaly = new Float64Array(samples);
		const range = (latitude: number) => {
			equilibriumHarmonics(latitude, EARTH_TILT, 12, circular, scratch, a, b);
			seasonalAnomaly(a, b, responseTime(4, 12), circular, anomaly);
			let high = -Infinity;
			let low = Infinity;
			for (let k = 0; k < samples; k++) {
				if (anomaly[k]! > high) high = anomaly[k]!;
				if (anomaly[k]! < low) low = anomaly[k]!;
			}
			return high - low;
		};
		expect(range(-50)).toBeCloseTo(range(50), 6);
	});

	it('scales the response time with heat capacity and against damping', () => {
		expect(responseTime(8, 12)).toBeCloseTo(responseTime(4, 12) * 2, 10);
		expect(responseTime(4, 24)).toBeCloseTo(responseTime(4, 12) / 2, 10);
		expect(responseTime(0, 12)).toBe(0);
	});

	it('softens the seasons as the planet resists them harder', () => {
		let previous = Infinity;
		for (const damping of [6, 12, 24, 40]) {
			const range = cycle(50, 4, EARTH_TILT, damping).range;
			expect(range, `damping ${damping}`).toBeLessThan(previous);
			previous = range;
		}
	});
});
