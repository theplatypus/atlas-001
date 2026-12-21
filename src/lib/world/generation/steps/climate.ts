import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_HEIGHT,
	ARTIFACT_MOISTURE,
	ARTIFACT_REGIONS,
	ARTIFACT_TEMPERATURE,
	FIELD_GROWING_SEASON,
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	FIELD_TEMPERATURE_SUMMER,
	FIELD_TEMPERATURE_WINTER,
	GRAPH_REGIONS
} from '../../model/types.js';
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
	inputs: [ARTIFACT_HEIGHT, ARTIFACT_REGIONS],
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
		[ARTIFACT_MOISTURE]: { fields: [FIELD_MOISTURE] }
	},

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
			step: 0.5,
			help: 'Whole-planet average: solar output and greenhouse effect together. Sets the level, not the contrast.'
		},
		{
			key: 'axialTilt',
			label: 'Axial tilt',
			summary: 'Obliquity, which sets the equator-to-pole gradient. Earth is 23.4.',
			unit: '°',
			kind: 'number',
			min: 0,
			max: 90,
			step: 0.1,
			help: 'Obliquity, which sets the equator-to-pole gradient. 0 is the steepest, 54.7 is flat, and above that the poles are warmer than the equator. Earth is 23.4.'
		},
		{
			key: 'heatTransport',
			label: 'Heat transport',
			summary: 'How far air and oceans even out the gradient between latitudes.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'How far the atmosphere and oceans even the gradient out. 0 leaves each latitude at its own radiative equilibrium, 1 is the same temperature everywhere. Fitted to Earth’s observed profile this lands near a third.'
		},
		{
			key: 'lapseRate',
			label: 'Lapse rate',
			summary: 'How fast it cools with altitude, which puts ice on mountains.',
			unit: '°C/km',
			kind: 'number',
			min: 0,
			max: 15,
			step: 0.5,
			help: 'How fast it cools with altitude. This is what puts ice on mountains.'
		},
		{
			key: 'microclimate',
			label: 'Microclimate',
			summary: 'Roughens biome boundaries on slopes, beyond what a cell can show.',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.1,
			help: 'How much of the hillside a map cell is too coarse to show the climate feels. 0 makes every biome boundary on a mountain an exact contour line; higher values roughen them.'
		},
		{
			key: 'temperatureNoise',
			label: 'Temperature noise',
			summary: 'Breaks the latitude bands up so isotherms are not straight lines.',
			unit: '°C',
			kind: 'number',
			min: 0,
			max: 10,
			step: 0.5,
			help: 'Breaks the latitude bands up so the isotherms are not straight lines.'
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
			step: 50,
			help: 'What saturated air drops over flat land in a year.'
		},
		{
			key: 'circulationStrength',
			label: 'Overturning strength',
			summary: "How hard the atmosphere's cells overturn, making rain and desert belts.",
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05,
			help: 'How hard the atmosphere’s cells overturn. Rising air at the equator and near 60° rains; sinking air near 30° and over the poles does not, which is where the desert belts come from. 0 removes the belts entirely.'
		},
		{
			key: 'orographicRainfall',
			label: 'Orographic rainfall',
			summary: 'Extra rain per kilometre the air climbs, soaking windward slopes.',
			unit: 'mm/km',
			kind: 'number',
			min: 0,
			max: 4000,
			step: 50,
			help: 'Extra rain per kilometre the air climbs. This is what soaks windward slopes.'
		},
		{
			key: 'dryingPerDegree',
			label: 'Drying per degree',
			summary: 'Share of moisture air loses per degree over land; higher dries interiors.',
			kind: 'number',
			min: 0,
			max: 0.3,
			step: 0.005,
			help: 'Share of its moisture an air mass loses per degree of arc over land. Higher means drier interiors.'
		},
		{
			key: 'orographicDrying',
			label: 'Orographic drying',
			summary: 'Extra moisture lost per kilometre of climb: the rain shadow.',
			unit: '/km',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05,
			help: 'Extra moisture lost per kilometre of climb, which is what leaves a rain shadow behind a range.'
		},
		{
			key: 'evaporationPerDegree',
			label: 'Evaporation per degree',
			summary: 'How quickly air picks moisture back up crossing water.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.01,
			help: 'How quickly air picks moisture back up crossing water.'
		},
		{
			key: 'moistureMixing',
			label: 'Moisture mixing',
			summary: 'How far eddies mix air across latitudes, against east-west streaks.',
			unit: '°',
			kind: 'number',
			min: 0,
			max: 10,
			step: 0.25,
			help: 'How far eddies mix air across latitudes. 0 leaves each row of the map to carry its own rainfall history, which shows as east-west streaks.'
		},
		{
			key: 'eccentricity',
			label: 'Eccentricity',
			summary: 'How stretched the orbit is: harsher seasons in one hemisphere. Earth is 0.0167.',
			kind: 'number',
			min: 0,
			max: 0.5,
			step: 0.005,
			help: 'How stretched the orbit is. 0 is a circle; Earth is 0.0167. Makes one hemisphere’s seasons harsher than the other’s.'
		},
		{
			key: 'perihelion',
			label: 'Perihelion',
			summary: 'When in the year the planet passes closest to its star.',
			unit: '°',
			kind: 'number',
			min: 0,
			max: 360,
			step: 5,
			help: 'Where in the year the planet passes closest to its star, measured from the northern spring equinox. Decides which hemisphere gets the short fierce summer. Does nothing on a circular orbit.'
		},
		{
			key: 'seasonalDamping',
			label: 'Seasonal damping',
			summary: 'How hard the planet resists seasonal swings; lower gives wilder seasons.',
			unit: 'W/m²/K',
			kind: 'number',
			min: 2,
			max: 40,
			step: 0.5,
			help: 'How hard the planet resists a seasonal anomaly. Lower means wilder seasons everywhere.'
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
			step: 5,
			help: 'Depth of water that takes part in the seasonal cycle. Deep water swings less and lags further behind.'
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
			step: 0.5,
			help: 'Heat capacity of the ground and the air over it, as an equivalent depth of water. Small values give continents brutal winters.'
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
			step: 0.5,
			help: 'How far inland the sea keeps the seasons mild, in degrees of arc along the wind.'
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
					{ kind: 'removeField', fieldId: FIELD_MOISTURE }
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
				`seasons swing up to ${Math.round(output.maxSeasonalRange)}°C`,
				`computed on the ${generator.label} in ${output.computeMs} ms`
			]
		};
	}
};
