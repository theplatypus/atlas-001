import { describe, expect, it } from 'vitest';
import {
	computeClimate,
	prevailingWind
} from '../../src/lib/world/generation/climate/computeClimate.js';
import type { ClimateInput, ClimateParams } from '../../src/lib/world/generation/climate/types.js';
import { rasterSpec } from '../../src/lib/world/fields/grid.js';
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
	meanTemperature: 16,
	axialTilt: 23.4,
	heatTransport: 0.4,
	lapseRate: 6.5,
	microclimate: 0.5,
	temperatureNoise: 0,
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
		grid: { kind: 'lonlat', width, height: 1, extent },
		height,
		landMask,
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

	it('falls with altitude, faster through dry air than wet', () => {
		// Rising air cools at about 9.8 C/km while it stays dry and nearer 4.5
		// once it is condensing, so the rate is not one number: the same ridge
		// cools its windward side gently and its leeward side hard.
		const input = ridgeInput(30);
		const output = computeClimate(input);
		let flat = -1;
		let peak = -1;
		for (let col = 0; col < rasterSpec(input.grid).width; col++) {
			if (input.landMask[col]! < 0.5) continue;
			if (input.height[col]! < 200) flat = col;
			if (peak < 0 || input.height[col]! > input.height[peak]!) peak = col;
		}
		const climbKm = (input.height[peak]! - input.height[flat]!) / 1000;
		const rate = (output.temperature[flat]! - output.temperature[peak]!) / climbKm;
		expect(rate).toBeGreaterThan(3);
		expect(rate).toBeLessThan(11);
	});

	it('cools dry ground faster than wet ground over the same climb', () => {
		// At 50 degrees, under the rising branch of the circulation - at 30 the
		// subtropical ridge suppresses the rain and both sides come out dry.
		const wet = computeClimate(ridgeInput(50));
		const dry = (() => {
			const input = ridgeInput(50);
			return computeClimate({
				...input,
				params: { ...input.params, baseRainfall: 120, orographicRainfall: 0 }
			});
		})();
		const input = ridgeInput(50);
		let flat = -1;
		let peak = -1;
		for (let col = 0; col < rasterSpec(input.grid).width; col++) {
			if (input.landMask[col]! < 0.5) continue;
			if (input.height[col]! < 200) flat = col;
			if (peak < 0 || input.height[col]! > input.height[peak]!) peak = col;
		}
		const drop = (o: typeof wet) => o.temperature[flat]! - o.temperature[peak]!;
		expect(drop(dry)).toBeGreaterThan(drop(wet) * 1.2);
	});
});

