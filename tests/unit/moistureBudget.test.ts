import { describe, expect, it } from 'vitest';
import {
	computeClimate,
	prevailingWind
} from '../../src/lib/world/generation/climate/computeClimate.js';
import type { ClimateInput, ClimateParams } from '../../src/lib/world/generation/climate/types.js';
import { convert, rasterOver } from '../../src/lib/world/fields/adapters.js';
import { CubeSphereGrid } from '../../src/lib/world/fields/cubeSphere.js';
import { asLonLat } from '../../src/lib/world/fields/grid.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';
import { climateStep } from '../../src/lib/world/generation/steps/climate.js';
import { waterStep } from '../../src/lib/world/generation/steps/water.js';
import {
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT
} from '../../src/lib/world/model/types.js';
import { createWorld, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';

const PARAMS: ClimateParams = {
	...climateStep.defaultParams,
	temperatureNoise: 0,
	conserveMoisture: true
};

/** A row of ground from a function of longitude, in metres; 0 and below is sea. */
function rows(
	latitude: number,
	ground: (longitude: number) => number,
	overrides: Partial<ClimateParams> = {},
	{ span = 90, width = 400, gridHeight = 1 } = {}
): ClimateInput {
	const extent = { minX: -span, minY: latitude - 1, maxX: span, maxY: latitude + 1 };
	const height = new Float32Array(width * gridHeight);
	const landMask = new Float32Array(width * gridHeight);
	for (let i = 0; i < height.length; i++) {
		height[i] = ground(-span + (((i % width) + 0.5) / width) * 2 * span);
		landMask[i] = height[i]! > 0 ? 1 : 0;
	}
	return {
		seed: 'moisture-budget',
		grid: { kind: 'lonlat', width, height: gridHeight, extent },
		height,
		landMask,
		params: { ...PARAMS, ...overrides },
		sites: new Float64Array(0)
	};
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Mean rainfall of a flat continent 90 degrees wide, open ocean upwind of it. */
function bandRainfall(latitude: number): number {
	const wind = prevailingWind(latitude);
	const input = rows(latitude, (x) => (x * wind > 0 ? 150 : 0));
	const { moisture } = computeClimate(input);
	return mean([...moisture].filter((_, i) => input.landMask[i]! >= 0.5));
}

describe('air that keeps its water', () => {
	it('rains exactly what it takes up, on every row of a continent and of a planet', async () => {
		for (const preset of ['continent', 'planet']) {
			const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
			const world = createWorld({ seed: 'bench-1', extent });
			if (preset === 'planet') world.pipeline.stepParams.height!.resolution = 512;
			await runStale(world);
			const height = world.fields.require(FIELD_HEIGHT);
			// The wind walks a planet's parallels on a raster, over ground read from the cube-sphere.
			const own = height.grid;
			const grid = own instanceof CubeSphereGrid ? rasterOver(own) : asLonLat(own);
			const { columns: width, rows: gridHeight, cellWidth } = grid;
			const ground = height.data as Float32Array;
			const land = landFromElevation(world, height.width, height.height);
			const { budget, moisture, lakes } = computeClimate({
				seed: 'budget',
				grid: grid.spec,
				height: own === grid ? ground : convert(ground, own, grid, 'smooth'),
				landMask: own === grid ? land : convert(land, own, grid, 'nearest'),
				params: { ...PARAMS, moistureMixing: 0 },
				sites: new Float64Array(0),
				drainage: {
					direction: world.fields.require(FIELD_FLOW_DIRECTION).data as Float32Array,
					filled: world.fields.require(FIELD_FILLED_HEIGHT).data as Float32Array,
					params: waterStep.defaultParams,
					...(own.spec.kind === 'cube'
						? { ground: { grid: own.spec, height: ground, landMask: land } }
						: {})
				}
			});
			expect(
				lakes!.some((wet) => wet === 1),
				'has lakes'
			).toBe(true);
			for (let row = 0; row < gridHeight; row++) {
				// The rain as it is on the map, not as the walk counted it.
				let fallen = 0;
				for (let col = 0; col < width; col++)
					fallen += moisture[row * width + col]! * cellWidth[row]!;
				const taken = budget!.taken[row]!;
				const error = fallen + budget!.left[row]! - taken - budget!.entered[row]!;
				expect(Math.abs(error), `${preset}, row ${row}`).toBeLessThan(0.005 * taken);
			}
		}
	});

	it('keeps rainfall in its calibrated range', () => {
		for (const latitude of [5, 25, 45, 65, 80]) {
			const rain = bandRainfall(latitude);
			expect(rain, `${latitude} degrees`).toBeGreaterThan(80);
			expect(rain, `${latitude} degrees`).toBeLessThan(4000);
		}
		const neighbours = (bandRainfall(5) + bandRainfall(50)) / 2;
		expect(bandRainfall(25)).toBeLessThan(0.8 * neighbours);
	});

	it('leaves a rain shadow behind a ridge', () => {
		// Sea to -30, plains, and a ridge 2,500 m high about the middle.
		const input = rows(
			45,
			(x) => (x < -30 ? 0 : 150 + 2350 * Math.max(0, 1 - Math.abs(x) / 6)),
			{},
			{ span: 60 }
		);
		const { moisture } = computeClimate(input);
		const at = (x: number) => moisture[Math.floor(((x + 60) / 120) * 400)]!;
		expect(at(-29)).toBeGreaterThan(1.5 * at(8));
		expect(at(-4), 'soaks the slope it climbs').toBeGreaterThan(1.2 * at(-10));
	});

	it('gets water back from the land it crosses', () => {
		const downwind = (recycling: number) => {
			const input = rows(45, (x) => (x < 0 || x > 60 ? 0 : 150), { recycling });
			const { moisture } = computeClimate(input);
			return mean([...moisture].filter((_, i) => i >= (130 / 180) * 400 && i < (150 / 180) * 400));
		};
		expect(downwind(0.5)).toBeGreaterThan(1.15 * downwind(0));
	});

	it('is watered by a lake, on the shore downwind of it', () => {
		// A plain sloping gently west to the sea, a basin 60 m deep in it.
		const width = 200;
		const gridHeight = 40;
		const extent = { minX: 0, minY: 40, maxX: 60, maxY: 52 };
		const cells = width * gridHeight;
		const height = new Float32Array(cells);
		const landMask = new Float32Array(cells);
		const filled = new Float32Array(cells);
		const direction = new Float32Array(cells);
		const inBasin = (col: number, row: number) => col >= 100 && col < 120 && row >= 8 && row < 32;
		for (let i = 0; i < cells; i++) {
			const col = i % width;
			const row = (i / width) | 0;
			if (col < 20) continue;
			landMask[i] = 1;
			const surface = 100 + col;
			height[i] = inBasin(col, row) ? 140 + 0.1 * (col - 100) : surface;
			filled[i] = inBasin(col, row) ? 200 + 0.01 * (col - 100) : surface;
			// All of it drains west, the basin through the middle of its western rim.
			direction[i] = col === 100 && inBasin(col, row) && row !== 20 ? (row < 20 ? 7 : 2) : 4;
		}
		const input: ClimateInput = {
			seed: 'lake',
			grid: { kind: 'lonlat', width, height: gridHeight, extent },
			height,
			landMask,
			params: PARAMS,
			sites: new Float64Array(0)
		};
		// A hard rim: at the default the overflow would cut through it and drain the lake.
		const drainage = { direction, filled, params: { ...waterStep.defaultParams, sillErosion: 1 } };
		const wet = computeClimate({ ...input, drainage });
		const dry = computeClimate(input);
		const row = 20;
		const lake: number[] = [];
		for (let col = 0; col < width; col++) if (wet.lakes![row * width + col]) lake.push(col);
		expect(lake.length).toBeGreaterThanOrEqual(4);
		// The westerlies blow towards the east.
		const shore = lake[lake.length - 1]! + 1;
		for (let col = shore; col < shore + 3; col++) {
			const i = row * width + col;
			expect(wet.moisture[i]! / dry.moisture[i]!, `cell ${col}`).toBeGreaterThan(1.1);
		}
	});

	it('leaves the temperatures and seasons to the first walk', () => {
		const ground = (x: number) => (x < -30 ? 0 : 150 + 2350 * Math.max(0, 1 - Math.abs(x) / 6));
		const on = computeClimate(rows(45, ground));
		const off = computeClimate(rows(45, ground, { conserveMoisture: false }));
		expect(on.temperature).toEqual(off.temperature);
		expect(on.summerTemperature).toEqual(off.summerTemperature);
		expect(on.winterTemperature).toEqual(off.winterTemperature);
		expect(on.evaporation).toEqual(off.evaporation);
		expect(on.moisture).not.toEqual(off.moisture);
		expect(off.budget).toBeUndefined();
	});
});
