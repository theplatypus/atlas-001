import type { WorldExtent } from '../../model/types.js';
import type { GridGeometry } from '../gridGeometry.js';

/**
 * The climate boundary.
 *
 * Same contract as the height and flow kernels: plain numbers, plain structs
 * and TypedArrays only.
 */
export interface ClimateParams extends Record<string, unknown> {
	/** Global mean temperature in Celsius: solar output and greenhouse together. */
	meanTemperature: number;
	/**
	 * Axial tilt in degrees, which sets the equator-to-pole contrast.
	 *
	 * Annual sunlight per latitude follows from the obliquity alone, so this is
	 * the physical control on the gradient rather than a pair of end points
	 * chosen by hand. Above 54.7 degrees the poles receive more sun than the
	 * equator and the gradient inverts.
	 */
	axialTilt: number;
	/**
	 * How much the atmosphere and oceans even the gradient out, from 0 to 1.
	 *
	 * 0 leaves every latitude at its own radiative equilibrium; 1 is a planet
	 * circulating so vigorously it is the same temperature everywhere.
	 */
	heatTransport: number;
	/** Cooling with altitude, in Celsius per kilometre, for air of average humidity. */
	lapseRate: number;
	/**
	 * How much of the relief a cell is too coarse to resolve the climate feels.
	 *
	 * 0 puts every place at its cell's average elevation exactly, which turns
	 * biome boundaries on a mountain into contour lines. 1 lets the temperature
	 * wander by the full spread of the surrounding relief.
	 */
	microclimate: number;
	/** Amplitude of the noise that breaks up the latitude bands, in Celsius. */
	temperatureNoise: number;
	/** Size of that noise, in world units. */
	temperatureNoiseScale: number;
	/**
	 * Rainfall from saturated air over flat land, in mm per year.
	 *
	 * Quoted for air at 15 C: warmer air carries more and rains more, by the
	 * saturation curve rather than by a separate parameter.
	 */
	baseRainfall: number;
	/**
	 * How vigorously the atmosphere overturns, setting the wet and dry belts.
	 *
	 * A strength of `s` makes the rising latitudes - the equator and the polar
	 * front - about `exp(2s)` times wetter than the sinking ones under the
	 * subtropical ridge. 0 removes the belts entirely and leaves rainfall a
	 * function of temperature and distance from the sea alone.
	 */
	circulationStrength: number;
	/** Extra rainfall per kilometre of climb, which is what makes rain shadows. */
	orographicRainfall: number;
	/**
	 * Moisture lost per degree of arc travelled over land.
	 *
	 * Per degree rather than per cell: a per-cell rate would make the climate
	 * change whenever the resolution did, which is the same mistake as sizing a
	 * river threshold by the grid.
	 */
	dryingPerDegree: number;
	/** Extra moisture lost per kilometre of climb - the far side of a range. */
	orographicDrying: number;
	/** How quickly air takes moisture back up over water, per degree of arc. */
	evaporationPerDegree: number;
	/**
	 * How far moisture is mixed across latitudes, in degrees of arc.
	 *
	 * The wind pass walks each row of the grid on its own, which no air mass
	 * does. 0 leaves every latitude carrying a rainfall history its neighbours
	 * never share, and the result combs the map into east-west streaks.
	 */
	moistureMixing: number;

	// --- seasons ---
	/** Orbital eccentricity: 0 is a circle, Earth is 0.0167. */
	eccentricity: number;
	/**
	 * Solar longitude of perihelion, degrees from the northern vernal equinox.
	 *
	 * Decides which hemisphere is closest to the star in its summer, and so
	 * which one gets the harsher seasons. Does nothing on a circular orbit.
	 */
	perihelion: number;
	/**
	 * Damping of a seasonal temperature anomaly, W/m^2/K.
	 *
	 * Larger than the radiative value quoted for climate sensitivity, because a
	 * warm summer hemisphere also loses heat sideways to the winter one. That
	 * transport is folded in here.
	 */
	seasonalDamping: number;
	/** Depth of the ocean layer that takes part in the seasonal cycle, metres. */
	oceanHeatDepth: number;
	/** Heat capacity of land and the air above it, as metres of water. */
	landHeatDepth: number;
	/** Degrees of arc inland over which the ocean's moderating influence fades. */
	maritimeReach: number;
}

export interface ClimateInput {
	seed: string;
	extent: WorldExtent;
	height: Float32Array;
	landMask: Float32Array;
	width: number;
	gridHeight: number;
	geometry: GridGeometry;
	params: ClimateParams;
	/** Region generating sites, as x,y pairs, for the per-region aggregates. */
	sites: Float64Array;
}

export interface ClimateOutput {
	/** Annual mean temperature. */
	temperature: Float32Array;
	/** Warmest-month mean temperature. */
	summerTemperature: Float32Array;
	/** Coldest-month mean temperature. */
	winterTemperature: Float32Array;
	/** Share of the year above the growing threshold, 0 to 1. */
	growingSeason: Float32Array;
	/** How far this place is from the moderating effect of the ocean, 0 to 1. */
	continentality: Float32Array;
	/** Annual precipitation in mm. */
	moisture: Float32Array;
	width: number;
	height: number;
	temperatureRange: [number, number];
	/** Sea-level temperature the chosen tilt and transport imply. */
	equatorTemperature: number;
	poleTemperature: number;
	moistureRange: [number, number];
	/** Widest seasonal swing anywhere on the map, in Celsius. */
	maxSeasonalRange: number;
	/** Per-site means, indexed as the input sites. */
	regionTemperature: Float32Array;
	regionSummerTemperature: Float32Array;
	regionWinterTemperature: Float32Array;
	regionMoisture: Float32Array;
	computeMs: number;
}

export interface ClimateGenerator {
	generate(input: ClimateInput): Promise<ClimateOutput>;
	readonly label: string;
	dispose?(): void;
}
