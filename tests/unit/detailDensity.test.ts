import { describe, expect, it } from 'vitest';
import {
	WORLD_PRESETS,
	createWorld,
	defaultControlPointsFor,
	defaultResolutionFor
} from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { extentHeight, extentWidth } from '../../src/lib/world/model/types.js';
import { FIELD_HEIGHT, GRAPH_RIVERS } from '../../src/lib/world/model/types.js';
import { fieldDimensions, usableOctaves } from '../../src/lib/world/generation/gridGeometry.js';

describe('field dimensions', () => {
	it('follows the world aspect ratio rather than being square', () => {
		// Resolution counts cells along the longer axis.
		expect(fieldDimensions({ minX: -30, minY: -20, maxX: 30, maxY: 20 }, 256)).toEqual({
			width: 256,
			height: 171
		});
		expect(fieldDimensions({ minX: -180, minY: -85, maxX: 180, maxY: 85 }, 360)).toEqual({
			width: 360,
			height: 170
		});
		// A taller-than-wide world puts the resolution on the vertical axis.
		expect(fieldDimensions({ minX: 0, minY: 0, maxX: 10, maxY: 40 }, 200)).toEqual({
			width: 50,
			height: 200
		});
	});

	it('keeps cells close to square for every preset', () => {
		for (const preset of WORLD_PRESETS) {
			const dims = fieldDimensions(preset.extent, defaultResolutionFor(preset.extent));
			const cellX = extentWidth(preset.extent) / dims.width;
			const cellY = extentHeight(preset.extent) / dims.height;
			expect(Math.abs(cellX - cellY) / cellX, preset.id).toBeLessThan(0.05);
		}
	});
});

describe('octave limit', () => {
	it('drops octaves whose features are finer than two cells', () => {
		// 9 degree features on a 0.234 degree grid: halving stops once a feature
		// would be under ~0.47 degrees.
		expect(usableOctaves(6, 9, 2, 0.234)).toBe(5);
		// A coarse grid can hold far fewer.
		expect(usableOctaves(6, 9, 2, 1.406)).toBe(2);
		// Never fewer than one, even when a single feature is already too fine.
		expect(usableOctaves(6, 0.1, 2, 1)).toBe(1);
	});

	it('never asks for more octaves than requested', () => {
		expect(usableOctaves(3, 100, 2, 0.01)).toBe(3);
	});
});

describe('defaults scale with world size', () => {
	it('gives every world the same cell size', () => {
		const cellSizes = WORLD_PRESETS.map((preset) => {
			const dims = fieldDimensions(preset.extent, defaultResolutionFor(preset.extent));
			return extentWidth(preset.extent) / dims.width;
		});
		for (const size of cellSizes) {
			// Detail density is the point: a bigger world gets a bigger grid, not
			// the same grid stretched thinner.
			expect(size).toBeCloseTo(cellSizes[0]!, 2);
		}
	});

	it('gives every world the same control point density', () => {
		const densities = WORLD_PRESETS.map(
			(preset) =>
				defaultControlPointsFor(preset.extent) /
				(extentWidth(preset.extent) * extentHeight(preset.extent))
		);
		// The planet is capped, so allow it to fall short rather than requiring
		// exact equality.
		expect(densities[1]!).toBeCloseTo(densities[0]!, 3);
		expect(densities[2]!).toBeGreaterThan(densities[0]! * 0.6);
	});

	it('writes the scaled defaults into a new world', () => {
		const planet = createWorld({ seed: 'scaled', extent: WORLD_PRESETS[2]!.extent });
		const region = createWorld({ seed: 'scaled' });
		const points = (world: typeof planet): number =>
			(world.pipeline.stepParams.controlPoints as Record<string, number>).count!;
		const resolution = (world: typeof planet): number =>
			(world.pipeline.stepParams.height as Record<string, number>).resolution!;
		expect(points(planet)).toBeGreaterThan(points(region) * 5);
		expect(resolution(planet)).toBeGreaterThan(resolution(region) * 3);
	});
});

describe('river threshold', () => {
	it('is a physical catchment, so resolution does not change river density', async () => {
		const build = async (resolution: number) => {
			const world = createWorld({ seed: 'catchment', createdAt: '2026-01-01T00:00:00.000Z' });
			world.pipeline.stepParams.controlPoints = {
				...world.pipeline.stepParams.controlPoints,
				count: 80
			};
			world.pipeline.stepParams.landMask = {
				...world.pipeline.stepParams.landMask,
				resolution
			};
			world.pipeline.stepParams.height = { ...world.pipeline.stepParams.height, resolution };
			await runStale(world);
			return world;
		};
		const coarse = await build(128);
		const fine = await build(256);
		expect(fine.fields.require(FIELD_HEIGHT).width).toBe(256);

		const mouths = (world: Awaited<ReturnType<typeof build>>): number => {
			let count = 0;
			world.graphs.require(GRAPH_RIVERS).forEachNode((_id, attributes) => {
				if (attributes.kind === 'mouth') count += 1;
			});
			return count;
		};
		// Doubling the resolution resolves the same rivers more finely; it must
		// not invent four times as many of them.
		const ratio = mouths(fine) / Math.max(mouths(coarse), 1);
		expect(ratio).toBeGreaterThan(0.5);
		expect(ratio).toBeLessThan(2.5);
	});
});
