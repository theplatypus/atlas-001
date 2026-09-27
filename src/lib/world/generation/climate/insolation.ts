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
	 * Earth sits near 0.2.
	 */
	heatTransport: number;
}

/**
 * Sea-level temperature profile.
 *
 * Returns a function of latitude so the expensive part - the area-weighted
 * normalisation - is done once rather than per cell.
 */
export function latitudeTemperature(
	options: LatitudeTemperatureOptions
): (latitude: number) => number {
	const meanKelvin = options.meanTemperature + 273.15;
	const mean = meanRadiativeShape(options.axialTilt);
	const transport = Math.min(Math.max(options.heatTransport, 0), 1);
	return (latitude: number): number => {
		const radiativeKelvin = (meanKelvin * radiativeShape(latitude, options.axialTilt)) / mean;
		const mixed = meanKelvin + (radiativeKelvin - meanKelvin) * (1 - transport);
		return mixed - 273.15;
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
