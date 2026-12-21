import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_BIOMES,
	ARTIFACT_HEIGHT,
	ARTIFACT_MOISTURE,
	ARTIFACT_REGIONS,
	ARTIFACT_TEMPERATURE,
	FIELD_BIOME,
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	FIELD_TEMPERATURE_SUMMER,
	FIELD_TEMPERATURE_WINTER,
	GRAPH_REGIONS
} from '../../model/types.js';
import { BIOMES, classifyBiome, classifyBiomeIndex } from '../../biome/biomes.js';
import type { BiomeId } from '../../biome/biomes.js';
import { gridGeometry } from '../gridGeometry.js';
import { rasterizeRegions, regionOrder } from '../regionRaster.js';
import { landFromElevation } from '../land.js';

const STEP_ID = 'biomes';

export interface BiomeParams extends Record<string, unknown> {
	/** Shifts every threshold towards the wet end, for a lusher or drier world. */
	moistureBias: number;
	/** Shifts every threshold towards the warm end. */
	temperatureBias: number;
	/**
	 * Where biome borders run. 'cells' classifies each cell from its own
	 * climate; 'regions' gives all the land of a region the biome most of it
	 * is, so biomes change only at region borders.
	 */
	shapes: 'cells' | 'regions';
}

/**
 * Phase 8b - biomes.
 *
 * A deterministic lookup, applied per cell. A land region takes the biome
 * most of its land is, counted over the cells inside its polygon; a sea
 * region is classified from its mean climate.
 *
 * With `shapes: 'regions'` that choice is also written back to the field:
 * every land cell takes its region's biome, so the biome map, the place
 * details and anything later built on biomes agree that biomes change at
 * region borders and nowhere else. Sea ice is left as the climate puts it -
 * it follows the cold, not the land.
 */