describe('moisture', () => {
	it('is wettest on the windward coast and drier inland', () => {
		const input = ridgeInput(45); // westerlies: air enters from the west
		const output = computeClimate(input);
		const firstLand = Math.floor(rasterSpec(input.grid).width * 0.25) + 1;
		const inland = Math.floor(rasterSpec(input.grid).width * 0.42);
		expect(output.moisture[firstLand]!).toBeGreaterThan(output.moisture[inland]!);
	});

	it('leaves a rain shadow behind a ridge', () => {
		const input = ridgeInput(45);
		const output = computeClimate(input);
		const windward = Math.floor(rasterSpec(input.grid).width * 0.48);
		const lee = Math.floor(rasterSpec(input.grid).width * 0.6);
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

describe('seasons in the climate kernel', () => {
	it('brackets the annual mean: winter below, summer above', () => {
		const output = computeClimate(ridgeInput(50));
		for (let i = 0; i < output.width; i++) {
			expect(output.winterTemperature[i]!, `cell ${i}`).toBeLessThanOrEqual(output.temperature[i]!);
			expect(output.summerTemperature[i]!, `cell ${i}`).toBeGreaterThanOrEqual(
				output.temperature[i]!
			);
		}
	});

	it('leaves the annual mean identical however the seasonal knobs move', () => {
		// The invariant the whole seasonal layer is built on. If retuning the
		// seasons could drag the annual mean around, the insolation gradient
		// calibrated against it would stop meaning anything.
		const base = computeClimate(ridgeInput(45));
		for (const override of [
			{ landHeatDepth: 0.5 },
			{ oceanHeatDepth: 200 },
			{ seasonalDamping: 4 },
			{ maritimeReach: 40 },
			{ eccentricity: 0.4 },
			{ perihelion: 90 }
		]) {
			const input = ridgeInput(45);
			const tweaked = computeClimate({ ...input, params: { ...input.params, ...override } });
			for (let i = 0; i < base.width; i++) {
				expect(tweaked.temperature[i]!, `${JSON.stringify(override)} at ${i}`).toBe(
					base.temperature[i]!
				);
			}
		}
	});

	it('swings harder inland than on the coast', () => {
		const output = computeClimate(ridgeInput(50, 400));
		const mask = ridgeInput(50, 400).landMask;
		let coast = -1;
		let interior = -1;
		for (let i = 0; i < output.width; i++) {
			if (mask[i]! < 0.5) continue;
			if (coast < 0) coast = i;
			interior = i;
		}
		// The wind at 50 degrees blows east, so the far side of the continent is
		// the one that has been away from the sea longest.
		const coastal = output.summerTemperature[coast]! - output.winterTemperature[coast]!;
		const inland = output.summerTemperature[interior]! - output.winterTemperature[interior]!;
		expect(inland).toBeGreaterThan(coastal * 1.5);
	});

	it('shortens the growing season towards the poles', () => {
		let previous = Infinity;
		for (const latitude of [10, 35, 50, 65, 80]) {
			const output = computeClimate(ridgeInput(latitude));
			let total = 0;
			let cells = 0;
			const mask = ridgeInput(latitude).landMask;
			for (let i = 0; i < output.width; i++) {
				if (mask[i]! < 0.5) continue;
				total += output.growingSeason[i]!;
				cells += 1;
			}
			const season = total / cells;
			expect(season, `at ${latitude} degrees`).toBeLessThanOrEqual(previous);
			expect(season).toBeGreaterThanOrEqual(0);
			expect(season).toBeLessThanOrEqual(1);
			previous = season;
		}
	});

	it('counts the whole year as growing in the tropics and none of it on an ice cap', () => {
		const tropics = computeClimate(ridgeInput(5));
		expect(tropics.growingSeason[tropics.width - 1]).toBe(1);
		const polar = computeClimate(ridgeInput(85));
		expect(polar.growingSeason[polar.width - 1]).toBe(0);
	});

	it('reports a seasonal swing that grows with the tilt', () => {
		let previous = 0;
		for (const axialTilt of [0, 10, 25, 45]) {
			const input = ridgeInput(45);
			const output = computeClimate({ ...input, params: { ...input.params, axialTilt } });
			expect(output.maxSeasonalRange, `tilt ${axialTilt}`).toBeGreaterThan(previous);
			previous = output.maxSeasonalRange;
		}
	});

	it('measures continentality from the sea along the wind, not as the crow flies', () => {
		const input = ridgeInput(50, 400);
		const output = computeClimate(input);
		let previous = -1;
		for (let i = 0; i < output.width; i++) {
			if (input.landMask[i]! < 0.5) {
				expect(output.continentality[i]).toBe(0);
				continue;
			}
			// Westerlies at this latitude: continentality rises left to right, up
			// to where a float can no longer tell it from saturated.
			expect(output.continentality[i]!, `cell ${i}`).toBeGreaterThanOrEqual(previous);
			previous = output.continentality[i]!;
		}
		expect(previous).toBeGreaterThan(0.9);

		// And it is genuinely a gradient, not a step at the shoreline.
		const land: number[] = [];
		for (let i = 0; i < output.width; i++) {
			if (input.landMask[i]! >= 0.5) land.push(output.continentality[i]!);
		}
		expect(land[0]!).toBeLessThan(0.2);
		expect(land[Math.floor(land.length / 4)]!).toBeGreaterThan(land[0]!);
	});
});

describe('rainfall calibration', () => {
	/**
	 * Mean rainfall over a flat continent with open ocean upwind of it.
	 *
	 * Built per latitude rather than reusing the ridge fixture, because the
	 * prevailing wind reverses at 30 and 60 degrees: a continent fixed to one
	 * side of the map has the sea upwind at some latitudes and downwind at
	 * others, which swamps everything else being measured here.
	 */
	function bandRainfall(latitude: number, overrides: Partial<ClimateParams> = {}): number {
		const width = 400;
		const extent = { minX: -90, minY: latitude - 1, maxX: 90, maxY: latitude + 1 };
		const height = new Float32Array(width);
		const landMask = new Float32Array(width);
		const downwind = prevailingWind(latitude) > 0;
		for (let col = 0; col < width; col++) {
			if (downwind ? col < width / 2 : col >= width / 2) continue;
			landMask[col] = 1;
			height[col] = 150;
		}
		const output = computeClimate({
			seed: 'rainfall-band',
			grid: { kind: 'lonlat', width, height: 1, extent },
			height,
			landMask,
			params: { ...PARAMS, temperatureNoise: 0, ...overrides },
			sites: new Float64Array(0)
		});
		let total = 0;
		let cells = 0;
		for (let i = 0; i < output.width; i++) {
			if (landMask[i]! < 0.5) continue;
			total += output.moisture[i]!;
			cells += 1;
		}
		return total / cells;
	}

	/**
	 * How deep the subtropics sit below the belts either side of them.
	 *
	 * A ratio rather than two comparisons, because a continent spanning fixed
	 * longitudes is physically narrower the further from the equator it sits,
	 * so the air crosses less ground and dries less. That confounds a direct
	 * comparison of one latitude against another; it does not confound asking
	 * whether 25 degrees sits below its own neighbours.
	 */
	function subtropicalDip(overrides: Partial<ClimateParams> = {}): number {
		const neighbours = (bandRainfall(5, overrides) + bandRainfall(50, overrides)) / 2;
		return bandRainfall(25, overrides) / neighbours;
	}

	it('puts the dry belt under the subtropical ridge, not at the pole', () => {
		expect(subtropicalDip()).toBeLessThan(0.8);
	});

	it('loses the dry belt when the circulation is switched off', () => {
		// Without it rainfall can only fall away from the equator, which is what
		// this model used to do and why it had no desert belt at all.
		expect(subtropicalDip({ circulationStrength: 0 })).toBeGreaterThan(0.95);
	});

	it('keeps cold seas raining rather than cutting them off', () => {
		// The linear humidity law this replaced hit its floor at -10 C, which
		// left polar coasts on 90 mm a year.
		expect(bandRainfall(70)).toBeGreaterThan(150);
	});

	it('stays in the range real land rainfall occupies', () => {
		for (const latitude of [5, 25, 45, 65, 80]) {
			const rain = bandRainfall(latitude);
			expect(rain, `${latitude} degrees`).toBeGreaterThan(80);
			expect(rain, `${latitude} degrees`).toBeLessThan(4000);
		}
	});

	it('still dries the interior and shadows the far side of a range', () => {
		// The calibration must not have flattened the gradients it was built on.
		const output = computeClimate(ridgeInput(45, 400));
		const mask = ridgeInput(45, 400).landMask;
		const land: number[] = [];
		for (let i = 0; i < output.width; i++) if (mask[i]! >= 0.5) land.push(output.moisture[i]!);
		expect(land[0]!).toBeGreaterThan(land[land.length - 1]! * 1.5);
	});
});

describe('moisture mixing across latitudes', () => {
	/**
	 * A continent crossed by a ridge that is tall on one row and low on the next.
	 *
	 * Each row of the wind pass is walked on its own, so the two kinds of row
	 * are wrung out by different amounts and carry that difference the whole
	 * way downwind, however far from the ridge they get. That is what combs a
	 * map into east-west streaks, and real terrain differs between neighbouring
	 * latitudes exactly like this.
	 */
	function staggeredRidge(overrides: Partial<ClimateParams> = {}): ClimateInput {
		const width = 200;
		const gridHeight = 24;
		const extent = { minX: -60, minY: 38, maxX: 60, maxY: 50 };
		const height = new Float32Array(width * gridHeight);
		const landMask = new Float32Array(width * gridHeight);
		for (let row = 0; row < gridHeight; row++) {
			const crest = row % 2 === 0 ? 2600 : 1400;
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				if (col < width * 0.3) continue;
				landMask[i] = 1;
				height[i] = col >= 90 && col < 100 ? crest : 150;
			}
		}
		return {
			seed: 'mixing-test',
			grid: { kind: 'lonlat', width, height: gridHeight, extent },
			height,
			landMask,
			params: { ...PARAMS, temperatureNoise: 0, ...overrides },
			sites: new Float64Array(0)
		};
	}

	/** Mean step between vertical neighbours against horizontal ones. */
	function anisotropy(output: { moisture: Float32Array; width: number; height: number }): number {
		let meridional = 0;
		let zonal = 0;
		let samples = 0;
		for (let row = 0; row < output.height - 1; row++) {
			for (let col = 120; col < output.width - 1; col++) {
				const i = row * output.width + col;
				meridional += Math.abs(output.moisture[i + output.width]! - output.moisture[i]!);
				zonal += Math.abs(output.moisture[i + 1]! - output.moisture[i]!);
				samples += 1;
			}
		}
		void samples;
		return meridional / Math.max(zonal, 1e-9);
	}

	it('combs the map into streaks when the mixing is switched off', () => {
		// The defect this exists to remove: downwind of the ridge, neighbouring
		// latitudes differ far more than neighbouring longitudes do.
		expect(anisotropy(computeClimate(staggeredRidge({ moistureMixing: 0 })))).toBeGreaterThan(4);
	});

	it('mostly removes them once latitudes are allowed to mix', () => {
		// Mostly, not entirely: this ridge changes height by more than a
		// kilometre between every pair of neighbouring rows, which is harsher
		// than any real terrain, so some difference should survive.
		const streaked = anisotropy(computeClimate(staggeredRidge({ moistureMixing: 0 })));
		const mixed = anisotropy(computeClimate(staggeredRidge()));
		expect(mixed).toBeLessThan(2);
		expect(streaked / mixed).toBeGreaterThan(3);
	});

	it('moves water about without creating or destroying it', () => {
		// A blur must not change how much rain the world gets, only where it is.
		const dry = computeClimate(staggeredRidge({ moistureMixing: 0 }));
		const mixed = computeClimate(staggeredRidge());
		const total = (o: typeof dry) => {
			let sum = 0;
			for (let i = 0; i < o.moisture.length; i++) sum += o.moisture[i]!;
			return sum;
		};
		expect(total(mixed) / total(dry)).toBeCloseTo(1, 1);
	});

	it('leaves the rain shadow standing', () => {
		// Mixing runs across latitudes only, so it must not soften the windward
		// and leeward contrast the wind pass exists to produce.
		const output = computeClimate(staggeredRidge());
		const row = 10 * output.width;
		expect(output.moisture[row + 80]!).toBeGreaterThan(output.moisture[row + 150]! * 1.5);
	});
});

describe('microclimate', () => {
	it('leaves flat ground exactly as it was', () => {
		// Keyed to the local relief, so a plain has nothing to vary by and a
		// coastline keeps the temperature it was measured at.
		const flat = () => {
			const input = ridgeInput(40);
			return computeClimate({
				...input,
				height: new Float32Array(rasterSpec(input.grid).width).fill(150)
			});
		};
		const without = computeClimate({
			...ridgeInput(40),
			height: new Float32Array(rasterSpec(ridgeInput(40).grid).width).fill(150),
			params: { ...PARAMS, temperatureNoise: 0, microclimate: 0 }
		});
		const with_ = flat();
		for (let i = 0; i < with_.width; i++) {
			expect(with_.temperature[i]!, `cell ${i}`).toBeCloseTo(without.temperature[i]!, 4);
		}
	});

	it('roughens ground that has relief around it', () => {
		const plain = computeClimate(ridgeInput(40));
		const smooth = (() => {
			const input = ridgeInput(40);
			return computeClimate({ ...input, params: { ...input.params, microclimate: 0 } });
		})();
		let moved = 0;
		for (let i = 0; i < plain.width; i++) {
			if (Math.abs(plain.temperature[i]! - smooth.temperature[i]!) > 0.1) moved += 1;
		}
		expect(moved).toBeGreaterThan(0);
	});
});
