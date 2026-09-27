import { dailyInsolation } from './insolation.js';
import { orbitalYear } from './orbit.js';
import type { Orbit } from './orbit.js';

/**
 * How much of the seasonal swing in sunlight the ground actually feels.
 *
 * The forcing is known exactly - `dailyInsolation` gives the sunlight at every
 * latitude on every day of the year - but the surface does not follow it. It
 * has heat capacity, so it lags behind and never reaches the temperature the
 * instantaneous sunlight would imply. Written as an energy balance over a slab
 * of depth `d`:
 *
 *     C dT/dt = (1 - albedo) S(t) - B T          C = rho c d
 *
 * which is a first-order low-pass filter. Its response to a forcing harmonic
 * at `n` cycles per year is a gain of `1 / sqrt(1 + (n tau)^2)` and a lag of
 * `arctan(n tau)`, where
 *
 *     tau = omega C / B
 *
 * is the one dimensionless number that matters: the response time of the
 * surface measured in radians of the annual cycle. Everything seasonal falls
 * out of it.
 *
 *   ocean, 60 m of mixed layer   tau ~ 6     a tenth of the swing, ~80 days late
 *   land, a few metres           tau ~ 0.3   nearly the full swing, ~2 weeks late
 *
 * That contrast is continentality. It is why Dublin and Moscow sit at the same
 * latitude with the same annual mean and completely different winters, and it
 * costs one number per cell to model.
 *
 * Two consequences worth stating, because they are what keeps this consistent
 * with the annual-mean model it sits on top of:
 *
 *   - A linear filter preserves the mean. Thermal inertia moves heat between
 *     the seasons and never changes the annual average, so this module returns
 *     an *anomaly* and the annual mean temperature stays exactly as the
 *     insolation gradient set it.
 *   - The damping `B` is much larger than the radiative value used for climate
 *     sensitivity, because a seasonal anomaly is also flattened by the
 *     atmosphere carrying heat away from it. That transport is already in `B`,
 *     which is why the heat-transport parameter does not appear here.
 */

/** Solar constant, W/m^2. */
const SOLAR_CONSTANT = 1361;
/** Planetary albedo: the share of sunlight reflected straight back. */
const ALBEDO = 0.3;
/** Volumetric heat capacity of water, J/m^3/K. */
const WATER_HEAT_CAPACITY = 4.2e6;
/** Angular frequency of the annual cycle, rad/s. */
const ANNUAL_FREQUENCY = (2 * Math.PI) / (365.25 * 86400);

/**
 * Response time of a slab of water-equivalent depth, in radians of the year.
 *
 * Land is quoted as a water-equivalent depth because what matters is the heat
 * capacity per square metre, not what the material is.
 */
export function responseTime(depthMetres: number, damping: number): number {
	return (
		(ANNUAL_FREQUENCY * WATER_HEAT_CAPACITY * Math.max(depthMetres, 0)) / Math.max(damping, 1e-6)
	);
}

export interface SeasonalForcing {
	/** Samples per year. */
	readonly samples: number;
	/** Harmonics retained. */
	readonly harmonics: number;
	/** `cosBasis[h * samples + k]`, shared by every latitude. */
	readonly cosBasis: Float64Array;
	readonly sinBasis: Float64Array;
	readonly year: { longitude: Float64Array; distanceFactor: Float64Array };
}

/**
 * Fixed part of the seasonal calculation: the orbit, and the Fourier basis.
 *
 * Built once per world. Keeping the basis out of the per-cell loop is what
 * makes the seasonal pass affordable - reconstructing a year of temperatures
 * for a cell is then multiply-add only, with no trigonometry at all.
 */
export function createSeasonalForcing(orbit: Orbit, samples = 48, harmonics = 3): SeasonalForcing {
	const cosBasis = new Float64Array(harmonics * samples);
	const sinBasis = new Float64Array(harmonics * samples);
	for (let h = 1; h <= harmonics; h++) {
		for (let k = 0; k < samples; k++) {
			const angle = (2 * Math.PI * h * k) / samples;
			cosBasis[(h - 1) * samples + k] = Math.cos(angle);
			sinBasis[(h - 1) * samples + k] = Math.sin(angle);
		}
	}
	return { samples, harmonics, cosBasis, sinBasis, year: orbitalYear(orbit, samples) };
}

/**
 * Harmonics of the equilibrium temperature anomaly at one latitude, in Kelvin.
 *
 * "Equilibrium" meaning the temperature a surface with no heat capacity would
 * sit at: the full swing, before any of it is damped out. Written into `cosOut`
 * and `sinOut` so a row of the grid costs no allocation.
 */
export function equilibriumHarmonics(
	latitude: number,
	axialTilt: number,
	damping: number,
	forcing: SeasonalForcing,
	scratch: Float64Array,
	cosOut: Float64Array,
	sinOut: Float64Array
): void {
	const { samples, harmonics, cosBasis, sinBasis, year } = forcing;
	let mean = 0;
	for (let k = 0; k < samples; k++) {
		const value = dailyInsolation(latitude, year.longitude[k]!, axialTilt, year.distanceFactor[k]!);
		scratch[k] = value;
		mean += value;
	}
	mean /= samples;

	// Sunlight anomaly in W/m^2, converted to the temperature anomaly it would
	// hold the surface at: absorbed forcing over the damping.
	const scale = ((1 - ALBEDO) * SOLAR_CONSTANT) / Math.max(damping, 1e-6);
	for (let k = 0; k < samples; k++) scratch[k] = (scratch[k]! - mean) * scale;

	for (let h = 1; h <= harmonics; h++) {
		let a = 0;
		let b = 0;
		const offset = (h - 1) * samples;
		for (let k = 0; k < samples; k++) {
			a += scratch[k]! * cosBasis[offset + k]!;
			b += scratch[k]! * sinBasis[offset + k]!;
		}
		cosOut[h - 1] = (2 * a) / samples;
		sinOut[h - 1] = (2 * b) / samples;
	}
}

/**
 * Damps and delays those harmonics for a surface of response time `tau`, and
 * writes the resulting year of temperature anomalies into `out`.
 *
 * The phase shift needs no trigonometry: for a lag of `arctan(n tau)` the
 * cosine and sine of that angle are `g` and `n tau g` with `g` the gain, so
 * rotating a harmonic is four multiplies.
 */
export function seasonalAnomaly(
	cosIn: Float64Array,
	sinIn: Float64Array,
	tau: number,
	forcing: SeasonalForcing,
	out: Float64Array
): void {
	const { samples, harmonics, cosBasis, sinBasis } = forcing;
	out.fill(0);
	for (let h = 1; h <= harmonics; h++) {
		const lag = h * tau;
		const gainSquared = 1 / (1 + lag * lag);
		const a = cosIn[h - 1]!;
		const b = sinIn[h - 1]!;
		const dampedCos = gainSquared * (a - b * lag);
		const dampedSin = gainSquared * (b + a * lag);
		const offset = (h - 1) * samples;
		for (let k = 0; k < samples; k++) {
			out[k] = out[k]! + dampedCos * cosBasis[offset + k]! + dampedSin * sinBasis[offset + k]!;
		}
	}
}