export const biomesStep: GenerationStep<BiomeParams> = {
	id: STEP_ID,
	label: 'Biomes',
	description: 'Classifies every cell and region from its temperature and rainfall.',
	inputs: [ARTIFACT_TEMPERATURE, ARTIFACT_MOISTURE, ARTIFACT_REGIONS, ARTIFACT_HEIGHT],
	outputs: [ARTIFACT_BIOMES],
	contents: {
		[ARTIFACT_BIOMES]: { fields: [FIELD_BIOME] }
	},

	defaultParams: { moistureBias: 0, temperatureBias: 0, shapes: 'cells' },

	paramSpecs: [
		{
			key: 'moistureBias',
			label: 'Biome rainfall shift',
			summary: 'Added to rainfall for choosing biomes only; the climate is unchanged.',
			unit: 'mm',
			kind: 'number',
			min: -1000,
			max: 1000,
			step: 50,
			help: 'Added to rainfall before classifying. Positive gives a lusher world.'
		},
		{
			key: 'temperatureBias',
			label: 'Biome temperature shift',
			summary: 'Added to temperature for choosing biomes only; the climate is unchanged.',
			unit: '°C',
			kind: 'number',
			min: -15,
			max: 15,
			step: 0.5
		},
		{
			key: 'shapes',
			label: 'Biome borders',
			summary: 'Biomes cell by cell, or one per region so they meet at region borders.',
			kind: 'choice',
			options: [
				{ value: 'cells', label: 'Cell by cell' },
				{ value: 'regions', label: 'Follow regions' }
			],
			help: 'Cell by cell follows the climate wherever it goes. Follow regions gives each region the biome most of its land is, so biomes meet only at region borders.'
		}
	],

	run(world, params): WorldPatch {
		const temperature = world.fields.get(FIELD_TEMPERATURE);
		const summer = world.fields.get(FIELD_TEMPERATURE_SUMMER);
		const winter = world.fields.get(FIELD_TEMPERATURE_WINTER);
		const moisture = world.fields.get(FIELD_MOISTURE);
		const regions = world.graphs.get(GRAPH_REGIONS);
		const elevation = world.fields.get(FIELD_HEIGHT);
		if (!temperature || !summer || !winter || !moisture || !elevation || !regions) {
			return {
				fieldChanges: [{ kind: 'removeField', fieldId: FIELD_BIOME }],
				counts: { cells: 0 }
			};
		}

		const width = temperature.width;
		const height = temperature.height;
		const mask = landFromElevation(world, width, height);
		const data = new Float32Array(width * height);
		for (let i = 0; i < data.length; i++) {
			// The bias shifts the whole seasonal cycle, not just the mean, so a
			// warmer world moves the tree line rather than only the isotherms.
			data[i] = classifyBiomeIndex({
				mean: temperature.data[i]! + params.temperatureBias,
				warmest: summer.data[i]! + params.temperatureBias,
				coldest: winter.data[i]! + params.temperatureBias,
				precipitation: moisture.data[i]! + params.moistureBias,
				land: mask[i]! >= 0.5
			});
		}

		// The land biome covering most of each region, counted over the land
		// cells inside its polygon, weighted by the ground each covers. From
		// the polygons, so it is the biome of the region as drawn.
		const extent = temperature.extent;
		const owner = rasterizeRegions(
			world,
			regions,
			extent,
			width,
			height,
			gridGeometry(extent, width, height).wrapX
		);
		const indexOf = new Map(regionOrder(regions).map((id, index) => [id, index]));
		const landShares = new Map<number, Float64Array>();
		for (let row = 0; row < height; row++) {
			const latitude = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
			const area = Math.cos((latitude * Math.PI) / 180);
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				const region = owner[i]!;
				if (region < 0 || mask[i]! < 0.5) continue;
				let shares = landShares.get(region);
				if (!shares) {
					shares = new Float64Array(BIOMES.length);
					landShares.set(region, shares);
				}
				shares[data[i]!] = shares[data[i]!]! + area;
			}
		}
		const dominant = new Map<number, number>();
		for (const [region, shares] of landShares) {
			let best = 0;
			for (let k = 1; k < shares.length; k++) if (shares[k]! > shares[best]!) best = k;
			if (shares[best]! > 0) dominant.set(region, best);
		}
		if (params.shapes === 'regions') {
			for (let i = 0; i < data.length; i++) {
				if (mask[i]! < 0.5) continue;
				const biome = dominant.get(owner[i]!);
				if (biome !== undefined) data[i] = biome;
			}
		}
		const tally = new Set<number>(data);
		const landBiomeOf = (regionId: string): BiomeId | undefined => {
			const biome = dominant.get(indexOf.get(regionId) ?? -1);
			return biome === undefined ? undefined : BIOMES[biome]!.id;
		};

		const graphChanges: GraphPatch[] = [];
		const regionTally = new Map<BiomeId, number>();
		regions.forEachNode((regionId, attributes) => {
			const landBiome = landBiomeOf(regionId);
			// A land region is the biome most of its land is: the one the map
			// paints it with. The mean climate decides only where there is no
			// land to count - at sea, or a sliver of a region the coast missed.
			const fromMeans = classifyBiome({
				mean: (attributes.temperatureMean as number) + params.temperatureBias,
				warmest: (attributes.temperatureSummer as number) + params.temperatureBias,
				coldest: (attributes.temperatureWinter as number) + params.temperatureBias,
				precipitation: (attributes.moistureMean as number) + params.moistureBias,
				land: attributes.land === true
			});
			const biome = attributes.land === true && landBiome ? landBiome : fromMeans;
			regionTally.set(biome, (regionTally.get(biome) ?? 0) + 1);
			graphChanges.push({
				kind: 'setNodeAttributes',
				graphId: GRAPH_REGIONS,
				nodeId: regionId,
				// landBiome is set even on a sea region when the coast puts some
				// land inside it, so a region-following map has no holes there.
				attributes: { biome, landBiome: landBiome ?? null }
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
