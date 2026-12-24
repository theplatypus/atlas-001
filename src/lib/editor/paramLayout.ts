import type { StepId } from '$world/model/ids.js';

/**
 * Where every stage parameter appears in the parameter panel.
 *
 * Stages declare what a parameter is (`ParamSpec`: label, summary, range); this
 * says where it goes. The panel is sorted by what a person wants to change -
 * islands, mountains, rain - and not by the stage that computes it, so the
 * hotspot parameters of three stages sit together under Volcanoes & islands.
 * Changing one still changes it on its own stage, exactly as before.
 *
 * Every declared parameter is placed exactly once: `tests/unit/paramLayout.test.ts`
 * fails on a parameter left out, placed twice, or no longer declared.
 */
export type TopicId =
	| 'land'
	| 'plates'
	| 'volcanoes'
	| 'terrain'
	| 'valleys'
	| 'rivers'
	| 'climate'
	| 'biomes'
	| 'drawing'
	| 'quality';

export interface Placement {
	step: StepId;
	key: string;
	/** Shown when the topic opens; the others wait behind its More fold. */
	main?: boolean;
	/** Words people search for that the label and summary lack. */
	aliases?: readonly string[];
}

export interface ParamGroup {
	/** Unnamed for the topic's own head, named for a group within it. */
	label?: string;
	params: readonly Placement[];
}

export interface Topic {
	id: TopicId;
	label: string;
	/** The stage whose map view opening the topic shows. */
	focusStep: StepId;
	groups: readonly ParamGroup[];
}

const p = (step: StepId, key: string, extra: Omit<Placement, 'step' | 'key'> = {}): Placement => ({
	step,
	key,
	...extra
});
const main = (step: StepId, key: string, aliases?: readonly string[]): Placement =>
	p(step, key, { main: true, ...(aliases ? { aliases } : {}) });

