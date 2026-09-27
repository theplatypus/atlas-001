import { smoothstep } from '../noise.js';

/**
 * The two things that decide how much rain a latitude gets, beyond how far it
 * is from the sea.
 *
 * Both were missing, and between them they are why this model used to give
 * every world a third of the rainfall Earth has, falling off smoothly from the
 * equator to the poles - a shape Earth does not have at all.
 */

/**
 * How much water air can hold at a given temperature, against a reference.
 *
 * Saturation vapour pressure by the Magnus formula. This matters because it is
 * strongly nonlinear: air at 27 C holds nearly twice what air at 15 C does and
 * five times what air at 0 C does, which is most of the reason the tropics are
 * wet and the poles are deserts. The linear law this replaces was not merely
 * imprecise - it reached zero at -10 C and so cut off every cold ocean as a
 * source of rain, leaving polar coasts at 90 mm a year.
 *
 * Returned relative to `REFERENCE_TEMPERATURE`, so the base rainfall parameter
 * is quoted for one stated temperature instead of meaning nothing in
 * particular. Values above 1 are expected and wanted: tropical air really does
 * carry more than the reference.
 */
const REFERENCE_TEMPERATURE = 15;

function saturationVapourPressure(celsius: number): number {
	return 6.112 * Math.exp((17.67 * celsius) / (celsius + 243.5));
}

const REFERENCE_PRESSURE = saturationVapourPressure(REFERENCE_TEMPERATURE);

export function saturationRatio(celsius: number): number {
	// Below about -60 C the formula has nothing useful left to say, and the
	// floor keeps a trace of moisture in the coldest air rather than zero.
	return Math.max(saturationVapourPressure(Math.max(celsius, -60)) / REFERENCE_PRESSURE, 0.02);
}

/**
 * Whether the air over a latitude is rising or sinking, from -1 to 1.
 *
 * The atmosphere overturns in three cells per hemisphere. Air rises where they
 * meet at the equator and again at the polar front, and sinks between them
 * under the subtropical ridge and over the pole. Rising air cools and rains;
 * sinking air warms and does not. Every great desert on Earth at 20-30 degrees
 * is under a sinking branch, and the wet temperate belt at 50 degrees is under
 * a rising one.
 *
 * The cells are already in this model: `prevailingWind` reverses at 30 and 60
 * degrees, which is exactly where the branches alternate, because the surface
 * wind turns at a cell boundary. So the same structure gives both, and one
 * cosine with a 60 degree period passes through all four:
 *
 *     0 deg   +1   the intertropical convergence
 *    30 deg   -1   the subtropical ridge, where the deserts are
 *    60 deg   +1   the polar front and its storm track
 *    90 deg   -1   the polar high
 */
export function convergence(latitude: number): number {
	return Math.cos((Math.PI * Math.abs(latitude)) / 30);
}

/**
 * Rainfall multiplier for a latitude, given how vigorously the cells overturn.
 *
 * Exponential so that it cannot produce negative rain however hard the
 * circulation is driven, and so that strength reads as a ratio: a strength of
 * `s` makes the wet belts `exp(2s)` times rainier than the dry ones.
 */
export function circulationFactor(latitude: number, strength: number): number {
	return Math.exp(Math.max(strength, 0) * convergence(latitude));
}

/**
 * Moisture a sea at this temperature loads into the air above it.
 *
 * Not simply the saturation ratio, and the difference matters. How much water
 * air *can* hold rises about 7 per cent per degree, by the curve above. How
 * much actually evaporates and comes back down rises only about 2 to 3 per
 * cent per degree, because rain is limited by something other than supply:
 * condensing it releases latent heat, and the atmosphere can only radiate so
 * much of that away. So the supply follows the saturation ratio raised to the
 * ratio of those two rates.
 *
 * Applied to the source and to nothing else, deliberately. The energy budget
 * constrains how the *mean* responds to temperature, so it belongs on the
 * equator-to-pole contrast, which it flattens from ninefold to about twofold -
 * roughly what is observed. It says nothing about why one place is a desert
 * and its neighbour a rainforest: that is moisture arriving or not arriving,
 * and damping it here as well would compress every world into a uniform
 * drizzle with no deserts left in it.
 */
const ENERGETIC_EXPONENT = 2.5 / 7;

export function moistureSupply(celsius: number): number {
	return Math.pow(saturationRatio(celsius), ENERGETIC_EXPONENT);
}

/**
 * Environmental lapse rate at a place, from how wet the air over it is.
 *
 * Air cools as it rises because it expands, at about 9.8 C/km while it stays
 * dry. Once it is saturated, condensing water gives back latent heat as fast
 * as expansion takes it away, and the rate falls to nearer 4.5. Real air sits
 * between the two, so the environmental rate over a rainforest is close to 5
 * and over a desert closer to 8.5.
 *
 * Treating it as one number everywhere has a consequence that shows up on the
 * map rather than in a number: with a single rate, temperature becomes an
 * exact linear function of height, so every biome boundary on a mountain is a
 * contour line and the slopes come out in clean rings. Letting the rate follow
 * the rainfall breaks that, and breaks it in the right direction - a wet
 * windward slope keeps its warmth further up and carries its forest higher
 * than the dry side of the same ridge.
 *
 * @param nominal the world's lapse rate parameter, quoted for average air
 * @param precipitation annual rainfall at this place, mm
 */
const TYPICAL_LAPSE = 6.5;
const DRY_LAPSE = 8.5;
const MOIST_LAPSE = 5;

export function localLapseRate(nominal: number, precipitation: number): number {
	const wetness = smoothstep(150, 1800, precipitation);
	const rate = DRY_LAPSE + (MOIST_LAPSE - DRY_LAPSE) * wetness;
	return (nominal * rate) / TYPICAL_LAPSE;
}
