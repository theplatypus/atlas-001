import { smoothstep } from '../noise.js';

/**
 * Annual-mean sunlight as a function of latitude.
 *
 * The equator-to-pole temperature contrast is not a free choice: it follows
 * from how much sunlight each latitude receives over a year, which depends on
 * one planetary property - the axial tilt.
 *
 * Expanded in Legendre polynomials, the annual-mean insolation is
 *
 *     S(phi) / S_mean  =  1 + s2 * P2(sin phi)
 *
 * with P2(x) = (3x^2 - 1) / 2 and
 *
 *     s2 = (5/16) * (3 sin^2(tilt) - 2)
 *
 * Earth's 23.44 degrees gives s2 = -0.477, the value quoted in the
 * energy-balance literature, and an equator-to-pole insolation ratio of 2.37
 * against an observed 2.4.
 *
 * The shape of that expression is worth knowing:
 *
 *   tilt 0      s2 = -0.625   the steepest possible gradient
 *   tilt 23.4   s2 = -0.477   Earth
 *   tilt 54.7   s2 =  0       every latitude receives the same annual total
 *   tilt 90     s2 = +0.313   the poles receive *more* than the equator
 *
 * The last two are real results, not artefacts: a planet tipped far enough on
 * its side has warm poles and a cold equator.
 */

/** Second Legendre coefficient of the annual-mean insolation. */
export function insolationGradient(axialTilt: number): number {
	const sine = Math.sin((axialTilt * Math.PI) / 180);
	return (5 / 16) * (3 * sine * sine - 2);
}

/** Annual-mean insolation at a latitude, relative to the planetary average. */
export function relativeInsolation(latitude: number, axialTilt: number): number {
	const x = Math.sin((latitude * Math.PI) / 180);
	const p2 = (3 * x * x - 1) / 2;
	return Math.max(0, 1 + insolationGradient(axialTilt) * p2);
}

/**
 * Temperature a latitude would reach with no heat moved around the planet.
 *
 * Radiative equilibrium: each band emits what it absorbs, so temperature goes
 * as the fourth root of the sunlight. Returned relative to the planetary mean,
 * so it can be scaled to whatever mean temperature the world is given.
 */
export function radiativeShape(latitude: number, axialTilt: number): number {
	return Math.pow(relativeInsolation(latitude, axialTilt), 0.25);
}

/**
 * Area-weighted mean of the radiative shape over the whole sphere.
 *
 * Over the sphere rather than the world extent: the mean temperature is a
 * property of the planet, so a world covering one band of latitudes samples
 * that profile rather than redefining it.
 */
export function meanRadiativeShape(axialTilt: number, steps = 900): number {
	let weighted = 0;
	let weight = 0;
	for (let i = 0; i < steps; i++) {
		const latitude = -90 + ((i + 0.5) * 180) / steps;
		const area = Math.cos((latitude * Math.PI) / 180);
		weighted += radiativeShape(latitude, axialTilt) * area;
		weight += area;
	}
	return weight > 0 ? weighted / weight : 1;
}

export interface LatitudeTemperatureOptions {
	/** Global mean temperature in Celsius: solar output and greenhouse together. */
	meanTemperature: number;
	axialTilt: number;
	/**
	 * How much the atmosphere and oceans even out the gradient.
	 *
	 * 0 leaves each latitude at its own radiative equilibrium; 1 is a planet
	 * with such vigorous circulation that it is the same temperature all over.
	 * Fitting this profile to Earth's observed zonal-mean temperatures puts it
	 * near a third: the atmosphere and oceans move a great deal of heat, and a
	 * planet left at its own radiative equilibrium would have a far colder
	 * arctic than ours.
	 */
	heatTransport: number;
}

/**
 * Reflectance of a frozen latitude against an open one.
 *
 * Wide apart on purpose: ice and snow send back half the sunlight that reaches
 * them, open ocean almost none. The planetary average of 0.3 sits between the
 * two and hides the difference entirely.
 */
const ICE_ALBEDO = 0.5;
const OPEN_ALBEDO = 0.22;

/**
 * Reflectance at a temperature, rising steadily as it gets colder.
 *
 * Gradual rather than a line drawn at freezing, because in an annual zonal
 * mean there is no line: snow lies a fortnight longer for every degree, sea
 * ice reaches further for more of the year, and the cloud over it is brighter
 * too. Fitting the transition against observed temperatures spreads it across
 * most of the range a planet's surface occupies.
 *
 * The gradualness is also what makes the feedback usable. A sharp threshold
 * gives this model a runaway ice line - the profile drops thirty degrees in
 * ten degrees of latitude and sits there - which is a real property of
 * energy-balance models and a useless one for building worlds.
 */
export function surfaceAlbedo(celsius: number): number {
	return ICE_ALBEDO + (OPEN_ALBEDO - ICE_ALBEDO) * smoothstep(-45, 15, celsius);
}

/** Latitudes in the tabulated profile, a quarter of a degree apart. */
const PROFILE_STEPS = 721;
/** Passes of the ice-albedo feedback, and how much of each one to take. */
const FEEDBACK_PASSES = 60;
const RELAXATION = 0.4;

