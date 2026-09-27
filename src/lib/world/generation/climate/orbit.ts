import { clamp } from '../noise.js';

/**
 * Where the planet is in its orbit, and how far from its star.
 *
 * Two parameters beyond the tilt, and they are the other two Milankovitch
 * cycles: eccentricity stretches the orbit, and the longitude of perihelion
 * says which season the planet is closest in. Together they decide whether the
 * two hemispheres get the same seasons or whether one of them gets a short
 * fierce summer and a long mild winter while the other gets the opposite.
 *
 * Time is measured from the northern vernal equinox, so a phase of 0.25 is the
 * northern summer solstice whatever the orbit does.
 */

const TWO_PI = Math.PI * 2;
const DEGREES = Math.PI / 180;

export interface Orbit {
	/** 0 is a circle. Earth is 0.0167. */
	eccentricity: number;
	/** Solar longitude of perihelion, in degrees from the vernal equinox. Earth is 283. */
	perihelion: number;
}

/**
 * True anomaly from mean anomaly.
 *
 * Kepler's equation `E - e sin E = M` has no closed-form inverse, so it is
 * solved by Newton iteration. It converges in a handful of steps for any
 * eccentricity a planet with a stable climate could have.
 */
export function trueAnomaly(meanAnomaly: number, eccentricity: number): number {
	const e = clamp(eccentricity, 0, 0.95);
	let eccentric = meanAnomaly;
	for (let i = 0; i < 16; i++) {
		const residual = eccentric - e * Math.sin(eccentric) - meanAnomaly;
		const slope = 1 - e * Math.cos(eccentric);
		const step = residual / slope;
		eccentric -= step;
		if (Math.abs(step) < 1e-13) break;
	}
	return (
		2 *
		Math.atan2(
			Math.sqrt(1 + e) * Math.sin(eccentric / 2),
			Math.sqrt(1 - e) * Math.cos(eccentric / 2)
		)
	);
}

/** Mean anomaly from true anomaly: the closed-form direction, used to place the equinox. */
export function meanAnomaly(trueAnomalyRadians: number, eccentricity: number): number {
	const e = clamp(eccentricity, 0, 0.95);
	const eccentric =
		2 *
		Math.atan2(
			Math.sqrt(1 - e) * Math.sin(trueAnomalyRadians / 2),
			Math.sqrt(1 + e) * Math.cos(trueAnomalyRadians / 2)
		);
	return eccentric - e * Math.sin(eccentric);
}

export interface OrbitalYear {
	/** Solar longitude at each sample, in radians from the vernal equinox. */
	longitude: Float64Array;
	/** `(a/r)^2` at each sample: how much brighter the star is than at mean distance. */
	distanceFactor: Float64Array;
}

/**
 * Samples one year at equal intervals of *time*.
 *
 * Equal time rather than equal solar longitude is the whole point of doing the
 * orbit properly: on an eccentric orbit the planet sweeps through the seasons
 * near perihelion faster than the ones near aphelion, so the hemisphere whose
 * winter falls at perihelion gets a winter that is both milder and shorter.
 */
export function orbitalYear(orbit: Orbit, samples: number): OrbitalYear {
	const e = clamp(orbit.eccentricity, 0, 0.95);
	const perihelion = orbit.perihelion * DEGREES;
	// Time zero is the vernal equinox, where the solar longitude is zero and the
	// true anomaly is therefore minus the longitude of perihelion.
	const atEquinox = meanAnomaly(-perihelion, e);
	const longitude = new Float64Array(samples);
	const distanceFactor = new Float64Array(samples);
	for (let k = 0; k < samples; k++) {
		const mean = atEquinox + (TWO_PI * k) / samples;
		const anomaly = trueAnomaly(mean, e);
		longitude[k] = anomaly + perihelion;
		const inverseRadius = (1 + e * Math.cos(anomaly)) / (1 - e * e);
		distanceFactor[k] = inverseRadius * inverseRadius;
	}
	return { longitude, distanceFactor };
}
