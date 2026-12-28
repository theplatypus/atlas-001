import { beforeAll, describe, expect, it } from 'vitest';
import {
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	FIELD_PRECLIMATE_RUNOFF
} from '../../src/lib/world/model/types.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import type { World } from '../../src/lib/world/model/types.js';
import { createWorld, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { skeletonInput } from '../../src/lib/world/generation/steps/skeleton.js';
import { gridOf } from '../../src/lib/world/fields/grid.js';
import { boxBlurOn } from '../../src/lib/world/generation/gridKernels.js';
import { OUTSIDE } from '../../src/lib/world/skeleton/domain.js';
import { buildSkeleton, generateSkeleton } from '../../src/lib/world/skeleton/generate.js';
import type { SkeletonBuild } from '../../src/lib/world/skeleton/generate.js';
import { iceBalance } from '../../src/lib/world/skeleton/massBalance.js';
import { preclimateSampler } from '../../src/lib/world/skeleton/preclimate.js';
import type { PreclimateSample } from '../../src/lib/world/skeleton/preclimate.js';
import type { SkeletonInput, SkeletonParams } from '../../src/lib/world/skeleton/types.js';
import { beltInput, presetInput } from './helpers/skeletonFixtures.js';

const median = (values: number[]): number =>
	values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;
const nowhere = (): PreclimateSample => ({
	mean: 0,
	warmest: 0,
	coldest: 0,
	lapse: 0,
	rainfall: 0
});
/** The height at which a glacier neither gains nor loses. */
const snowline = (climate: PreclimateSample): number => {
	let low = 0;
	let high = 10_000;
	while (high - low > 1) {
		const middle = (low + high) / 2;
		if (iceBalance(climate, middle) > 0) high = middle;
		else low = middle;
	}
	return high;
};

describe('the preliminary climate', () => {
	it('runs on a quarter of the height grid', async () => {
		const input = await presetInput('region');
		const { runoff } = generateSkeleton(input);
		const { columns, rows } = gridOf(runoff!.grid);
		expect([columns, rows]).toEqual([64, 43]);
		expect(runoff!.data.every((r) => r >= 0)).toBe(true);
	});

	it('is not computed, and changes nothing, when the relief does not read it', async () => {
		const uncoupled: Partial<SkeletonParams> = { snowline: 'latitude', rainErosion: 0 };
		const input = await presetInput('region', uncoupled);
		const without: SkeletonInput = { ...input };
		delete without.climateParams;
		delete without.climateSeed;
		const params: SkeletonParams = { ...input.params };
		delete params.snowline;
		delete params.rainErosion;
		without.params = params;
		const output = generateSkeleton(input);
		expect(output.runoff).toBeUndefined();
		expect({ ...output, computeMs: 0 }).toEqual({ ...generateSkeleton(without), computeMs: 0 });
	});

	describe.each(['continent', 'planet'])('on a %s', (preset) => {
		let world: World;
		let build: SkeletonBuild;
		beforeAll(async () => {
			const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
			world = createWorld({ seed: 'bench-1', extent });
			await runStale(world);
			const params = world.pipeline.stepParams.skeleton as SkeletonParams;
			build = buildSkeleton(skeletonInput(world, params, 'bench-1::skeleton')!);
		});

		it('is close to the final climate away from the ranges', () => {
			const { mask } = build.prepared;
			const { cls, grid } = build.domain;
			const at = preclimateSampler(build.preclimate!);
			const ground = world.fields.require(FIELD_HEIGHT).data;
			const rain = world.fields.require(FIELD_MOISTURE).data;
			const mountains = Float32Array.from(cls, (c) => (c === OUTSIDE ? 0 : 1));
			const near = boxBlurOn(grid, mountains, 3);
			const ratios: number[] = [];
			const here = nowhere();
			const place: Position = [0, 0];
			for (let i = 0; i < grid.cellCount; i++) {
				if (mask[i]! < 0.5 || near[i]! > 1e-6 || ground[i]! >= 500) continue;
				const [x, y] = grid.lonLatOf(i, place);
				ratios.push(at.at(x, y, here).rainfall / rain[i]!);
			}
			expect(ratios.length).toBeGreaterThan(5000);
			expect(median(ratios)).toBeGreaterThan(0.75);
			expect(median(ratios)).toBeLessThan(1.33);
		});

		it("has a snowline like the Earth's between 40 and 50 degrees", () => {
			const at = preclimateSampler(build.preclimate!);
			const { valleys } = build.extracted;
			const here = nowhere();
			const heights: number[] = [];
			for (let a = 0; a < valleys.count; a++) {
				const latitude = Math.abs(valleys.y[a]!);
				if (latitude < 40 || latitude > 50) continue;
				if (at.at(valleys.x[a]!, valleys.y[a]!, here).rainfall >= 800) heights.push(snowline(here));
			}
			expect(heights.length).toBeGreaterThan(1000);
			expect(median(heights)).toBeGreaterThan(2000);
			expect(median(heights)).toBeLessThan(4000);
		});

		it('gives its runoff to the height stage', () => {
			const field = world.fields.require(FIELD_PRECLIMATE_RUNOFF);
			const { columns, rows } = build.domain.grid;
			expect(field.width).toBe(columns / 4);
			expect(field.height).toBe(Math.round(rows / 4));
			expect(field.data).toEqual(build.preclimate!.runoff);
		});
	});
});

describe('ice from the climate', () => {
	const alps = (rainfall: number): PreclimateSample => ({
		mean: 11,
		warmest: 20,
		coldest: 2,
		lapse: 6.5,
		rainfall
	});

	it('stands where it does on Earth at 45 degrees', () => {
		expect(snowline(alps(1000))).toBeGreaterThan(2700);
		expect(snowline(alps(1000))).toBeLessThan(3300);
	});

	it('needs a higher range where less snow falls', () => {
		expect(snowline(alps(500)) - snowline(alps(2000))).toBeGreaterThanOrEqual(300);
	});

	it('is what latitude made it when the snowline is by latitude', () => {
		const params = { rainErosion: 0, glaciation: 1 };
		const extent = { minX: 0, minY: 55, maxX: 24, maxY: 71 };
		const upliftAt = (_x: number, y: number) => 0.6 * Math.exp(-(((y - 63) / 1.6) ** 2));
		const north = { extent, upliftAt, height: { maxElevation: 7000 } };
		const byLatitude = generateSkeleton(
			beltInput({ ...north, params: { ...params, snowline: 'latitude' }, climate: {} })
		);
		const before: Partial<SkeletonParams> = { ...params };
		const input = beltInput({ ...north, params: before });
		delete input.params.snowline;
		delete input.params.rainErosion;
		const saved = generateSkeleton(input);
		expect(byLatitude.valleys.glacial.some((g) => g > 0)).toBe(true);
		expect(byLatitude.valleys.z).toEqual(saved.valleys.z);
		expect(byLatitude.valleys.glacial).toEqual(saved.valleys.glacial);
	});
});

describe('rain-driven erosion', () => {
	/** A range from south to north, square to the westerlies off a sea. */
	const wall = (rainErosion: number): SkeletonInput =>
		beltInput({
			extent: { minX: 0, minY: 38, maxX: 24, maxY: 54 },
			upliftAt: (x) => 0.6 * Math.exp(-(((x - 12) / 1.6) ** 2)),
			landAt: (x) => x > 6,
			params: { rainErosion, glaciation: 0 },
			climate: {}
		});

	it('cuts the wet flank deeper', () => {
		/** Median depth of the valley beds below the nearest crest, west and east of the divide. */
		const depths = (build: SkeletonBuild): { west: number; east: number } => {
			const { valleys, ridges } = build.extracted;
			const west: number[] = [];
			const east: number[] = [];
			for (let a = 0; a < valleys.count; a++) {
				if (valleys.outlet[a]) continue;
				const x = valleys.x[a]!;
				if (Math.abs(x - 12) > 2) continue;
				let nearest = Infinity;
				let crest = 0;
				for (let r = 0; r < ridges.count; r++) {
					const d = ((ridges.x[r]! - x) * 0.7) ** 2 + (ridges.y[r]! - valleys.y[a]!) ** 2;
					if (d < nearest) {
						nearest = d;
						crest = ridges.z[r]!;
					}
				}
				(x < 12 ? west : east).push(crest - valleys.z[a]!);
			}
			return { west: median(west), east: median(east) };
		};
		const wet = buildSkeleton(wall(1));
		const even = buildSkeleton(wall(0));
		const water = preclimateSampler(wet.preclimate!);
		expect(water.runoff(11, 46)).toBeGreaterThan(2 * water.runoff(13.5, 46));
		const a = depths(wet);
		const b = depths(even);
		expect(a.west - a.east).toBeGreaterThan(b.west - b.east);
	});

	it('weighs area alone at 0', () => {
		const input = wall(0);
		const uncoupled = { ...input };
		delete uncoupled.climateParams;
		const a = generateSkeleton({ ...input, params: { ...input.params, snowline: 'climate' } });
		const b = generateSkeleton({ ...uncoupled, params: { ...input.params, rainErosion: 1 } });
		expect(a.valleys).toEqual(b.valleys);
		expect(a.ridges).toEqual(b.ridges);
	});
});
