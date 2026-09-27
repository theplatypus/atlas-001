import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_BIOMES,
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	ARTIFACT_MOISTURE,
	ARTIFACT_REGIONS,
	ARTIFACT_TEMPERATURE,
	FIELD_BIOME,
	FIELD_LAND_MASK,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	FIELD_TEMPERATURE_SUMMER,
	FIELD_TEMPERATURE_WINTER,
	GRAPH_REGIONS
} from '../../model/types.js';
import { BIOMES, classifyBiome, classifyBiomeIndex } from '../../biome/biomes.js';
import type { BiomeId } from '../../biome/biomes.js';
import { resampleNearest } from '../resample.js';

const STEP_ID = 'biomes';

export interface BiomeParams extends Record<string, unknown> {
	/** Shifts every threshold towards the wet end, for a lusher or drier world. */
	moistureBias: number;
	/** Shifts every threshold towards the warm end. */
	temperatureBias: number;
}

/**
 * Phase 8b - biomes.
 *
 * A deterministic lookup, applied twice over the same rule: once per cell for
 * the map, and once per region from that region's mean climate. Doing the
 * region pass from the means rather than by counting cells keeps this stage
 * cheap - no second walk over the grid - and makes a region's biome agree with
 * the climate numbers shown next to it in the inspector.
 */
export const biomesStep: GenerationStep<BiomeParams> = {
	id: STEP_ID,
	label: 'Biomes',
	description: 'Classifies every cell and region from its temperature and rainfall.',
	inputs: [
		ARTIFACT_TEMPERATURE,
		ARTIFACT_MOISTURE,
		ARTIFACT_LAND_MASK,
		ARTIFACT_REGIONS,
		ARTIFACT_HEIGHT
	],
	outputs: [ARTIFACT_BIOMES],

	defaultParams: { moistureBias: 0, temperatureBias: 0 },

	paramSpecs: [
		{
			key: 'moistureBias',
			label: 'Moisture bias (mm)',
			kind: 'number',
			min: -1000,
			max: 1000,
			step: 50,
			help: 'Added to rainfall before classifying. Positive gives a lusher world.'
		},
		{
			key: 'temperatureBias',
			label: 'Temperature bias (°C)',
			kind: 'number',
			min: -15,
			max: 15,
			step: 0.5
		}
	],

	run(world, params): WorldPatch {
		const temperature = world.fields.get(FIELD_TEMPERATURE);
		const summer = world.fields.get(FIELD_TEMPERATURE_SUMMER);
		const winter = world.fields.get(FIELD_TEMPERATURE_WINTER);
		const moisture = world.fields.get(FIELD_MOISTURE);
		const landMask = world.fields.get(FIELD_LAND_MASK);
		const regions = world.graphs.get(GRAPH_REGIONS);
		if (!temperature || !summer || !winter || !moisture || !landMask || !regions) {
			return {
				fieldChanges: [{ kind: 'removeField', fieldId: FIELD_BIOME }],
				counts: { cells: 0 }
			};
		}

		const width = temperature.width;
		const height = temperature.height;
		const mask = resampleNearest(landMask.data, landMask.width, landMask.height, width, height);
		const data = new Float32Array(width * height);
		const tally = new Map<BiomeId, number>();

		for (let i = 0; i < data.length; i++) {
			// The bias shifts the whole seasonal cycle, not just the mean, so a
			// warmer world moves the tree line rather than only the isotherms.
			const index = classifyBiomeIndex({
				mean: temperature.data[i]! + params.temperatureBias,
				warmest: summer.data[i]! + params.temperatureBias,
				coldest: winter.data[i]! + params.temperatureBias,
				precipitation: moisture.data[i]! + params.moistureBias,
				land: mask[i]! >= 0.5
			});
			data[i] = index;
			const id = BIOMES[index]!.id;
			tally.set(id, (tally.get(id) ?? 0) + 1);
		}

		const graphChanges: GraphPatch[] = [];
		const regionTally = new Map<BiomeId, number>();
		regions.forEachNode((regionId, attributes) => {
			const biome = classifyBiome({
				mean: (attributes.temperatureMean as number) + params.temperatureBias,
				warmest: (attributes.temperatureSummer as number) + params.temperatureBias,
				coldest: (attributes.temperatureWinter as number) + params.temperatureBias,
				precipitation: (attributes.moistureMean as number) + params.moistureBias,
				land: attributes.land === true
			});
			regionTally.set(biome, (regionTally.get(biome) ?? 0) + 1);
			graphChanges.push({
				kind: 'setNodeAttributes',
				graphId: GRAPH_REGIONS,
				nodeId: regionId,
				attributes: { biome }
			});
		});

		const counts: Record<string, number> = {};
		for (const [id, count] of [...regionTally].sort((a, b) => b[1] - a[1]).slice(0, 4)) {
			counts[id] = count;
		}
		counts.distinct = regionTally.size;

		return {
			fieldChanges: [
				{
					kind: 'setField',
					fieldId: FIELD_BIOME,
					width,
					height,
					extent: world.metadata.extent,
					data
				}
			],
			graphChanges,
			counts,
			notes: [`${tally.size} biomes on the map, ${regionTally.size} across the regions`]
		};
	}
};