export const TOPICS: readonly Topic[] = [
	{
		id: 'land',
		label: 'Land & sea',
		focusStep: 'landMask',
		groups: [
			{
				params: [
					main('landMask', 'seaLevel', ['ocean', 'water', 'sea level']),
					main('landMask', 'regionInfluence'),
					main('landMask', 'coastRoughness', ['coastline', 'fjord', 'bay']),
					main('controlPoints', 'count', ['regions', 'cells']),
					main('landMask', 'closedEdges', ['border', 'frame']),
					// The height's, which raises the islands; the land mask reads it too.
					p('height', 'islandsOffEdges', { aliases: ['border', 'frame', 'islands'] }),
					main('landMask', 'continentBias', ['border', 'frame'])
				]
			},
			{
				label: 'Continent noise',
				params: [
					p('landMask', 'noiseScale'),
					p('landMask', 'octaves'),
					p('landMask', 'persistence'),
					p('landMask', 'lacunarity')
				]
			},
			{
				label: 'Regions',
				params: [
					p('controlPoints', 'minSpacing'),
					p('controlPoints', 'margin'),
					p('controlPoints', 'attemptsPerPoint'),
					p('controlPoints', 'sampler', { aliases: ['poisson', 'dart', 'random'] }),
					p('regions', 'diagram', { aliases: ['voronoi', 'sphere', 'mercator', 'planet'] }),
					p('regions', 'relaxation', { aliases: ['lloyd', 'voronoi'] }),
					p('regions', 'clipMargin', { aliases: ['voronoi'] }),
					p('regions', 'curvature', { aliases: ['voronoi'] }),
					p('regions', 'borderNoise'),
					// Set by Detail, but it changes the regions and not just their drawing.
					p('regions', 'borderPoints', { aliases: ['detail', 'voronoi'] })
				]
			}
		]
	},
	{
		id: 'plates',
		label: 'Plates & mountains',
		focusStep: 'tectonics',
		groups: [
			{
				params: [
					main('plates', 'plateCount', ['tectonics']),
					main('plates', 'coastAffinity', ['tectonics', 'boundary']),
					main('height', 'tectonicInfluence', ['mountains', 'uplift']),
					main('height', 'maxElevation', ['mountains', 'peaks', 'altitude']),
					p('tectonics', 'beltWidth', { aliases: ['mountains', 'orogeny'] }),
					p('height', 'trenchDepth', { aliases: ['subduction', 'ocean'] })
				]
			},
			{
				label: 'Ancient ranges',
				params: [
					p('intraplate', 'olderPlateCount', { aliases: ['suture', 'old mountains'] }),
					p('intraplate', 'sutureWidth', { aliases: ['old mountains'] }),
					p('height', 'ancientRelief', { aliases: ['suture', 'old mountains'] })
				]
			}
		]
	},
	{
		id: 'volcanoes',
		label: 'Volcanoes & islands',
		focusStep: 'hotspots',
		groups: [
			{
				params: [
					main('hotspots', 'count', ['volcano', 'plume']),
					main('height', 'hotspotRelief', ['volcano', 'seamount']),
					main('height', 'hotspotIslands', ['hotspot', 'archipelago']),
					main('height', 'arcVolcanoes', ['subduction', 'archipelago']),
					main('height', 'coastalIslands', ['archipelago', 'drowned']),
					main('landMask', 'continentalIslands', ['strait', 'archipelago']),
					p('intraplate', 'trackAge', { aliases: ['hotspot', 'chain', 'volcano'] }),
					p('landMask', 'straitWidth', { aliases: ['continental islands'] })
				]
			}
		]
	},
	{
		id: 'terrain',
		label: 'Terrain texture',
		focusStep: 'height',
		groups: [
			{
				params: [
					main('height', 'baseRelief', ['hills', 'plateau']),
					main('height', 'reliefVariation', ['province', 'rugged']),
					main('height', 'redistribution', ['plains', 'exponent']),
					main('height', 'microRelief', ['plains', 'hollows']),
					p('height', 'reliefScale', { aliases: ['province'] }),
					p('height', 'ridgeWeight', { aliases: ['crests'] }),
					p('height', 'terraceStrength', { aliases: ['plateau', 'mesa'] }),
					p('height', 'terraceSteps', { aliases: ['plateau'] }),
					p('height', 'warpStrength', { aliases: ['distortion'] }),
					p('height', 'warpScale', { aliases: ['distortion'] }),
					p('height', 'microScale')
				]
			},
			{
				label: 'Coasts & sea floor',
				params: [
					p('height', 'coastFalloff', { aliases: ['shore', 'beach'] }),
					p('height', 'shelfWidth', { aliases: ['continental shelf', 'shallow'] }),
					p('height', 'maxDepth', { aliases: ['ocean', 'abyss', 'bathymetry'] })
				]
			},
			{
				label: 'Terrain noise',
				params: [
					p('height', 'noiseScale'),
					p('height', 'octaves'),
					p('height', 'persistence'),
					p('height', 'lacunarity')
				]
			}
		]
	},
	{
		id: 'valleys',
		label: 'Valleys & erosion',
		focusStep: 'skeleton',
		groups: [
			{
				params: [
					main('skeleton', 'erosion', ['valleys', 'canyon']),
					main('skeleton', 'glaciation', ['glacier', 'ice', 'trough']),
					main('height', 'deposition', ['sediment', 'alluvial', 'fan', 'delta']),
					p('skeleton', 'snowline', { aliases: ['glacier', 'ice', 'climate'] }),
					p('skeleton', 'rainErosion', { aliases: ['rainfall', 'runoff', 'climate'] }),
					p('skeleton', 'strikeAlignment', { aliases: ['folded'] }),
					p('skeleton', 'variation', { aliases: ['ridges'] }),
					p('flow', 'wander', { aliases: ['streams', 'drainage'] }),
					p('flow', 'diffuseFlow', { aliases: ['multiple flow', 'spread', 'sheet'] }),
					p('flow', 'channelArea', { aliases: ['channel', 'spread', 'river head'] }),
					p('water', 'sillErosion', { aliases: ['lakes', 'basin'] }),
					p('flow', 'fillEpsilon', { aliases: ['depression', 'basin'] }),
					p('flow', 'drainAtBorder', { aliases: ['edge', 'outlet'] })
				]
			}
		]
	},
	{
		id: 'rivers',
		label: 'Rivers & lakes',
		focusStep: 'rivers',
		groups: [
			{
				params: [
					main('rivers', 'minCatchment', ['drainage', 'density', 'streams']),
					main('rivers', 'meander', ['bends']),
					p('rivers', 'meandersOnGround', { aliases: ['zigzag', 'poles', 'bends'] }),
					p('rivers', 'deltaCatchment', { aliases: ['mouth'] }),
					p('water', 'climateInfluence', { aliases: ['evaporation', 'discharge'] }),
					p('water', 'channelLoss', { aliases: ['dry', 'discharge'] })
				]
			}
		]
	},
	{
		id: 'climate',
		label: 'Climate',
		focusStep: 'climate',
		groups: [
			{
				label: 'Planet',
				params: [
					main('climate', 'meanTemperature', ['heat', 'greenhouse']),
					main('climate', 'axialTilt', ['obliquity', 'seasons']),
					p('climate', 'eccentricity', { aliases: ['orbit', 'seasons'] }),
					p('climate', 'perihelion', { aliases: ['orbit', 'seasons'] })
				]
			},
			{
				label: 'Temperature',
				params: [
					p('climate', 'heatTransport', { aliases: ['gradient', 'latitude'] }),
					p('climate', 'lapseRate', { aliases: ['altitude', 'cold'] }),
					p('climate', 'microclimate'),
					p('climate', 'temperatureNoise', { aliases: ['isotherm'] }),
					p('climate', 'temperatureNoiseScale', { aliases: ['isotherm'] })
				]
			},
			{
				label: 'Rain',
				params: [
					main('climate', 'baseRainfall', ['precipitation', 'rain', 'moisture']),
					main('climate', 'circulationStrength', ['hadley', 'desert', 'wind']),
					p('climate', 'orographicRainfall', { aliases: ['precipitation', 'windward'] }),
					p('climate', 'dryingPerDegree', { aliases: ['moisture', 'continental', 'desert'] }),
					p('climate', 'orographicDrying', { aliases: ['rain shadow', 'moisture'] }),
					p('climate', 'evaporationPerDegree', { aliases: ['moisture', 'ocean'] }),
					p('climate', 'moistureMixing', { aliases: ['eddies'] }),
					p('climate', 'conserveMoisture', { aliases: ['water balance', 'budget', 'lakes'] }),
					p('climate', 'recycling', { aliases: ['evapotranspiration', 'forest', 'interior'] }),
					p('climate', 'evaporationModel', { aliases: ['thornthwaite', 'seasons', 'lakes'] })
				]
			},
			{
				label: 'Seasons',
				params: [
					p('climate', 'seasonalDamping', { aliases: ['winter', 'summer'] }),
					p('climate', 'oceanHeatDepth', { aliases: ['winter', 'summer', 'sea'] }),
					p('climate', 'landHeatDepth', { aliases: ['winter', 'summer', 'continental'] }),
					p('climate', 'maritimeReach', { aliases: ['coast', 'oceanic', 'mild'] })
				]
			}
		]
	},
	{
		id: 'biomes',
		label: 'Biomes',
		focusStep: 'biomes',
		groups: [
			{
				params: [
					main('biomes', 'temperatureBias', ['vegetation']),
					main('biomes', 'moistureBias', ['vegetation', 'lush', 'arid']),
					main('biomes', 'shapes', ['regions', 'vegetation'])
				]
			}
		]
	},
	{
		id: 'drawing',
		label: 'Map drawing',
		focusStep: 'coastline',
		groups: [
			{
				params: [
					p('coastline', 'simplify', { aliases: ['detail', 'vertices'] }),
					p('relief', 'simplify', { aliases: ['detail', 'vertices'] }),
					p('rivers', 'simplify', { aliases: ['detail', 'vertices'] }),
					p('biomeMap', 'simplify', { aliases: ['detail', 'vertices'] }),
					p('rivers', 'smoothing', { aliases: ['detail', 'chaikin'] }),
					p('biomeMap', 'smoothing', { aliases: ['detail'] })
				]
			}
		]
	},
	{
		id: 'quality',
		label: 'Quality',
		focusStep: 'height',
		groups: [
			{
				params: [
					main('height', 'resolution', ['grid', 'cells', 'performance', 'speed']),
					main('skeleton', 'pointBudget', ['performance', 'speed'])
				]
			}
		]
	}
];

/** Every placement, in panel order, with the topic and group it sits in. */
export interface PlacedParam extends Placement {
	topic: Topic;
	group: ParamGroup;
}

export const PLACEMENTS: readonly PlacedParam[] = TOPICS.flatMap((topic) =>
	topic.groups.flatMap((group) => group.params.map((placement) => ({ ...placement, topic, group })))
);

export function topicById(id: TopicId): Topic {
	const topic = TOPICS.find((t) => t.id === id);
	if (!topic) throw new Error(`Unknown topic: ${id}`);
	return topic;
}

/** The topics holding at least one of a stage's parameters, in panel order. */
export function topicsOfStep(step: StepId): Topic[] {
	return TOPICS.filter((topic) =>
		topic.groups.some((group) => group.params.some((placement) => placement.step === step))
	);
}

/** A topic's parameters, in order. */
export function paramsOfTopic(topic: Topic): Placement[] {
	return topic.groups.flatMap((group) => [...group.params]);
}

/** The topic a parameter is placed in, or undefined for one the layout does not know. */
export function topicOfParam(step: string, key: string): Topic | undefined {
	return PLACEMENTS.find((p) => p.step === step && p.key === key)?.topic;
}
