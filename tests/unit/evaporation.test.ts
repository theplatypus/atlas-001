import { describe, expect, it } from 'vitest';
import {
	dayLength,
	potentialEvaporation,
	seasonalEvaporation
} from '../../src/lib/world/generation/climate/evaporation.js';
import { runoff } from '../../src/lib/world/generation/water/computeWater.js';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_EVAPORATION,
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	FIELD_TEMPERATURE_SUMMER,
	type World
} from '../../src/lib/world/model/types.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';

const TILT = 23.4;

async function climateOf(seed: string, preset: string, model: string): Promise<World> {
	const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
	const world = createWorld({ seed, extent });
	if (preset === 'planet') setStepParameter(world, 'height', 'resolution', 512);
	setStepParameter(world, 'climate', 'evaporationModel', model);
	await runStale(world);
	return world;
}

describe('seasonal potential evaporation', () => {
	it('is higher where summers are hotter, at the same annual mean', () => {
		const at = seasonalEvaporation(50, TILT);
		expect(at(5, 25, -15)).toBeGreaterThan(at(5, 10, 0));
	});

	it('is 0 where no month thaws, and small where one barely does', () => {
		const at = seasonalEvaporation(70, TILT);
		expect(at(-20, -0.1, -40)).toBe(0);
		expect(at(-20, 0, -40)).toBe(0);
		expect(at(-19, 1, -39)).toBeGreaterThan(0);
		expect(at(-19, 1, -39)).toBeLessThan(60);
	});

	it('grows with the mean, with no jump where a month passes 26.5 °C', () => {
		for (const latitude of [0, 40, -40]) {
			const at = seasonalEvaporation(latitude, TILT);
			let previous = 0;
			for (let mean = -30; mean <= 35; mean += 0.25) {
				const value = at(mean, mean + 5, mean - 5);
				expect(value, `${latitude}° at ${mean} °C`).toBeGreaterThanOrEqual(previous - 1);
				expect(value - previous, `${latitude}° at ${mean} °C`).toBeLessThan(80);
				previous = value;
			}
		}
	});

	it('follows the daylight of its own hemisphere', () => {
		expect(dayLength(0, 3, TILT)).toBeCloseTo(12, 5);
		expect(dayLength(50, 5.2, TILT)).toBeGreaterThan(16);
		expect(dayLength(-50, 5.2, TILT)).toBeLessThan(8);
		expect(dayLength(80, 5.2, TILT)).toBe(24);
		const north = seasonalEvaporation(50, TILT)(10, 20, 0);
		const south = seasonalEvaporation(-50, TILT)(10, 20, 0);
		expect(south / north).toBeGreaterThan(0.97);
		expect(south / north).toBeLessThan(1.03);
	});

	it('has the magnitudes of Earth on a generated planet', async () => {
		const world = await climateOf('bench-1', 'planet', 'seasonal');
		const field = world.fields.require(FIELD_EVAPORATION);
		const land = landFromElevation(world, field.width, field.height);
		const { minY, maxY } = world.metadata.extent;
		const median = (from: number, to: number) => {
			const values: number[] = [];
			for (let i = 0; i < land.length; i++) {
				const latitude = Math.abs(
					minY + ((((i / field.width) | 0) + 0.5) / field.height) * (maxY - minY)
				);
				if (land[i]! >= 0.5 && latitude >= from && latitude < to) values.push(field.data[i]!);
			}
			return values.sort((a, b) => a - b)[values.length >> 1]!;
		};
		expect(median(0, 10)).toBeGreaterThan(1100);
		expect(median(0, 10)).toBeLessThan(1900);
		expect(median(60, 70)).toBeGreaterThan(200);
		expect(median(60, 70)).toBeLessThan(600);
	}, 60_000);

	it('leaves all the rain to run off ground that never thaws', async () => {
		expect(runoff(350, 0)).toBe(350);
		const world = await climateOf('terrain', 'continent', 'seasonal');
		const evaporation = world.fields.require(FIELD_EVAPORATION).data;
		const summer = world.fields.require(FIELD_TEMPERATURE_SUMMER).data;
		const rain = world.fields.require(FIELD_MOISTURE).data;
		let frozen = 0;
		for (let i = 0; i < summer.length; i++) {
			if (summer[i]! >= 0) continue;
			frozen++;
			expect(runoff(rain[i]!, evaporation[i]!)).toBe(rain[i]!);
		}
		expect(frozen).toBeGreaterThan(20);
	}, 60_000);
});

describe('potential evaporation from the mean temperature', () => {
	it('is a straight line in the annual mean, at every cell', async () => {
		const world = await climateOf('bench-1', 'region', 'mean');
		const evaporation = world.fields.require(FIELD_EVAPORATION);
		const temperature = world.fields.require(FIELD_TEMPERATURE).data;
		expect(evaporation.width).toBe(world.fields.require(FIELD_HEIGHT).width);
		for (let i = 0; i < temperature.length; i++) {
			const expected = Math.fround(Math.max(100, 300 + 50 * temperature[i]!));
			if (evaporation.data[i] !== expected) expect(evaporation.data[i], `cell ${i}`).toBe(expected);
		}
		expect(potentialEvaporation(-30)).toBe(100);
	}, 60_000);
});
