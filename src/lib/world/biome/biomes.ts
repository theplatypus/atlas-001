/**
 * Biome classification.
 *
 * A deterministic lookup on a place's climate - essentially a Whittaker
 * diagram, with the cold end taken from Koeppen instead. Elevation does not
 * appear directly: the climate stage already cools high ground through the
 * lapse rate, so a mountain becomes tundra and then ice on its own rather than
 * through a separate rule that could disagree with the temperature field.
 *
 * The cold boundaries are drawn on the seasonal extremes rather than the
 * annual mean, because that is how they actually work:
 *
 *   - Trees need a warm season, not a warm year. The tree line follows the
 *     10 C warmest-month isotherm closely enough that Koeppen defined it that
 *     way, and it is why the Siberian forest reaches further north than the
 *     annual mean would ever allow.
 *   - Ice survives where the warmest month stays below freezing. An annual
 *     mean cannot express that: a place averaging -5 C with a real summer is
 *     tundra, and one averaging -5 C with no summer at all is an ice sheet.
 *   - Boreal against temperate is a winter distinction. Dublin and Moscow have
 *     nearly the same annual mean; one grows oak and the other spruce, and the
 *     only thing separating them is how cold January gets.
 *
 * Using the mean for all three, as this did before seasons existed, collapses
 * those three different places into one.
 */
export type BiomeId =
	| 'ocean'
	| 'seaIce'
	| 'ice'
	| 'tundra'
	| 'coldDesert'
	| 'taiga'
	| 'temperateForest'
	| 'temperateRainforest'
	| 'grassland'
	| 'desert'
	| 'savanna'
	| 'tropicalSeasonalForest'
	| 'tropicalRainforest';

export interface BiomeDefinition {
	id: BiomeId;
	label: string;
	color: [number, number, number];
}

/** Ordered so the index is stable: it is what the biome field stores. */
export const BIOMES: BiomeDefinition[] = [
	{ id: 'ocean', label: 'Ocean', color: [27, 75, 122] },
	{ id: 'seaIce', label: 'Sea ice', color: [201, 219, 232] },
	{ id: 'ice', label: 'Ice sheet', color: [238, 242, 246] },
	{ id: 'tundra', label: 'Tundra', color: [150, 163, 146] },
	{ id: 'coldDesert', label: 'Cold desert', color: [168, 154, 124] },
	{ id: 'taiga', label: 'Taiga', color: [63, 107, 79] },
	{ id: 'temperateForest', label: 'Temperate forest', color: [79, 138, 74] },
	{ id: 'temperateRainforest', label: 'Temperate rainforest', color: [47, 107, 70] },
	{ id: 'grassland', label: 'Grassland', color: [168, 184, 106] },
	{ id: 'desert', label: 'Desert', color: [217, 196, 140] },
	{ id: 'savanna', label: 'Savanna', color: [194, 179, 92] },
	{ id: 'tropicalSeasonalForest', label: 'Tropical seasonal forest', color: [106, 158, 64] },
	{ id: 'tropicalRainforest', label: 'Tropical rainforest', color: [31, 107, 58] }
];

export const BIOME_INDEX: Record<BiomeId, number> = Object.fromEntries(
	BIOMES.map((biome, index) => [biome.id, index])
) as Record<BiomeId, number>;

export function biomeById(id: BiomeId): BiomeDefinition {
	return BIOMES[BIOME_INDEX[id]]!;
}

export function biomeByIndex(index: number): BiomeDefinition {
	return BIOMES[Math.min(Math.max(Math.round(index), 0), BIOMES.length - 1)]!;
}

/** The climate of one place, as the classifier needs it. */
export interface CellClimate {
	/** Annual mean temperature, Celsius. */
	mean: number;
	/** Warmest-month mean temperature, Celsius. */
	warmest: number;
	/** Coldest-month mean temperature, Celsius. */
	coldest: number;
	/** Annual precipitation, mm. */
	precipitation: number;
	/** Whether the cell is above sea level. */
	land: boolean;
}

/** Warmest-month temperature a tree needs, in Celsius: Koeppen's tree line. */
const TREE_LINE = 10;
/** Coldest-month temperature below which the forest turns boreal. */
const BOREAL_WINTER = -3;

/**
 * Rainfall below which a cold place is a desert rather than tundra or forest.
 *
 * Not a fixed number, because 200 mm in the Arctic is nothing like 200 mm in
 * the Sahara. What makes a place arid is rainfall measured against how fast
 * the water leaves again, and that follows temperature - which is why Koeppen
 * put the arid boundary on a line rising about 20 mm per degree rather than at
 * a constant. Using a constant here counted the whole dry Arctic as desert.
 *
 * The slope is set so this meets the fixed 200 mm used above freezing exactly
 * at the tree line, leaving no step in the map where the two rules meet.
 */
function aridityThreshold(warmest: number): number {
	return Math.max(30, 20 * warmest);
}

/** Classifies one place from its climate. */
export function classifyBiome(climate: CellClimate): BiomeId {
	const { mean, warmest, coldest, precipitation, land } = climate;
	if (!land) return coldest < -2 ? 'seaIce' : 'ocean';

	// Nothing that happens in summer matters if summer never arrives.
	if (warmest < 0) return 'ice';
	if (warmest < TREE_LINE) {
		return precipitation < aridityThreshold(warmest) ? 'coldDesert' : 'tundra';
	}

	// Warm enough for trees somewhere in the year; how cold it gets decides
	// which trees.
	if (coldest < BOREAL_WINTER) {
		// A continental winter does not by itself make a place a desert: the dry
		// half of this band is the great mid-latitude steppe, not the Gobi. It
		// needs the same run from bare ground through grass to forest that the
		// milder band below has.
		const arid = aridityThreshold(warmest);
		if (precipitation < arid * 0.5) return 'coldDesert';
		if (precipitation < arid) return 'grassland';
		return 'taiga';
	}

	if (mean < 20) {
		if (precipitation < 250) return 'desert';
		if (precipitation < 600) return 'grassland';
		if (precipitation < 1400) return 'temperateForest';
		return 'temperateRainforest';
	}

	if (precipitation < 250) return 'desert';
	if (precipitation < 700) return 'savanna';
	if (precipitation < 1800) return 'tropicalSeasonalForest';
	return 'tropicalRainforest';
}

export function classifyBiomeIndex(climate: CellClimate): number {
	return BIOME_INDEX[classifyBiome(climate)];
}