/**
 * Sea-level temperature profile.
 *
 * Three things in sequence. Each latitude absorbs what its annual sunlight and
 * its own reflectance allow; that absorbed energy sets a radiative equilibrium
 * through the fourth-root law; and heat transport then drags every latitude
 * some of the way back towards the planetary mean.
 *
 * The middle of those depends on the answer, because how reflective a place is
 * depends on whether it is frozen - this is the ice-albedo feedback, and it is
 * the reason the poles are so much colder than sunlight alone would make them.
 * A pole receives about half the annual sunlight the equator does, which on
 * its own is worth perhaps 25 degrees; the rest of the 45 it is actually down
 * by comes from being white. So the profile is solved rather than evaluated:
 * a few dozen under-relaxed passes, which is quick because it is a one
 * dimensional problem done once per world.
 *
 * Holding the planetary mean fixed through the loop is what keeps it stable.
 * A free-running version of this model is famously bistable - push it and it
 * falls into a snowball it cannot climb out of - but here the mean temperature
 * is the world's own parameter, so the feedback can only redistribute heat
 * between latitudes and never run away with the whole planet.
 *
 * Returns a function of latitude, interpolating the solved table, so the
 * expensive part happens once rather than per cell.
 */
export function latitudeTemperature(
	options: LatitudeTemperatureOptions
): (latitude: number) => number {
	const meanKelvin = options.meanTemperature + 273.15;
	const transport = Math.min(Math.max(options.heatTransport, 0), 1);

	const area = new Float64Array(PROFILE_STEPS);
	const sunlight = new Float64Array(PROFILE_STEPS);
	const shape = new Float64Array(PROFILE_STEPS);
	const temperature = new Float64Array(PROFILE_STEPS).fill(options.meanTemperature);
	let totalArea = 0;
	for (let i = 0; i < PROFILE_STEPS; i++) {
		const latitude = -90 + (i * 180) / (PROFILE_STEPS - 1);
		area[i] = Math.cos((latitude * Math.PI) / 180);
		sunlight[i] = relativeInsolation(latitude, options.axialTilt);
		totalArea += area[i]!;
	}

	for (let pass = 0; pass < FEEDBACK_PASSES; pass++) {
		// Absorbed sunlight, given where the ice currently reaches.
		let absorbedMean = 0;
		for (let i = 0; i < PROFILE_STEPS; i++) {
			shape[i] = sunlight[i]! * (1 - surfaceAlbedo(temperature[i]!));
			absorbedMean += shape[i]! * area[i]!;
		}
		absorbedMean /= totalArea;

		// Radiative equilibrium, normalised so the planetary mean is the one
		// the world was given rather than whatever the albedo pattern implies.
		let shapeMean = 0;
		for (let i = 0; i < PROFILE_STEPS; i++) {
			shape[i] = Math.pow(Math.max(shape[i]! / absorbedMean, 0), 0.25);
			shapeMean += shape[i]! * area[i]!;
		}
		shapeMean /= totalArea;

		for (let i = 0; i < PROFILE_STEPS; i++) {
			const radiativeKelvin = (meanKelvin * shape[i]!) / shapeMean;
			const mixed = meanKelvin + (radiativeKelvin - meanKelvin) * (1 - transport) - 273.15;
			temperature[i] = temperature[i]! + (mixed - temperature[i]!) * RELAXATION;
		}
	}

	return (latitude: number): number => {
		const position = ((Math.min(Math.max(latitude, -90), 90) + 90) / 180) * (PROFILE_STEPS - 1);
		const low = Math.floor(position);
		const high = Math.min(low + 1, PROFILE_STEPS - 1);
		return temperature[low]! + (temperature[high]! - temperature[low]!) * (position - low);
	};
}

/**
 * Daily-mean insolation at a latitude, in units of the solar constant.
 *
 * This is the seasonal counterpart of the annual mean above, and the standard
 * astronomical expression for it:
 *
 *     Q = (1/pi) (a/r)^2 [ H sin(phi) sin(dec) + cos(phi) cos(dec) sin(H) ]
 *
 * where `dec` is the solar declination, from `sin(dec) = sin(tilt) sin(L)`,
 * and `H` is the hour angle at sunset, from `cos(H) = -tan(phi) tan(dec)`.
 *
 * The clamp on that last cosine is where polar day and polar night come from:
 * when the sun never sets `H` saturates at pi, and when it never rises `H`
 * falls to zero and the whole expression goes with it. Nothing else in the
 * model has to know that the poles go dark for half the year.
 *
 * @param latitude degrees
 * @param solarLongitude radians from the vernal equinox
 * @param axialTilt degrees
 * @param distanceFactor `(a/r)^2`, 1 on a circular orbit
 */
export function dailyInsolation(
	latitude: number,
	solarLongitude: number,
	axialTilt: number,
	distanceFactor = 1
): number {
	// The poles themselves are a coordinate singularity in the hour angle, so
	// they are evaluated a sliver away from it.
	const phi = Math.min(Math.max(latitude, -89.95), 89.95) * (Math.PI / 180);
	const sinDeclination = Math.sin(axialTilt * (Math.PI / 180)) * Math.sin(solarLongitude);
	const declination = Math.asin(Math.min(Math.max(sinDeclination, -1), 1));
	const cosHourAngle = Math.min(Math.max(-Math.tan(phi) * Math.tan(declination), -1), 1);
	const hourAngle = Math.acos(cosHourAngle);
	const value =
		(distanceFactor / Math.PI) *
		(hourAngle * Math.sin(phi) * sinDeclination +
			Math.cos(phi) * Math.cos(declination) * Math.sin(hourAngle));
	return Math.max(0, value);
}
