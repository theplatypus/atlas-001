import { describe, expect, it } from 'vitest';
import {
	BIOMES,
	BIOME_INDEX,
	biomeByIndex,
	classifyBiome,
	classifyBiomeIndex
} from '../../src/lib/world/biome/biomes.js';

describe('biome classification', () => {
	it('separates water from ice-covered water by temperature', () => {
		expect(classifyBiome(20, 1000, false)).toBe('ocean');
		expect(classifyBiome(-10, 1000, false)).toBe('seaIce');
	});

	it('lets cold override rainfall entirely', () => {
		// Nothing grows at -15 however wet it is.
		expect(classifyBiome(-15, 3000, true)).toBe('ice');
		expect(classifyBiome(-3, 3000, true)).toBe('tundra');
	});

	it('distinguishes cold desert from taiga', () => {
		expect(classifyBiome(3, 100, true)).toBe('coldDesert');
		expect(classifyBiome(3, 800, true)).toBe('taiga');
	});

	it('runs the temperate series from desert to rainforest', () => {
		expect(classifyBiome(12, 100, true)).toBe('desert');
		expect(classifyBiome(12, 400, true)).toBe('grassland');
		expect(classifyBiome(12, 900, true)).toBe('temperateForest');
		expect(classifyBiome(12, 2000, true)).toBe('temperateRainforest');
	});

	it('runs the tropical series from desert to rainforest', () => {
		expect(classifyBiome(26, 100, true)).toBe('desert');
		expect(classifyBiome(26, 500, true)).toBe('savanna');
		expect(classifyBiome(26, 1200, true)).toBe('tropicalSeasonalForest');
		expect(classifyBiome(26, 2500, true)).toBe('tropicalRainforest');
	});

	it('is monotonic in rainfall: wetter never becomes a drier biome', () => {
		const order = ['desert', 'grassland', 'temperateForest', 'temperateRainforest'];
		let previous = -1;
		for (let rain = 0; rain < 3000; rain += 25) {
			const rank = order.indexOf(classifyBiome(12, rain, true));
			expect(rank, `at ${rain} mm`).toBeGreaterThanOrEqual(previous);
			previous = rank;
		}
	});

	it('is total: every input maps to a defined biome', () => {
		for (let t = -60; t <= 50; t += 5) {
			for (let rain = 0; rain <= 5000; rain += 250) {
				for (const land of [true, false]) {
					const index = classifyBiomeIndex(t, rain, land);
					expect(BIOMES[index], `${t} ${rain} ${land}`).toBeDefined();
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
