import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	ARTIFACT_MOISTURE,
	ARTIFACT_REGIONS,
	ARTIFACT_TEMPERATURE,
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	GRAPH_REGIONS
} from '../../model/types.js';
import type { RegionAttributes } from './regions.js';
import { getClimateGenerator } from '../climate/generator.js';
import type { ClimateParams } from '../climate/types.js';
import { gridGeometry } from '../gridGeometry.js';
import { resampleNearest } from '../resample.js';

const STEP_ID = 'climate';

export type { ClimateParams };

/**
 * Phase 8a - temperature and moisture.
 *
 * Both fields come out of one stage because moisture depends on temperature:
 * warm air over water picks up more of it. Splitting them would mean computing
 * temperature twice or passing it between stages for no benefit.
 */
export const climateStep: GenerationStep<ClimateParams> = {
	id: STEP_ID,
	label: 'Climate',
	description: 'Temperature from latitude and altitude; moisture carried inland by the wind.',
	inputs: [ARTIFACT_LAND_MASK, ARTIFACT_HEIGHT, ARTIFACT_REGIONS],
	outputs: [ARTIFACT_TEMPERATURE, ARTIFACT_MOISTURE],

	defaultParams: {
		meanTemperature: 14,
		axialTilt: 23.4,
		heatTransport: 0.2,
		lapseRate: 6.5,
		temperatureNoise: 2.5,
		temperatureNoiseScale: 30,
		baseRainfall: 1150,
		orographicRainfall: 900,
		dryingPerDegree: 0.02,
		orographicDrying: 0.3,
		evaporationPerDegree: 0.15
	},

	paramSpecs: [
		{
			key: 'equatorTemperature',
			label: 'Equator (°C)',
			kind: 'number',
			min: -10,
			max: 50,
			step: 1
		},
		{ key: 'poleTemperature', label: 'Pole (°C)', kind: 'number', min: -60, max: 20, step: 1 },
		{
			key: 'lapseRate',
			label: 'Lapse rate (°C/km)',
			kind: 'number',
			min: 0,
			max: 15,
			step: 0.5,
			help: 'How fast it cools with altitude. This is what puts ice on mountains.'
		},
		{
			key: 'temperatureNoise',
			label: 'Temp noise (°C)',
			kind: 'number',
			min: 0,
			max: 10,
			step: 0.5
		},
		{
			key: 'temperatureNoiseScale',
			label: 'Temp noise scale',
			kind: 'number',
			min: 2,
			max: 200,
			step: 1
		},
		{
			key: 'maxPrecipitation',
			label: 'Max rainfall (mm)',
			kind: 'number',
			min: 500,
			max: 8000,
			step: 100
		},
		{
			key: 'rainfallRate',
			label: 'Rainfall rate',
			kind: 'number',
			min: 0.01,
			max: 0.5,
			step: 0.01,
			help: 'Share of its moisture an air mass drops per cell of flat land. Higher means drier interiors.'
		},
		{
			key: 'orographicRate',
			label: 'Orographic rate',
			kind: 'number',
			min: 0,
			max: 4,
			step: 0.1,
			help: 'Extra rainfall per kilometre of climb. This is what creates rain shadows.'
		},
		{
			key: 'evaporationRate',
			label: 'Evaporation rate',
			kind: 'number',
			min: 0.01,
			max: 1,
			step: 0.01
		}
	],

	async run(world, params, context): Promise<WorldPatch> {
		const height = world.fields.get(FIELD_HEIGHT);
		const landMask = world.fields.get(FIELD_LAND_MASK);
		const regions = world.graphs.get(GRAPH_REGIONS);
		if (!height || !landMask || !regions) {
			return {
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_TEMPERATURE },
					{ kind: 'removeField', fieldId: FIELD_MOISTURE }
				],
				counts: { cells: 0 }
			};
		}

		const extent = world.metadata.extent;
		const mask = resampleNearest(
			landMask.data,
			landMask.width,
			landMask.height,
			height.width,
			height.height
		);

		const regionIds = regions.nodes().slice().sort();
		const sites = new Float64Array(regionIds.length * 2);
		regionIds.forEach((regionId, index) => {
			const attributes = regions.getNodeAttributes(regionId) as unknown as RegionAttributes;
			const [x, y] = attributes.site ?? attributes.centroid;
			sites[index * 2] = x;
			sites[index * 2 + 1] = y;
		});

		const generator = getClimateGenerator();
		const output = await generator.generate({
			seed: context.seedNamespace,
			extent,
			height: height.data,
			landMask: mask,
			width: height.width,
			gridHeight: height.height,
			geometry: gridGeometry(extent, height.width, height.height),
			params,
			sites
		});

		const graphChanges: GraphPatch[] = regionIds.map((regionId, index) => ({
			kind: 'setNodeAttributes' as const,
			graphId: GRAPH_REGIONS,
			nodeId: regionId,
			attributes: {
				temperatureMean: output.regionTemperature[index]!,
				moistureMean: output.regionMoisture[index]!
			}
		}));

		return {
			fieldChanges: [
				{
					kind: 'setField',
					fieldId: FIELD_TEMPERATURE,
					width: output.width,
					height: output.height,
					extent,
					data: output.temperature
				},
				{
					kind: 'setField',
					fieldId: FIELD_MOISTURE,
					width: output.width,
					height: output.height,
					extent,
					data: output.moisture
				}
			],
			graphChanges,
			counts: {
				cells: output.width * output.height,
				minTemperature: Math.round(output.temperatureRange[0]),
				maxTemperature: Math.round(output.temperatureRange[1]),
				maxRainfall: Math.round(output.moistureRange[1])
			},
			notes: [
				// A physical parameterisation is only usable if you can see what it
				// produced, so the derived end points are reported back.
				`sea level ${Math.round(output.equatorTemperature)}°C at the equator, ` +
					`${Math.round(output.poleTemperature)}°C at the poles`,
				`computed on the ${generator.label} in ${output.computeMs} ms`
			]
		};
	}
};
