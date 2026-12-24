import type { GenerationStep } from '../../pipeline/step.js';
import { waterStep } from './water.js';
import type { WaterParams } from '../water/computeWater.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_FLOW_DIRECTION,
	ARTIFACT_HEIGHT,
	ARTIFACT_MOISTURE,
	ARTIFACT_REGIONS,
	ARTIFACT_TEMPERATURE,
	FIELD_EVAPORATION,
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_DIRECTION,
	FIELD_GROWING_SEASON,
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	FIELD_TEMPERATURE_SUMMER,
	FIELD_TEMPERATURE_WINTER,
	GRAPH_REGIONS
} from '../../model/types.js';
import { regionsOnSphere } from './regions.js';
import type { RegionAttributes } from './regions.js';
import { getClimateGenerator } from '../climate/generator.js';
import type { ClimateParams } from '../climate/types.js';
import { gridGeometry } from '../gridGeometry.js';
import { landFromElevation } from '../land.js';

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
	inputs: [ARTIFACT_HEIGHT, ARTIFACT_REGIONS, ARTIFACT_FLOW_DIRECTION],
	outputs: [ARTIFACT_TEMPERATURE, ARTIFACT_MOISTURE],
	contents: {
		[ARTIFACT_TEMPERATURE]: {
			fields: [
				FIELD_TEMPERATURE,
				FIELD_TEMPERATURE_SUMMER,
				FIELD_TEMPERATURE_WINTER,
				FIELD_GROWING_SEASON
			]
		},
		[ARTIFACT_MOISTURE]: { fields: [FIELD_MOISTURE, FIELD_EVAPORATION] }
	},
	// The lakes that water the air are the ones the water stage will keep.
	paramInputs: [waterStep.id],

	defaultParams: {
		meanTemperature: 16,
		axialTilt: 23.4,
		heatTransport: 0.4,
		lapseRate: 6.5,
		microclimate: 0.5,
		temperatureNoise: 2.5,
		temperatureNoiseScale: 30,
		baseRainfall: 2200,
		circulationStrength: 0.55,
		orographicRainfall: 1700,
		dryingPerDegree: 0.02,
		orographicDrying: 0.3,
		evaporationPerDegree: 0.15,
		moistureMixing: 1.5,
		conserveMoisture: true,
		recycling: 0.5,
		evaporationModel: 'seasonal',
		eccentricity: 0.0167,
		perihelion: 283,
		seasonalDamping: 9,
		oceanHeatDepth: 60,
		landHeatDepth: 4,
		maritimeReach: 2.5
	},

	paramSpecs: [
		{
			key: 'meanTemperature',
			label: 'Mean temperature',
			summary: 'Whole-planet average temperature: the level, not the contrast.',
			unit: '°C',
			kind: 'number',
			min: -30,
			max: 50,
			step: 0.5
		},
		{
			key: 'axialTilt',
			label: 'Axial tilt',
			summary: 'Obliquity, which sets the equator-to-pole gradient. Earth is 23.4.',
			unit: '°',
			kind: 'number',
			min: 0,
			max: 90,
			step: 0.1
		},
		{
			key: 'heatTransport',
			label: 'Heat transport',
			summary: 'How far air and oceans even out the gradient between latitudes.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'lapseRate',
			label: 'Lapse rate',
			summary: 'How fast it cools with altitude, which puts ice on mountains.',
			unit: '°C/km',
			kind: 'number',
			min: 0,
			max: 15,
			step: 0.5
		},
		{
			key: 'microclimate',
			label: 'Microclimate',
			summary: 'Roughens biome boundaries on slopes, beyond what a cell can show.',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.1
		},
		{
			key: 'temperatureNoise',
			label: 'Temperature noise',
			summary: 'Breaks the latitude bands up so isotherms are not straight lines.',
			unit: '°C',
			kind: 'number',
			min: 0,
			max: 10,
			step: 0.5
		},
		{
			key: 'temperatureNoiseScale',
			label: 'Temperature noise scale',
			summary: 'Size of those breaks, in degrees.',
			unit: '°',
			scale: 'log',
			kind: 'number',
			min: 2,
			max: 200,
			step: 1
		},
		{
			key: 'baseRainfall',
			label: 'Base rainfall',
			summary: 'What saturated air drops over flat land in a year.',
			unit: 'mm/yr',
			kind: 'number',
			min: 100,
			max: 4000,
			step: 50
		},
		{
			key: 'circulationStrength',
			label: 'Overturning strength',
			summary: "How hard the atmosphere's cells overturn, making rain and desert belts.",
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05
		},
		{
			key: 'orographicRainfall',
			label: 'Orographic rainfall',
			summary: 'Extra rain per kilometre climbed. Not used while moisture is conserved.',
			unit: 'mm/km',
			kind: 'number',
			min: 0,
			max: 4000,
			step: 50
		},
		{
			key: 'dryingPerDegree',
			label: 'Drying per degree',
			summary: 'Share of moisture air loses per degree over land; higher dries interiors.',
			kind: 'number',
			min: 0,
			max: 0.3,
			step: 0.005
		},
		{
			key: 'orographicDrying',
			label: 'Orographic drying',
			summary: 'Extra moisture lost per kilometre of climb: the rain shadow.',
			unit: '/km',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05
		},
		{
			key: 'evaporationPerDegree',
			label: 'Evaporation per degree',
			summary: 'How quickly air picks moisture back up crossing water.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.01
		},
		{
			key: 'moistureMixing',
			label: 'Moisture mixing',
			summary: 'How far eddies mix air across latitudes, against east-west streaks.',
			unit: '°',
			kind: 'number',
			min: 0,
			max: 10,
			step: 0.25
		},
		{
			key: 'conserveMoisture',
			label: 'Conserve moisture',
			summary:
				'Rain is exactly the water the air loses, so lakes and forests water the lands downwind.',
			kind: 'boolean'
		},
		{
			key: 'recycling',
			label: 'Recycling',
			summary: 'Share of the water land evaporates that goes back to the air, wetting interiors.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'evaporationModel',
			label: 'Evaporation model',
			summary: 'Reckons evaporation month by month, or from the yearly mean temperature alone.',
			kind: 'choice',
			options: [
				{ value: 'seasonal', label: 'Seasonal' },
				{ value: 'mean', label: 'Mean temperature' }
			]
		},
		{
			key: 'eccentricity',
			label: 'Eccentricity',
			summary: 'How stretched the orbit is: harsher seasons in one hemisphere. Earth is 0.0167.',
			kind: 'number',
			min: 0,
			max: 0.5,
			step: 0.005
		},
		{
			key: 'perihelion',
			label: 'Perihelion',
			summary: 'When in the year the planet passes closest to its star.',
			unit: '°',
			kind: 'number',
			min: 0,
			max: 360,
			step: 5
		},
		{
			key: 'seasonalDamping',
			label: 'Seasonal damping',
			summary: 'How hard the planet resists seasonal swings; lower gives wilder seasons.',
			unit: 'W/m²/K',
			kind: 'number',
			min: 2,
			max: 40,
			step: 0.5
		},
		{
			key: 'oceanHeatDepth',
			label: 'Ocean mixed layer',
			summary: 'Depth of water in the seasonal cycle; deeper water swings less.',
			unit: 'm',
			scale: 'log',
			kind: 'number',
			min: 1,
			max: 200,
			step: 5
		},
		{
			key: 'landHeatDepth',
			label: 'Land heat depth',
			summary: 'Heat capacity of land as a depth of water; small gives brutal winters.',
			unit: 'm',
			scale: 'log',
			kind: 'number',
			min: 0.1,
			max: 30,
			step: 0.5
		},
		{
			key: 'maritimeReach',
			label: 'Maritime reach',
			summary: 'How far inland the sea keeps seasons mild, along the wind.',
			unit: '°',
			scale: 'log',
			kind: 'number',
			min: 0.5,
			max: 60,
			step: 0.5
		}
	],

	async run(world, params, context): Promise<WorldPatch> {
		const height = world.fields.get(FIELD_HEIGHT);
		const regions = world.graphs.get(GRAPH_REGIONS);
		if (!height || !regions) {
			return {
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_TEMPERATURE },
					{ kind: 'removeField', fieldId: FIELD_TEMPERATURE_SUMMER },
					{ kind: 'removeField', fieldId: FIELD_TEMPERATURE_WINTER },
					{ kind: 'removeField', fieldId: FIELD_GROWING_SEASON },
					{ kind: 'removeField', fieldId: FIELD_MOISTURE },
					{ kind: 'removeField', fieldId: FIELD_EVAPORATION }
				],
				counts: { cells: 0 }
			};
		}

		const extent = world.metadata.extent;
		const mask = landFromElevation(world, height.width, height.height);

		const regionIds = regions.nodes().slice().sort();
		const sites = new Float64Array(regionIds.length * 2);
		regionIds.forEach((regionId, index) => {
			const attributes = regions.getNodeAttributes(regionId) as unknown as RegionAttributes;
			const [x, y] = attributes.site ?? attributes.centroid;
			sites[index * 2] = x;
			sites[index * 2 + 1] = y;
		});

		const direction = world.fields.get(FIELD_FLOW_DIRECTION);
		const filled = world.fields.get(FIELD_FILLED_HEIGHT);
		const drained =
			direction?.width === height.width &&
			direction.height === height.height &&
			filled?.width === height.width &&
			filled.height === height.height;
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
			sites,
			regionsOnSphere: regionsOnSphere(world),
			...(drained
				? {
						drainage: {
							direction: direction.data as Float32Array,
							filled: filled.data as Float32Array,
							params: {
								...waterStep.defaultParams,
								...(world.pipeline.stepParams[waterStep.id] ?? {})
							} as WaterParams
						}
					}
				: {})
		});
		let lakeCells = 0;
		for (const wet of output.lakes ?? []) lakeCells += wet;

		const graphChanges: GraphPatch[] = regionIds.map((regionId, index) => ({
			kind: 'setNodeAttributes' as const,
			graphId: GRAPH_REGIONS,
			nodeId: regionId,
			attributes: {
				temperatureMean: output.regionTemperature[index]!,
				temperatureSummer: output.regionSummerTemperature[index]!,
				temperatureWinter: output.regionWinterTemperature[index]!,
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
					fieldId: FIELD_TEMPERATURE_SUMMER,
					width: output.width,
					height: output.height,
					extent,
					data: output.summerTemperature
				},
				{
					kind: 'setField',
					fieldId: FIELD_TEMPERATURE_WINTER,
					width: output.width,
					height: output.height,
					extent,
					data: output.winterTemperature
				},
				{
					kind: 'setField',
					fieldId: FIELD_GROWING_SEASON,
					width: output.width,
					height: output.height,
					extent,
					data: output.growingSeason
				},
				{
					kind: 'setField',
					fieldId: FIELD_MOISTURE,
					width: output.width,
					height: output.height,
					extent,
					data: output.moisture
				},
				{
					kind: 'setField',
					fieldId: FIELD_EVAPORATION,
					width: output.width,
					height: output.height,
					extent,
					data: output.evaporation
				}
			],
			graphChanges,
			counts: {
				cells: output.width * output.height,
				minTemperature: Math.round(output.temperatureRange[0]),
				maxTemperature: Math.round(output.temperatureRange[1]),
				maxRainfall: Math.round(output.moistureRange[1]),
				...(output.lakes ? { lakeCells } : {})
			},
			notes: [
				// A physical parameterisation is only usable if you can see what it
				// produced, so the derived end points are reported back.
				`sea level ${Math.round(output.equatorTemperature)}°C at the equator, ` +
					`${Math.round(output.poleTemperature)}°C at the poles`,
				`seasons swing up to ${Math.round(output.maxSeasonalRange)}°C`,
				`computed on the ${generator.label} in ${output.computeMs} ms`
			]
		};
	}
};
