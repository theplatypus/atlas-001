/** The snowline without a climate: this high at the poles, rising by this much more at the equator. */
const POLAR_SNOWLINE = 600;
const EQUATORIAL_SNOWLINE_RISE = 4600;

/**
 * The height, in metres, above which the warmest month stays below freezing,
 * from latitude alone: an Earth-like snowline, about 600 m at the poles and
 * 5200 m at the equator. Used where there is no climate to ask - by the
 * height stage, which runs before the climate, and by close-zoom detail on a
 * world without one.
 */
export function latitudeSnowline(latitude: number): number {
	return POLAR_SNOWLINE + EQUATORIAL_SNOWLINE_RISE * Math.cos((latitude * Math.PI) / 180) ** 1.5;
}
