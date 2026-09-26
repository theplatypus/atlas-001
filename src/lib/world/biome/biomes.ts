/**
 * Biome classification.
 *
 * A deterministic lookup on temperature, precipitation and whether the cell is
 * land - essentially a Whittaker diagram. Elevation does not appear directly:
 * the climate stage already cools high ground through the lapse rate, so a
 * mountain becomes tundra and then ice on its own rather than through a
 * separate rule that could disagree with the temperature field.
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

/**
 * Classifies one place.
 *
 * @param temperature mean temperature in degrees Celsius
 * @param precipitation annual precipitation in mm
 * @param land whether the cell is above sea level
 */
export function classifyBiome(temperature: number, precipitation: number, land: boolean): BiomeId {
	if (!land) return temperature < -2 ? 'seaIce' : 'ocean';

	// Cold is the strongest constraint: nothing grows regardless of rainfall.
	if (temperature < -10) return 'ice';
	if (temperature < 0) return 'tundra';

	if (temperature < 7) {
		// Cold and dry is a cold desert, not a forest with less rain.
		return precipitation < 200 ? 'coldDesert' : 'taiga';
	}

	if (temperature < 20) {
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

export function classifyBiomeIndex(
	temperature: number,
	precipitation: number,
	land: boolean
): number {
	return BIOME_INDEX[classifyBiome(temperature, precipitation, land)];
}
