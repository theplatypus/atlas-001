import type { WorldExtent } from '../../model/types.js';
import type { GridGeometry } from '../gridGeometry.js';

/**
 * The climate boundary.
 *
 * Same contract as the height and flow kernels: plain numbers, plain structs
 * and TypedArrays only.
 */
export interface ClimateParams extends Record<string, unknown> {
	/** Mean temperature at the equator at sea level, in Celsius. */
	equatorTemperature: number;
	/** Mean temperature at the poles at sea level, in Celsius. */
	poleTemperature: number;
	/** Cooling with altitude, in Celsius per kilometre. */
	lapseRate: number;
	/** Amplitude of the noise that breaks up the latitude bands, in Celsius. */
	temperatureNoise: number;
	/** Size of that noise, in world units. */
	temperatureNoiseScale: number;
	/** Rainfall under saturated air over flat land, in mm per year. */
	baseRainfall: number;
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
	temperature: Float32Array;
	/** Annual precipitation in mm. */
	moisture: Float32Array;
	width: number;
	height: number;
	temperatureRange: [number, number];
	moistureRange: [number, number];
	/** Per-site means, indexed as the input sites. */
	regionTemperature: Float32Array;
	regionMoisture: Float32Array;
	computeMs: number;
}

export interface ClimateGenerator {
	generate(input: ClimateInput): Promise<ClimateOutput>;
	readonly label: string;
	dispose?(): void;
}
