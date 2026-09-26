import { describe, expect, it } from 'vitest';
import {
	computeClimate,
	prevailingWind
} from '../../src/lib/world/generation/climate/computeClimate.js';
import type { ClimateInput, ClimateParams } from '../../src/lib/world/generation/climate/types.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { createWorld } from '../../src/lib/world/model/world.js';
import { artifactState, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { setStepParameter } from '../../src/lib/world/model/world.js';
import {
	ARTIFACT_BIOMES,
	ARTIFACT_HEIGHT,
	ARTIFACT_MOISTURE,
	ARTIFACT_TEMPERATURE,
	FIELD_BIOME,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';

const PARAMS: ClimateParams = {
	meanTemperature: 14,
	axialTilt: 23.4,
	heatTransport: 0.2,
	lapseRate: 6.5,
	temperatureNoise: 0,
	temperatureNoiseScale: 30,
	baseRainfall: 1150,
	orographicRainfall: 900,
	dryingPerDegree: 0.02,
	orographicDrying: 0.3,
	evaporationPerDegree: 0.15
};

/** One row across a world: ocean, then flat land, then a ridge, then more land. */
function ridgeInput(latitude: number, width = 120, noise = 0): ClimateInput {
	const extent = { minX: -60, minY: latitude - 1, maxX: 60, maxY: latitude + 1 };
	const height = new Float32Array(width);
	const landMask = new Float32Array(width);
	for (let col = 0; col < width; col++) {
		const t = col / width;
		if (t < 0.25) continue; // ocean
		landMask[col] = 1;
		// A ridge occupying the middle fifth of the world.
		if (t > 0.45 && t < 0.55) {
			height[col] = 2500 * (1 - Math.abs(t - 0.5) / 0.05);
		} else {
			height[col] = 150;
		}
	}
	return {
		seed: 'climate-test',
		extent,
		height,
		landMask,
		width,
		gridHeight: 1,
		geometry: gridGeometry(extent, width, 1),
		params: { ...PARAMS, temperatureNoise: noise },
		sites: new Float64Array(0)
	};
}

describe('prevailing wind', () => {
	it('bands like the real atmosphere', () => {
		// Trades, then westerlies, then polar easterlies.
		expect(prevailingWind(10)).toBe(-1);
		expect(prevailingWind(45)).toBe(1);
		expect(prevailingWind(75)).toBe(-1);
		// Symmetric about the equator.
		expect(prevailingWind(-45)).toBe(prevailingWind(45));
	});
});

describe('temperature', () => {
	it('falls away from the equator', () => {
		const at = (latitude: number): number => {
			const output = computeClimate(ridgeInput(latitude));
			return output.temperature[5]!; // an ocean cell, so no lapse rate
		};
		const equator = at(1);
		const mid = at(45);
		const polar = at(80);
		expect(equator).toBeGreaterThan(mid);
		expect(mid).toBeGreaterThan(polar);
		// The mid latitudes must stay habitable: a profile that puts 45 degrees
		// below freezing makes half the world tundra.
		expect(mid).toBeGreaterThan(5);
		// Earth-like settings should land near Earth's observed equator.
		expect(equator).toBeGreaterThan(24);
		expect(equator).toBeLessThan(32);
	});

	it('falls with altitude at the given lapse rate', () => {
		const output = computeClimate(ridgeInput(30));
		const input = ridgeInput(30);
		let flat = -1;
		let peak = -1;
		for (let col = 0; col < input.width; col++) {
			if (input.landMask[col]! < 0.5) continue;
			if (input.height[col]! < 200) flat = col;
			if (peak < 0 || input.height[col]! > input.height[peak]!) peak = col;
		}
		const drop = output.temperature[flat]! - output.temperature[peak]!;
		const climbKm = (input.height[peak]! - input.height[flat]!) / 1000;
		expect(drop).toBeCloseTo(PARAMS.lapseRate * climbKm, 1);
	});
});

describe('moisture', () => {
	it('is wettest on the windward coast and drier inland', () => {
		const input = ridgeInput(45); // westerlies: air enters from the west
		const output = computeClimate(input);
		const firstLand = Math.floor(input.width * 0.25) + 1;
		const inland = Math.floor(input.width * 0.42);
		expect(output.moisture[firstLand]!).toBeGreaterThan(output.moisture[inland]!);
	});

	it('leaves a rain shadow behind a ridge', () => {
		const input = ridgeInput(45);
		const output = computeClimate(input);
		const windward = Math.floor(input.width * 0.48);
		const lee = Math.floor(input.width * 0.6);
		// The climb wrings the air out, so the far side gets much less.
		expect(output.moisture[windward]!).toBeGreaterThan(output.moisture[lee]! * 2);
	});

	it('puts the shadow on the other side when the wind reverses', () => {
		// Trade winds at 15 degrees blow the other way, so the wet and dry sides
		// of the same ridge swap over.
		const westerly = computeClimate(ridgeInput(45));
		const easterly = computeClimate(ridgeInput(15));
		const west = Math.floor(120 * 0.4);
		const east = Math.floor(120 * 0.62);
		expect(westerly.moisture[west]!).toBeGreaterThan(westerly.moisture[east]!);
		expect(easterly.moisture[east]!).toBeGreaterThan(easterly.moisture[west]!);
	});

	it('does not change pattern when the grid resolution changes', () => {
		// Drying is expressed per degree of arc and per kilometre climbed, so
		// doubling the resolution must resolve the same climate, not a drier one.
		const coarse = computeClimate(ridgeInput(45, 120));
		const fine = computeClimate(ridgeInput(45, 240));
		const sample = (output: typeof coarse, fraction: number): number =>
			output.moisture[Math.floor(output.width * fraction)]!;
		for (const fraction of [0.3, 0.4, 0.6, 0.8]) {
			const a = sample(coarse, fraction);
			const b = sample(fine, fraction);
			expect(Math.abs(a - b) / Math.max(a, b, 1), `at ${fraction}`).toBeLessThan(0.35);
		}
	});

	it('is deterministic', () => {
		const a = computeClimate(ridgeInput(45, 120, 2.5));
		const b = computeClimate(ridgeInput(45, 120, 2.5));
		expect(Array.from(a.moisture)).toEqual(Array.from(b.moisture));
		expect(Array.from(a.temperature)).toEqual(Array.from(b.temperature));
	});
});

describe('climate in the pipeline', () => {
	async function buildWorld(): Promise<World> {
		const world = createWorld({ seed: 'climate', createdAt: '2026-01-01T00:00:00.000Z' });
		world.pipeline.stepParams.controlPoints = {
			...world.pipeline.stepParams.controlPoints,
			count: 60
		};
		world.pipeline.stepParams.landMask = {
			...world.pipeline.stepParams.landMask,
			resolution: 96
		};
		world.pipeline.stepParams.height = { ...world.pipeline.stepParams.height, resolution: 96 };
		await runStale(world);
		return world;
	}

	it('produces temperature, moisture and biome fields on the terrain grid', async () => {
		const world = await buildWorld();
		const temperature = world.fields.require(FIELD_TEMPERATURE);
		const moisture = world.fields.require(FIELD_MOISTURE);
		const biome = world.fields.require(FIELD_BIOME);
		for (const field of [moisture, biome]) {
			expect(field.width).toBe(temperature.width);
			expect(field.height).toBe(temperature.height);
		}
		for (const value of moisture.data) expect(value).toBeGreaterThanOrEqual(0);
	});

	it('gives every region a temperature, a rainfall and a biome', async () => {
		const world = await buildWorld();
		const regions = world.graphs.require(GRAPH_REGIONS);
		regions.forEachNode((id, attributes) => {
			expect(typeof attributes.temperatureMean, id).toBe('number');
			expect(typeof attributes.moistureMean, id).toBe('number');
			expect(typeof attributes.biome, id).toBe('string');
		});
	});

	it('agrees with itself: a region ocean by land mask is an ocean biome', async () => {
		const world = await buildWorld();
		const regions = world.graphs.require(GRAPH_REGIONS);
		regions.forEachNode((id, attributes) => {
			if (attributes.land === true) {
				expect(attributes.biome, id).not.toBe('ocean');
			} else {
				expect(['ocean', 'seaIce'], id).toContain(attributes.biome);
			}
		});
	});

	it('produces a varied world rather than one biome everywhere', async () => {
		const world = await buildWorld();
		const seen = new Set<string>();
		world.graphs.require(GRAPH_REGIONS).forEachNode((_id, attributes) => {
			seen.add(attributes.biome as string);
		});
		expect(seen.size).toBeGreaterThan(2);
	});

	it('separates retuning biomes from recomputing the climate', async () => {
		const world = await buildWorld();
		setStepParameter(world, 'biomes', 'moistureBias', 300);
		expect(artifactState(world, ARTIFACT_TEMPERATURE)).toBe('valid');
		expect(artifactState(world, ARTIFACT_MOISTURE)).toBe('valid');
		expect(artifactState(world, ARTIFACT_BIOMES)).toBe('dirty');
	});

	it('dirties the climate and the biomes when the terrain changes', async () => {
		const world = await buildWorld();
		setStepParameter(world, 'height', 'maxElevation', 4000);
		for (const artifact of [
			ARTIFACT_HEIGHT,
			ARTIFACT_TEMPERATURE,
			ARTIFACT_MOISTURE,
			ARTIFACT_BIOMES
		]) {
			expect(artifactState(world, artifact), artifact).toBe('dirty');
		}
	});

	it('makes a wetter world greener', async () => {
		const world = await buildWorld();
		const dryDeserts = countBiome(world, 'desert');
		setStepParameter(world, 'biomes', 'moistureBias', 800);
		await runStale(world);
		expect(countBiome(world, 'desert')).toBeLessThanOrEqual(dryDeserts);
	});
});

function countBiome(world: World, biome: string): number {
	let count = 0;
	world.graphs.require(GRAPH_REGIONS).forEachNode((_id, attributes) => {
		if (attributes.biome === biome) count += 1;
	});
	return count;
}
