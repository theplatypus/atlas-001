import { describe, expect, it } from 'vitest';
import {
	BIOMES,
	BIOME_INDEX,
	biomeByIndex,
	classifyBiome,
	classifyBiomeIndex
} from '../../src/lib/world/biome/biomes.js';
import type { CellClimate } from '../../src/lib/world/biome/biomes.js';

/** A place with a given annual mean and a seasonal swing of `range` either side. */
function place(mean: number, precipitation: number, land = true, range = 10): CellClimate {
	return { mean, warmest: mean + range, coldest: mean - range, precipitation, land };
}

describe('biome classification', () => {
	it('separates water from ice-covered water by how cold the winter gets', () => {
		expect(classifyBiome(place(20, 1000, false))).toBe('ocean');
		expect(classifyBiome(place(-10, 1000, false))).toBe('seaIce');
	});

	it('lets cold override rainfall entirely', () => {
		// Nothing grows where the warmest month never rises above freezing,
		// however wet it is.
		expect(classifyBiome(place(-15, 3000))).toBe('ice');
		expect(classifyBiome(place(-3, 3000))).toBe('tundra');
	});

	it('distinguishes cold desert from taiga', () => {
		expect(classifyBiome(place(3, 100))).toBe('coldDesert');
		expect(classifyBiome(place(3, 800))).toBe('taiga');
	});

	it('runs the temperate series from desert to rainforest', () => {
		expect(classifyBiome(place(12, 100, true, 5))).toBe('desert');
		expect(classifyBiome(place(12, 400, true, 5))).toBe('grassland');
		expect(classifyBiome(place(12, 900, true, 5))).toBe('temperateForest');
		expect(classifyBiome(place(12, 2000, true, 5))).toBe('temperateRainforest');
	});

	it('runs the tropical series from desert to rainforest', () => {
		expect(classifyBiome(place(26, 100, true, 2))).toBe('desert');
		expect(classifyBiome(place(26, 500, true, 2))).toBe('savanna');
		expect(classifyBiome(place(26, 1200, true, 2))).toBe('tropicalSeasonalForest');
		expect(classifyBiome(place(26, 2500, true, 2))).toBe('tropicalRainforest');
	});

	// --- what the seasonal extremes buy, which an annual mean cannot express ---

	it('separates a maritime from a continental place at the same annual mean', () => {
		// Both average 7 C. One has mild winters and grows broadleaf forest, the
		// other freezes solid every year and grows spruce.
		const maritime = { mean: 7, warmest: 15, coldest: 2, precipitation: 1000, land: true };
		const continental = { mean: 7, warmest: 20, coldest: -8, precipitation: 1000, land: true };
		expect(classifyBiome(maritime)).toBe('temperateForest');
		expect(classifyBiome(continental)).toBe('taiga');
	});

	it('draws the tree line at the 10 C warmest month, not the annual mean', () => {
		// A cold year with a real summer still grows trees: this is why the
		// Siberian forest reaches so far north.
		const withSummer = { mean: -5, warmest: 14, coldest: -30, precipitation: 400, land: true };
		const withoutSummer = { mean: -5, warmest: 4, coldest: -14, precipitation: 400, land: true };
		expect(classifyBiome(withSummer)).toBe('taiga');
		expect(classifyBiome(withoutSummer)).toBe('tundra');
	});

	it('keeps ice for places whose summer never arrives', () => {
		const tundra = { mean: -12, warmest: 3, coldest: -27, precipitation: 300, land: true };
		const iceSheet = { mean: -12, warmest: -4, coldest: -20, precipitation: 300, land: true };
		expect(classifyBiome(tundra)).toBe('tundra');
		expect(classifyBiome(iceSheet)).toBe('ice');
	});

	it('is monotonic in rainfall: wetter never becomes a drier biome', () => {
		const order = ['desert', 'grassland', 'temperateForest', 'temperateRainforest'];
		let previous = -1;
		for (let rain = 0; rain < 3000; rain += 25) {
			const rank = order.indexOf(classifyBiome(place(12, rain, true, 5)));
			expect(rank, `at ${rain} mm`).toBeGreaterThanOrEqual(previous);
			previous = rank;
		}
	});

	it('is monotonic in winter cold: a harsher winter never gives a lusher biome', () => {
		const rank = ['temperateRainforest', 'temperateForest', 'taiga', 'tundra', 'ice'];
		let previous = -1;
		for (let coldest = 10; coldest >= -40; coldest -= 1) {
			const index = rank.indexOf(
				classifyBiome({ mean: 8, warmest: 18, coldest, precipitation: 1500, land: true })
			);
			expect(index, `winter ${coldest}`).toBeGreaterThanOrEqual(previous);
			previous = index;
		}
	});

	it('is total: every input maps to a defined biome', () => {
		for (let t = -60; t <= 50; t += 5) {
			for (let range = 0; range <= 40; range += 10) {
				for (let rain = 0; rain <= 5000; rain += 250) {
					for (const land of [true, false]) {
						const index = classifyBiomeIndex(place(t, rain, land, range));
						expect(BIOMES[index], `${t} +/-${range} ${rain} ${land}`).toBeDefined();
					}
				}
			}
		}
	});

	it('keeps index and id in step, which is what the biome field stores', () => {
		BIOMES.forEach((biome, index) => {
			expect(BIOME_INDEX[biome.id]).toBe(index);
			expect(biomeByIndex(index).id).toBe(biome.id);
		});
		// Out of range indices clamp rather than crash the renderer.
		expect(biomeByIndex(-5).id).toBe(BIOMES[0]!.id);
		expect(biomeByIndex(999).id).toBe(BIOMES[BIOMES.length - 1]!.id);
	});
});
