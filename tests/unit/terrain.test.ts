import { describe, expect, it } from 'vitest';
import {
	createWorld,
	recordEdit,
	setStepParameter,
	WORLD_PRESETS
} from '../../src/lib/world/model/world.js';
import { artifactState, runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	FIELD_TECTONICS,
	FIELD_FLOW_ACCUMULATION,
	FIELD_HOTSPOT_RELIEF,
	FIELD_LAKES,
	GRAPH_HOTSPOTS,
	FIELD_SUTURE_RELIEF,
	GRAPH_LAKES,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import { computeHeight } from '../../src/lib/world/generation/height/computeHeight.js';
import type {
	HeightInput,
	HeightOutput,
	HeightParams
} from '../../src/lib/world/generation/height/types.js';
import { computeFlow } from '../../src/lib/world/generation/flow/computeFlow.js';
import { DIRECTION_COL, DIRECTION_ROW } from '../../src/lib/world/generation/flow/types.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { resampleNearest } from '../../src/lib/world/generation/resample.js';
import { hashString } from '../../src/lib/world/generation/rng.js';
import { latitudeSnowline } from '../../src/lib/world/generation/snowline.js';
import { inlineHeightGenerator } from '../../src/lib/world/generation/height/generator.js';
import type { World } from '../../src/lib/world/model/types.js';
import { resampleBilinear } from '../../src/lib/world/generation/resample.js';
import { signedCoastDistance } from '../../src/lib/world/generation/distanceField.js';
import { arc } from '../../src/lib/world/generation/steps/plates.js';
import type { HotspotAttributes } from '../../src/lib/world/generation/steps/hotspots.js';

async function buildWorld(
	seed = 'terrain',
	overrides: Record<string, unknown> = {}
): Promise<World> {
	const world = createWorld({ seed, createdAt: '2026-01-01T00:00:00.000Z' });
	// Keep the tests quick: fewer points, coarser grids.
	world.pipeline.stepParams.controlPoints = {
		...world.pipeline.stepParams.controlPoints,
		count: 60
	};
	world.pipeline.stepParams.landMask = {
		...world.pipeline.stepParams.landMask,
		resolution: 64
	};
	world.pipeline.stepParams.height = {
		...world.pipeline.stepParams.height,
		resolution: 64,
		...overrides
	};
	await runStale(world);
	return world;
}

function landRegionCount(world: World): number {
	const regions = world.graphs.require(GRAPH_REGIONS);
	let land = 0;
	regions.forEachNode((_id, attributes) => {
		if (attributes.land === true) land += 1;
	});
	return land;
}

describe('land mask', () => {
	it('produces a mask field of the requested resolution holding only 0 and 1', async () => {
		const world = await buildWorld();
		const mask = world.fields.require(FIELD_LAND_MASK);
		// Resolution counts cells along the longer axis; the default world is
		// 60x40, so the grid follows that aspect rather than being square.
		expect(mask.width).toBe(64);
		expect(mask.height).toBe(Math.round((64 * 40) / 60));
		for (const value of mask.data) expect(value === 0 || value === 1).toBe(true);
	});

	it('classifies every region', async () => {
		const world = await buildWorld();
		const regions = world.graphs.require(GRAPH_REGIONS);
		regions.forEachNode((_id, attributes) => {
			expect(typeof attributes.land).toBe('boolean');
		});
		expect(landRegionCount(world)).toBeGreaterThan(0);
		expect(landRegionCount(world)).toBeLessThan(regions.order);
	});

	it('raising the sea level never increases the amount of land', async () => {
		const low = await buildWorld('sea');
		const before = landRegionCount(low);
		setStepParameter(low, 'landMask', 'seaLevel', 0.75);
		await runStale(low);
		expect(landRegionCount(low)).toBeLessThanOrEqual(before);
	});

	it('is deterministic for the same seed and parameters', async () => {
		const a = await buildWorld('same');
		const b = await buildWorld('same');
		expect(Array.from(a.fields.require(FIELD_LAND_MASK).data)).toEqual(
			Array.from(b.fields.require(FIELD_LAND_MASK).data)
		);
		expect(a.graphs.require(GRAPH_REGIONS).export()).toEqual(
			b.graphs.require(GRAPH_REGIONS).export()
		);
	});
});

describe('elevation', () => {
	it('produces a height field at the requested resolution', async () => {
		const world = await buildWorld();
		const height = world.fields.require(FIELD_HEIGHT);
		expect(height.width).toBe(64);
		expect(height.height).toBe(Math.round((64 * 40) / 60));
		expect(height.data).toBeInstanceOf(Float32Array);
		for (const value of height.data) expect(Number.isFinite(value)).toBe(true);
	});

	it('puts land above sea level and ocean below it, but for volcanic islands', async () => {
		const world = await buildWorld();
		const mask = world.fields.require(FIELD_LAND_MASK);
		const height = world.fields.require(FIELD_HEIGHT);
		const islands = world.fields.require(FIELD_ISLANDS);
		let landChecked = 0;
		let oceanChecked = 0;
		for (let row = 0; row < height.height; row++) {
			for (let col = 0; col < height.width; col++) {
				const value = height.get(row, col);
				// Sample the mask at the same world position.
				const u = (col + 0.5) / height.width;
				const v = (row + 0.5) / height.height;
				const isLand = mask.get(Math.floor(v * mask.height), Math.floor(u * mask.width)) >= 0.5;
				if (isLand) {
					expect(value).toBeGreaterThanOrEqual(0);
					landChecked += 1;
				} else if (!islands.get(row, col)) {
					expect(value).toBeLessThanOrEqual(0);
					oceanChecked += 1;
				}
			}
		}
		expect(landChecked).toBeGreaterThan(0);
		expect(oceanChecked).toBeGreaterThan(0);
	});

	it('respects the elevation and depth limits', async () => {
		const world = await buildWorld('limits');
		const params = world.pipeline.stepParams.height as { maxElevation: number; maxDepth: number };
		const [min, max] = world.fields.require(FIELD_HEIGHT).minMax();
		expect(max).toBeLessThanOrEqual(params.maxElevation + 1e-3);
		expect(min).toBeGreaterThanOrEqual(-params.maxDepth - 1e-3);
	});

	it('summarises elevation on every region, ordered min <= mean <= max', async () => {
		const world = await buildWorld();
		const regions = world.graphs.require(GRAPH_REGIONS);
		regions.forEachNode((id, attributes) => {
			const elevation = attributes.elevation as { min: number; mean: number; max: number };
			expect(elevation, `region ${id}`).toBeDefined();
			expect(elevation.min).toBeLessThanOrEqual(elevation.mean);
			expect(elevation.mean).toBeLessThanOrEqual(elevation.max);
		});
	});

	it('is deterministic for the same seed and parameters', async () => {
		const a = await buildWorld('same-terrain');
		const b = await buildWorld('same-terrain');
		expect(Array.from(a.fields.require(FIELD_HEIGHT).data)).toEqual(
			Array.from(b.fields.require(FIELD_HEIGHT).data)
		);
	});

	it('changes when a terrain parameter changes', async () => {
		const world = await buildWorld('params');
		const before = Array.from(world.fields.require(FIELD_HEIGHT).data);
		setStepParameter(world, 'height', 'ridgeWeight', 0.05);
		await runStale(world);
		expect(Array.from(world.fields.require(FIELD_HEIGHT).data)).not.toEqual(before);
	});
});

describe('height generator boundary', () => {
	it('crosses the boundary with plain values only', async () => {
		const landMask = new Float32Array(16 * 16);
		for (let i = 0; i < landMask.length; i++) landMask[i] = i % 3 === 0 ? 1 : 0;
		const input = {
			seed: 'boundary',
			extent: { minX: -10, minY: -10, maxX: 10, maxY: 10 },
			landMask,
			landMaskWidth: 16,
			landMaskHeight: 16,
			sites: Float64Array.from([-5, -5, 5, 5, 0, 3]),
			params: {
				resolution: 32,
				maxElevation: 1000,
				maxDepth: 2000,
				noiseScale: 5,
				octaves: 4,
				persistence: 0.5,
				lacunarity: 2,
				ridgeWeight: 0.5,
				coastFalloff: 3,
				shelfWidth: 3,
				reliefVariation: 0.7,
				reliefScale: 20,
				redistribution: 1.5,
				terraceStrength: 0.3,
				terraceSteps: 5,
				warpStrength: 2,
				warpScale: 15,
				tectonicInfluence: 0,
				mountainHeight: 0,
				trenchDepth: 0
			}
		};
		const direct = computeHeight(input);
		const viaGenerator = await inlineHeightGenerator.generate(input);
		expect(Array.from(viaGenerator.data)).toEqual(Array.from(direct.data));
		expect(viaGenerator.width).toBe(32);
		expect(viaGenerator.height).toBe(32);
		// Aggregates come back over the boundary as plain TypedArrays.
		expect(viaGenerator.regionMean).toHaveLength(3);
		for (let i = 0; i < 3; i++) {
			expect(viaGenerator.regionMin[i]!).toBeLessThanOrEqual(viaGenerator.regionMean[i]!);
			expect(viaGenerator.regionMean[i]!).toBeLessThanOrEqual(viaGenerator.regionMax[i]!);
		}
	});

	it('resamples a land mask of a different resolution', () => {
		const landMask = new Float32Array(8 * 8).fill(1);
		const output = computeHeight({
			seed: 'resample',
			extent: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
			landMask,
			landMaskWidth: 8,
			landMaskHeight: 8,
			sites: Float64Array.from([2, 2, 8, 8]),
			params: {
				resolution: 64,
				maxElevation: 1000,
				maxDepth: 2000,
				noiseScale: 5,
				octaves: 3,
				persistence: 0.5,
				lacunarity: 2,
				ridgeWeight: 0.5,
				coastFalloff: 3,
				shelfWidth: 3,
				reliefVariation: 0.7,
				reliefScale: 20,
				redistribution: 1.5,
				terraceStrength: 0.3,
				terraceSteps: 5,
				warpStrength: 2,
				warpScale: 15,
				tectonicInfluence: 0,
				mountainHeight: 0,
				trenchDepth: 0
			}
		});
		expect(output.data.length).toBe(64 * 64);
		// An all-land mask must never produce ocean.
		expect(output.min).toBeGreaterThanOrEqual(0);
	});

	it('does not detach the caller land mask buffer', async () => {
		const world = await buildWorld('detach');
		const mask = world.fields.require(FIELD_LAND_MASK);
		await runStep(world, 'height');
		expect(mask.data.length).toBeGreaterThan(0);
	});
});

describe('terrain pipeline invalidation', () => {
	it('dirties only what depends on the changed stage', async () => {
		const world = await buildWorld('invalidate');
		expect(artifactState(world, ARTIFACT_HEIGHT)).toBe('valid');

		setStepParameter(world, 'height', 'octaves', 3);
		expect(artifactState(world, ARTIFACT_REGIONS)).toBe('valid');
		expect(artifactState(world, ARTIFACT_LAND_MASK)).toBe('valid');
		expect(artifactState(world, ARTIFACT_HEIGHT)).toBe('dirty');

		await runStale(world);
		setStepParameter(world, 'landMask', 'seaLevel', 0.5);
		expect(artifactState(world, ARTIFACT_REGIONS)).toBe('valid');
		expect(artifactState(world, ARTIFACT_LAND_MASK)).toBe('dirty');
		expect(artifactState(world, ARTIFACT_HEIGHT)).toBe('dirty');
	});

	it('cascades all the way down from the control points', async () => {
		const world = await buildWorld('cascade');
		setStepParameter(world, 'controlPoints', 'count', 40);
		for (const artifact of [ARTIFACT_REGIONS, ARTIFACT_LAND_MASK, ARTIFACT_HEIGHT]) {
			expect(artifactState(world, artifact)).toBe('dirty');
		}
	});
});

describe('land overrides', () => {
	it('flips the region, stamps the mask and survives regeneration', async () => {
		const world = await buildWorld('override');
		const regions = world.graphs.require(GRAPH_REGIONS);
		// Pick an ocean region well inside the world so its cell is not a sliver.
		const target = regions.nodes().find((id) => regions.getNodeAttribute(id, 'land') !== true)!;
		expect(target).toBeDefined();

		const mask = world.fields.require(FIELD_LAND_MASK);
		const before = mask.data.reduce((sum, v) => sum + v, 0);

		recordEdit(world, {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId: target as `rg_${string}`,
			land: true
		});

		expect(regions.getNodeAttribute(target, 'land')).toBe(true);
		expect(regions.getNodeAttribute(target, 'landOverridden')).toBe(true);
		// The raster now agrees with the region.
		expect(mask.data.reduce((sum, v) => sum + v, 0)).toBeGreaterThan(before);

		// Re-running the stage replays the override rather than losing it.
		await runStep(world, 'landMask');
		expect(world.graphs.require(GRAPH_REGIONS).getNodeAttribute(target, 'land')).toBe(true);
		expect(world.fields.require(FIELD_LAND_MASK).data.reduce((s, v) => s + v, 0)).toBeGreaterThan(
			before
		);
	});

	it('makes the terrain follow the override', async () => {
		const world = await buildWorld('override-terrain');
		const regions = world.graphs.require(GRAPH_REGIONS);
		const target = regions.nodes().find((id) => regions.getNodeAttribute(id, 'land') !== true)!;
		const meanBefore = (regions.getNodeAttribute(target, 'elevation') as { mean: number }).mean;
		expect(meanBefore).toBeLessThanOrEqual(0);

		recordEdit(world, {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId: target as `rg_${string}`,
			land: true
		});
		await runStep(world, 'height');

		const meanAfter = (
			world.graphs.require(GRAPH_REGIONS).getNodeAttribute(target, 'elevation') as { mean: number }
		).mean;
		expect(meanAfter).toBeGreaterThan(meanBefore);
	});
});

/** The height kernel's input for a generated world, as the height stage builds it, with a given erosion and glaciation. */
function heightInputFor(world: World, erosion: number, glaciation = 0): HeightInput {
	const landMask = world.fields.require(FIELD_LAND_MASK);
	const tectonics = world.fields.get(FIELD_TECTONICS);
	const hotspots = world.fields.get(FIELD_HOTSPOT_RELIEF);
	const sutures = world.fields.get(FIELD_SUTURE_RELIEF);
	const regions = world.graphs.require(GRAPH_REGIONS);
	const ids = regions.nodes().slice().sort();
	const sites = new Float64Array(ids.length * 2);
	ids.forEach((id, k) => {
		const a = regions.getNodeAttributes(id) as {
			site?: [number, number];
			centroid: [number, number];
		};
		[sites[2 * k], sites[2 * k + 1]] = a.site ?? a.centroid;
	});
	return {
		seed: `${world.metadata.seed}::height`,
		extent: world.metadata.extent,
		landMask: landMask.data as Float32Array,
		landMaskWidth: landMask.width,
		landMaskHeight: landMask.height,
		params: { ...(world.pipeline.stepParams.height as HeightParams), erosion, glaciation },
		sites,
		routingSeed: hashString(`${world.metadata.seed}::flow::wander`)[0],
		...(tectonics
			? {
					tectonics: tectonics.data as Float32Array,
					tectonicsWidth: tectonics.width,
					tectonicsHeight: tectonics.height
				}
			: {}),
		...(hotspots && sutures
			? {
					hotspotRelief: hotspots.data as Float32Array,
					sutureRelief: sutures.data as Float32Array,
					intraplateWidth: hotspots.width,
					intraplateHeight: hotspots.height
				}
			: {})
	};
}

/** Water routed over a height field as the flow stage routes it. */
function flowOver(world: World, output: HeightOutput) {
	const land = world.fields.require(FIELD_LAND_MASK);
	return computeFlow({
		extent: world.metadata.extent,
		height: output.data,
		width: output.width,
		height_: output.height,
		landMask: resampleNearest(
			land.data as Float32Array,
			land.width,
			land.height,
			output.width,
			output.height
		),
		params: { fillEpsilon: 0.01, drainAtBorder: true, wander: 1 },
		geometry: gridGeometry(world.metadata.extent, output.width, output.height),
		seed: hashString(`${world.metadata.seed}::flow::wander`)[0]
	});
}

/** Share of river cells (≥ 20 draining cells, above 1000 m) lower than the ground two cells away on both sides. */
function riversInValleys(
	output: HeightOutput,
	flow: ReturnType<typeof computeFlow>
): { share: number; count: number } {
	const { width, height, data } = output;
	let inValley = 0;
	let count = 0;
	for (let row = 2; row < height - 2; row++) {
		for (let col = 2; col < width - 2; col++) {
			const i = row * width + col;
			const d = flow.direction[i]!;
			if (d === 0 || flow.accumulation[i]! < 20 || data[i]! <= 1000) continue;
			// Across the flow: its direction turned a quarter.
			const dr = DIRECTION_COL[d]!;
			const dc = -DIRECTION_ROW[d]!;
			const a = data[(row + 2 * dr) * width + col + 2 * dc]!;
			const b = data[(row - 2 * dr) * width + col - 2 * dc]!;
			count++;
			if (data[i]! < a && data[i]! < b) inValley++;
		}
	}
	return { share: inValley / Math.max(1, count), count };
}

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[sorted.length >> 1] ?? 0;
}

describe('erosion', () => {
	it('only wears land down, keeps it above the sea and leaves the sea floor alone', async () => {
		const world = await buildWorld('erosion-bounds');
		const before = computeHeight(heightInputFor(world, 0));
		const after = computeHeight(heightInputFor(world, 1));
		let lowered = 0;
		for (let i = 0; i < before.data.length; i++) {
			if (before.data[i]! > 0) {
				expect(after.data[i]!).toBeLessThanOrEqual(before.data[i]!);
				expect(after.data[i]!).toBeGreaterThan(0);
				if (after.data[i]! < before.data[i]!) lowered++;
			} else {
				expect(after.data[i]).toBe(before.data[i]);
			}
		}
		expect(lowered).toBeGreaterThan(100);
	});

	it('is today’s terrain at 0, and when the parameter is absent', async () => {
		const world = await buildWorld('erosion-off');
		const off = computeHeight(heightInputFor(world, 0));
		const absent = heightInputFor(world, 0);
		delete absent.params.erosion;
		expect(computeHeight(absent).data).toEqual(off.data);
		expect(world.fields.require(FIELD_HEIGHT).data).not.toEqual(off.data);
	});

	it('takes region statistics from the worn ground, the same on every run', async () => {
		const world = await buildWorld('erosion-stats');
		const input = heightInputFor(world, 1, 1);
		const output = computeHeight(input);
		expect(computeHeight(structuredClone(input)).data).toEqual(output.data);
		expect(Math.max(...output.regionMax)).toBe(output.max);
		expect(Math.min(...output.regionMin)).toBe(output.min);
		const regions = world.graphs.require(GRAPH_REGIONS);
		const ids = regions.nodes().slice().sort();
		ids.forEach((id, k) => {
			const { elevation } = regions.getNodeAttributes(id) as { elevation: { mean: number } };
			expect(elevation.mean).toBeCloseTo(output.regionMean[k]!, 3);
		});
	});
});

/** Erosion's spec measures on a world at its full resolution. */
async function erosionMeasures(seed: string, preset?: string) {
	const world = createWorld({
		seed,
		...(preset ? { extent: WORLD_PRESETS.find((p) => p.id === preset)!.extent } : {})
	});
	await runStale(world);
	const before = computeHeight(heightInputFor(world, 0));
	const after = computeHeight(heightInputFor(world, 1));
	const flowBefore = flowOver(world, before);
	const flowAfter = flowOver(world, after);
	const { width, height } = after;
	const wet: number[] = [];
	const dry: number[] = [];
	let plainWorst = 0;
	for (let row = 2; row < height - 2; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const h = before.data[i]!;
			if (h <= 0) continue;
			const lowered = h - after.data[i]!;
			if (h > 1000) {
				if (flowAfter.accumulation[i]! >= 50) wet.push(lowered);
				else if (flowAfter.accumulation[i]! === 1) dry.push(lowered);
			}
			if (h < 200 && col >= 2 && col < width - 2) {
				let top = 0;
				for (let dr = -2; dr <= 2; dr++) {
					for (let dc = -2; dc <= 2; dc++) top = Math.max(top, before.data[i + dr * width + dc]!);
				}
				if (top < 300) plainWorst = Math.max(plainWorst, lowered);
			}
		}
	}
	const valleys = {
		before: riversInValleys(before, flowBefore),
		after: riversInValleys(after, flowAfter)
	};
	const measures = {
		valleyRatio: median(wet) / Math.max(1e-6, median(dry)),
		wet: wet.length,
		dry: dry.length,
		riversBefore: valleys.before.share,
		riversAfter: valleys.after.share,
		rivers: valleys.after.count,
		plainWorst,
		peakBefore: before.max,
		peakAfter: after.max,
		maxElevation: (world.pipeline.stepParams.height as HeightParams).maxElevation
	};
	console.log(
		`erosion on ${preset ?? 'region'}: ${JSON.stringify(measures, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))}`
	);
	return measures;
}

function expectErosionScenarios(m: Awaited<ReturnType<typeof erosionMeasures>>): void {
	// Valleys are cut where water gathers.
	expect(m.wet).toBeGreaterThan(20);
	expect(m.valleyRatio).toBeGreaterThanOrEqual(3);
	// Rivers run in valleys.
	expect(m.rivers).toBeGreaterThan(20);
	expect(m.riversAfter).toBeGreaterThanOrEqual(0.8);
	expect(m.riversAfter).toBeGreaterThan(m.riversBefore);
	// Plains stay plains.
	expect(m.plainWorst).toBeLessThanOrEqual(30);
	// The highest peaks survive erosion.
	expect(m.peakAfter).toBeGreaterThanOrEqual(0.9 * m.peakBefore);
	expect(m.peakAfter).toBeLessThanOrEqual(m.maxElevation);
}

describe('erosion as the spec measures it', () => {
	it('cuts valleys and lays rivers in them on a region, sparing plains and summits', async () => {
		expectErosionScenarios(await erosionMeasures('erosion-region'));
	}, 120_000);

	it('does the same on a planet', async () => {
		expectErosionScenarios(await erosionMeasures('erosion-planet', 'planet'));
	}, 300_000);
});

/** A world at its full resolution: its ranges rise above the snowline. */
async function fullWorld(seed: string): Promise<World> {
	const world = createWorld({ seed });
	await runStale(world);
	return world;
}

describe('glaciation', () => {
	it('only wears land down, keeps it above the sea and leaves the sea floor alone', async () => {
		const world = await fullWorld('zoom-detail-range');
		const before = computeHeight(heightInputFor(world, 1, 0));
		const after = computeHeight(heightInputFor(world, 1, 1));
		let lowered = 0;
		for (let i = 0; i < before.data.length; i++) {
			if (before.data[i]! > 0) {
				expect(after.data[i]!).toBeLessThanOrEqual(before.data[i]!);
				expect(after.data[i]!).toBeGreaterThan(0);
				if (before.data[i]! < 200) expect(after.data[i]).toBe(before.data[i]);
				if (after.data[i]! < before.data[i]!) lowered++;
			} else {
				expect(after.data[i]).toBe(before.data[i]);
			}
		}
		expect(lowered).toBeGreaterThan(20);
	});

	it('is the rivers\u2019 terrain at 0 and when the parameter is absent', async () => {
		const world = await fullWorld('glaciation-off');
		const off = computeHeight(heightInputFor(world, 1, 0));
		const absent = heightInputFor(world, 1, 0);
		delete absent.params.glaciation;
		expect(computeHeight(absent).data).toEqual(off.data);
		expect(computeHeight(heightInputFor(world, 1, 1)).data).not.toEqual(off.data);
	});

	it('leaves a range that stays below the snowline as it was', async () => {
		// Peaks capped at 2000 m, under a snowline of 2800 m or more below 52\u00b0.
		const world = await buildWorld('glaciation-low', { maxElevation: 2000, baseRelief: 1200 });
		const extent = world.metadata.extent;
		expect(
			latitudeSnowline(Math.max(Math.abs(extent.minY), Math.abs(extent.maxY)))
		).toBeGreaterThan(1500);
		const input = (glaciation: number) => {
			const i = heightInputFor(world, 1, glaciation);
			// Keep the whole world below the snowline everywhere: a low ceiling.
			i.params.maxElevation = 1400;
			i.params.baseRelief = 1000;
			return i;
		};
		const off = computeHeight(input(0));
		expect(off.max).toBeLessThan(1500);
		expect(computeHeight(input(1)).data).toEqual(off.data);
	});

	it('takes region statistics from the glaciated ground', async () => {
		const world = await fullWorld('glaciation-stats');
		const output = computeHeight(heightInputFor(world, 1, 1));
		expect(Math.max(...output.regionMax)).toBe(output.max);
		expect(Math.min(...output.regionMin)).toBe(output.min);
	});
});

/** Glaciation's spec measures: a world with and without glaciers, and without any erosion. */
async function glacialMeasures(seed: string, preset?: string) {
	const build = async (params: Record<string, number>) => {
		const world = createWorld({
			seed,
			...(preset ? { extent: WORLD_PRESETS.find((p) => p.id === preset)!.extent } : {})
		});
		world.pipeline.stepParams.height = { ...world.pipeline.stepParams.height, ...params };
		await runStale(world);
		return world;
	};
	const on = await build({ glaciation: 1 });
	const off = await build({ glaciation: 0 });
	const raw = await build({ glaciation: 0, erosion: 0 });
	const h = on.fields.require(FIELD_HEIGHT);
	const before = off.fields.require(FIELD_HEIGHT).data;
	const accumulation = on.fields.require(FIELD_FLOW_ACCUMULATION).data;
	const lakeField = on.fields.require(FIELD_LAKES).data;
	const { width, height, extent } = h;
	const deepened: number[] = [];
	let plainChanged = 0;
	const lakesInBasins = new Set<number>();
	for (let i = 0; i < h.data.length; i++) {
		const lowered = before[i]! - h.data[i]!;
		if (before[i]! < 200 && lowered !== 0) plainChanged++;
		const lake = lakeField[i]!;
		if (lake >= 0 && lowered > 1) lakesInBasins.add(lake);
		const row = Math.floor(i / width);
		const snowline = latitudeSnowline(
			extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY)
		);
		if (accumulation[i]! >= 5 && before[i]! > snowline) deepened.push(lowered);
	}
	const lakes = (w: World) => w.graphs.get(GRAPH_LAKES)?.order ?? 0;
	const max = (a: ArrayLike<number>) => {
		let m = -Infinity;
		for (let i = 0; i < a.length; i++) m = Math.max(m, a[i]!);
		return m;
	};
	const measures = {
		deepening: median(deepened),
		glacialValleys: deepened.length,
		lakesOn: lakes(on),
		lakesOff: lakes(off),
		lakesInBasins: lakesInBasins.size,
		plainChanged,
		peakDrop: max(raw.fields.require(FIELD_HEIGHT).data) - max(h.data),
		maxElevation: (on.pipeline.stepParams.height as HeightParams).maxElevation
	};
	console.log(
		`glaciation on ${seed} ${preset ?? 'region'}: ${JSON.stringify(measures, (_k, v) => (typeof v === 'number' ? Math.round(v) : v))}`
	);
	return measures;
}

describe('glaciation as the spec measures it', () => {
	for (const [seed, preset] of [
		['zoom-detail-range'],
		['bench'],
		['terrain'],
		['bench', 'planet']
	] as [string, string?][]) {
		it(`deepens glaciated valleys and leaves lakes in their basins on ${seed}${preset ? ` (${preset})` : ''}`, async () => {
			const m = await glacialMeasures(seed, preset);
			// Valleys deepened where ice ran.
			expect(m.glacialValleys).toBeGreaterThan(5);
			expect(m.deepening).toBeGreaterThanOrEqual(200);
			// Lakes in and below glaciated ranges.
			expect(m.lakesOn).toBeGreaterThan(m.lakesOff);
			expect(m.lakesInBasins).toBeGreaterThanOrEqual(1);
			// Plains and summits are kept.
			expect(m.plainChanged).toBe(0);
			expect(m.peakDrop).toBeLessThanOrEqual(0.1 * m.maxElevation);
		}, 300_000);
	}
});

/**
 * The height input as the height stage builds it, intra-plate shapes
 * included, with erosion and glaciation off unless asked for, so what
 * hotspots and sutures add can be read off directly.
 */
function intraplateInput(
	world: World,
	params: Partial<HeightParams> = {},
	withShapes = true
): HeightInput {
	const input = heightInputFor(world, params.erosion ?? 0, params.glaciation ?? 0);
	expect(input.hotspotRelief).toBeDefined();
	const result: HeightInput = { ...input, params: { ...input.params, ...params } };
	if (!withShapes) {
		delete result.hotspotRelief;
		delete result.sutureRelief;
		delete result.intraplateWidth;
		delete result.intraplateHeight;
	}
	return result;
}

/** The intra-plate shapes and uplift on a height output's grid. */
function shapesOn(world: World, output: HeightOutput) {
	const on = (id: string) => {
		const f = world.fields.require(id);
		return resampleBilinear(f.data as Float32Array, f.width, f.height, output.width, output.height);
	};
	return {
		hot: on(FIELD_HOTSPOT_RELIEF),
		suture: on(FIELD_SUTURE_RELIEF),
		uplift: on(FIELD_TECTONICS)
	};
}

async function intraplateWorld(seed: string): Promise<World> {
	const world = createWorld({ seed });
	setStepParameter(world, 'hotspots', 'count', 10);
	await runStale(world);
	return world;
}

describe('intra-plate relief', () => {
	it('is today’s terrain at 0, when the parameters are absent, and at tectonic influence 0', async () => {
		const world = await intraplateWorld('intraplate-off');
		const plain = computeHeight(intraplateInput(world, {}, false)).data;
		expect(
			computeHeight(intraplateInput(world, { hotspotRelief: 0, ancientRelief: 0 })).data
		).toEqual(plain);
		const absent = intraplateInput(world);
		delete absent.params.hotspotRelief;
		delete absent.params.ancientRelief;
		expect(computeHeight(absent).data).toEqual(plain);
		expect(computeHeight(intraplateInput(world)).data).not.toEqual(plain);
		expect(computeHeight(intraplateInput(world, { tectonicInfluence: 0 })).data).toEqual(
			computeHeight(intraplateInput(world, { tectonicInfluence: 0 }, false)).data
		);
	});

	it('with volcanic islands off, only raises ground, keeps the coast, and keeps seamounts under the sea', async () => {
		const world = await intraplateWorld('intraplate-bounds');
		const off = computeHeight(intraplateInput(world, { hotspotIslands: false }, false));
		const on = computeHeight(intraplateInput(world, { hotspotIslands: false }));
		const { hot } = shapesOn(world, on);
		let seamounts = 0;
		for (let i = 0; i < on.data.length; i++) {
			expect(on.data[i]! > 0, `cell ${i}`).toBe(off.data[i]! > 0);
			expect(on.data[i]!).toBeGreaterThanOrEqual(off.data[i]!);
			if (off.data[i]! < 0) {
				expect(on.data[i]!).toBeLessThan(0);
				if (hot[i]! > 0.3 && off.data[i]! < -200) {
					expect(on.data[i]!).toBeGreaterThan(off.data[i]!);
					seamounts += 1;
				}
			}
		}
		expect(seamounts).toBeGreaterThan(0);
		// With erosion and glaciation as they run, the coast is still where it was.
		const worn = { erosion: 1, glaciation: 1, hotspotIslands: false };
		const wornOff = computeHeight(intraplateInput(world, worn, false));
		const wornOn = computeHeight(intraplateInput(world, worn));
		for (let i = 0; i < wornOn.data.length; i++) {
			expect(wornOn.data[i]! > 0).toBe(wornOff.data[i]! > 0);
		}
	});

	it('raises volcanoes on plains and old ranges across continents', async () => {
		const world = await intraplateWorld('intraplate-raise');
		const params = world.pipeline.stepParams.height as HeightParams;
		const off = computeHeight(intraplateInput(world, {}, false));
		const on = computeHeight(intraplateInput(world));
		const { hot, suture, uplift } = shapesOn(world, on);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const land = resampleNearest(
			mask.data as Float32Array,
			mask.width,
			mask.height,
			on.width,
			on.height
		);
		const grid = gridGeometry(world.metadata.extent, on.width, on.height);
		const coast = signedCoastDistance(land, {
			width: on.width,
			height: on.height,
			cellWidth: grid.cellWidth,
			cellHeight: grid.cellHeight,
			wrapX: grid.wrapX
		});
		const inland = params.coastFalloff;
		// A volcano at each hotspot on a plain, inland and away from active belts.
		let volcanoes = 0;
		for (let i = 0; i < on.data.length; i++) {
			if (hot[i]! < 0.97 || coast[i]! < inland || Math.abs(uplift[i]!) > 0.05) continue;
			expect(on.data[i]! - off.data[i]!, `cell ${i}`).toBeGreaterThanOrEqual(
				0.5 * params.hotspotRelief!
			);
			volcanoes += 1;
		}
		expect(volcanoes).toBeGreaterThan(0);
		// Old ranges along sutures: raised by a median of at least a third of their height.
		const raised: number[] = [];
		for (let i = 0; i < on.data.length; i++) {
			if (suture[i]! >= 0.9 && coast[i]! >= inland) raised.push(on.data[i]! - off.data[i]!);
		}
		raised.sort((a, b) => a - b);
		expect(raised.length).toBeGreaterThan(5);
		expect(raised[Math.floor(raised.length / 2)]!).toBeGreaterThanOrEqual(
			params.ancientRelief! / 3
		);
	});

	it('does not lift volcanoes or old ranges with the highest peaks', async () => {
		const world = await intraplateWorld('intraplate-peaks');
		const low = computeHeight(intraplateInput(world, { maxElevation: 7000 }));
		const high = computeHeight(intraplateInput(world, { maxElevation: 10000 }));
		const { hot, suture, uplift } = shapesOn(world, low);
		const changes: number[] = [];
		for (let i = 0; i < low.data.length; i++) {
			if (low.data[i]! <= 0 || uplift[i]! > 0.01) continue;
			if (hot[i]! < 0.5 && suture[i]! < 0.5) continue;
			changes.push(Math.abs(high.data[i]! - low.data[i]!) / Math.max(low.data[i]!, 1));
		}
		changes.sort((a, b) => a - b);
		expect(changes.length).toBeGreaterThan(5);
		expect(changes[Math.floor(changes.length / 2)]!).toBeLessThan(0.05);
	});
});

/** 4-connected components of the cells set in `cells`, wrapping east-west when the world does. */
function components(cells: Uint8Array, width: number, height: number, wrapX: boolean): number[][] {
	const seen = new Uint8Array(cells.length);
	const found: number[][] = [];
	for (let start = 0; start < cells.length; start++) {
		if (!cells[start] || seen[start]) continue;
		const component: number[] = [];
		const stack = [start];
		seen[start] = 1;
		while (stack.length > 0) {
			const i = stack.pop()!;
			component.push(i);
			const row = Math.floor(i / width);
			const col = i - row * width;
			for (const [dc, dr] of [
				[-1, 0],
				[1, 0],
				[0, -1],
				[0, 1]
			] as const) {
				let c = col + dc;
				const r = row + dr;
				if (r < 0 || r >= height) continue;
				if (c < 0 || c >= width) {
					if (!wrapX) continue;
					c = (c + width) % width;
				}
				const j = r * width + c;
				if (cells[j] && !seen[j]) {
					seen[j] = 1;
					stack.push(j);
				}
			}
		}
		found.push(component);
	}
	return found;
}

/** The land mask on a height output's grid. */
function maskOn(world: World, output: HeightOutput): Float32Array {
	const mask = world.fields.require(FIELD_LAND_MASK);
	return resampleNearest(
		mask.data as Float32Array,
		mask.width,
		mask.height,
		output.width,
		output.height
	);
}

describe('volcanic islands', () => {
	it('off, or absent, is the elevation it was, with no island', async () => {
		const world = await intraplateWorld('islands-off');
		const off = computeHeight(intraplateInput(world, { hotspotIslands: false }));
		const absent = intraplateInput(world);
		delete absent.params.hotspotIslands;
		const unset = computeHeight(absent);
		expect(unset.data).toEqual(off.data);
		expect(off.islands.every((v) => v === 0)).toBe(true);
		expect(unset.islands.every((v) => v === 0)).toBe(true);
		// On, it changes nothing where no hotspot stands.
		expect(computeHeight(intraplateInput(world, { hotspotRelief: 0 })).data).toEqual(
			computeHeight(intraplateInput(world, { hotspotRelief: 0, hotspotIslands: false })).data
		);
		expect(computeHeight(intraplateInput(world)).islands.some((v) => v === 1)).toBe(true);
	});

	it('raises a hotspot over a shallow sea into an island, and leaves one over a deep sea a seamount', async () => {
		const world = await intraplateWorld('islands-depth');
		const shallow = computeHeight(intraplateInput(world, { maxDepth: 1000 }));
		const deep = computeHeight(intraplateInput(world, { maxDepth: 11000 }));
		const { hot } = shapesOn(world, shallow);
		let islandCells = 0;
		for (let i = 0; i < shallow.data.length; i++) {
			if (!shallow.islands[i]) continue;
			islandCells += 1;
			expect(hot[i]!, `cell ${i}`).toBeGreaterThan(0);
			expect(shallow.data[i]!).toBeGreaterThan(0);
			// The same volcano, on a sea floor far deeper, stays under the sea.
			expect(deep.islands[i]).toBe(0);
			expect(deep.data[i]!, `cell ${i}`).toBeLessThan(0);
		}
		expect(islandCells).toBeGreaterThan(0);
	});

	it('makes the island nearest a hotspot the highest along its chain', async () => {
		const world = await intraplateWorld('islands-chain');
		const on = computeHeight(intraplateInput(world, { maxDepth: 1500 }));
		const grid = gridGeometry(world.metadata.extent, on.width, on.height);
		const { extent } = world.metadata;
		const lonOf = (i: number) =>
			extent.minX + (((i % on.width) + 0.5) / on.width) * (extent.maxX - extent.minX);
		const latOf = (i: number) =>
			extent.minY + ((Math.floor(i / on.width) + 0.5) / on.height) * (extent.maxY - extent.minY);
		const graph = world.graphs.require(GRAPH_HOTSPOTS);
		const hotspots = graph
			.nodes()
			.map((id) => (graph.getNodeAttributes(id) as unknown as HotspotAttributes).position);
		// Each island belongs to the chain of the hotspot nearest it.
		const chains = new Map<number, { gap: number; peak: number }[]>();
		for (const island of components(on.islands, on.width, on.height, grid.wrapX)) {
			let gap = Infinity;
			let owner = -1;
			let peak = -Infinity;
			for (const i of island) {
				peak = Math.max(peak, on.data[i]!);
				hotspots.forEach(([x, y], k) => {
					const d = arc(lonOf(i), latOf(i), x, y);
					if (d < gap) {
						gap = d;
						owner = k;
					}
				});
			}
			chains.set(owner, [...(chains.get(owner) ?? []), { gap, peak }]);
		}
		let chained = 0;
		for (const islands of chains.values()) {
			if (islands.length < 2) continue;
			chained += 1;
			islands.sort((a, b) => a.gap - b.gap);
			const highest = Math.max(...islands.map((island) => island.peak));
			expect(islands[0]!.peak).toBe(highest);
		}
		expect(chained).toBeGreaterThan(0);
	});

	it('gains land only within a hotspot’s relief, in islands of two cells or more', async () => {
		const world = await intraplateWorld('islands-gain');
		const off = computeHeight(intraplateInput(world, { hotspotIslands: false }));
		const on = computeHeight(intraplateInput(world));
		const { hot } = shapesOn(world, on);
		const mask = maskOn(world, on);
		let gained = 0;
		for (let i = 0; i < on.data.length; i++) {
			// The islands are exactly the land outside the mask.
			expect(on.islands[i], `cell ${i}`).toBe(on.data[i]! > 0 && mask[i]! < 0.5 ? 1 : 0);
			if (on.data[i]! > 0 && off.data[i]! <= 0) {
				gained += 1;
				expect(hot[i]!, `cell ${i}`).toBeGreaterThan(0);
			}
		}
		expect(gained).toBeGreaterThan(0);
		const grid = gridGeometry(world.metadata.extent, on.width, on.height);
		const islands = components(on.islands, on.width, on.height, grid.wrapX);
		expect(islands.length).toBeGreaterThan(0);
		for (const island of islands) expect(island.length).toBeGreaterThanOrEqual(2);
	});

	it('keeps every island above the sea through erosion and glaciation, and the mask’s land as land', async () => {
		const world = await intraplateWorld('islands-worn');
		const worn = computeHeight(intraplateInput(world, { erosion: 1, glaciation: 1 }));
		const wornOff = computeHeight(
			intraplateInput(world, { erosion: 1, glaciation: 1, hotspotIslands: false })
		);
		const raw = computeHeight(intraplateInput(world));
		expect(worn.islands).toEqual(raw.islands);
		const mask = maskOn(world, worn);
		let islandCells = 0;
		for (let i = 0; i < worn.data.length; i++) {
			if (worn.islands[i]) {
				islandCells += 1;
				expect(worn.data[i]!, `cell ${i}`).toBeGreaterThan(0);
			}
			if (mask[i]! >= 0.5) {
				expect(worn.data[i]!, `cell ${i}`).toBeGreaterThan(0);
				expect(wornOff.data[i]!, `cell ${i}`).toBeGreaterThan(0);
			}
		}
		expect(islandCells).toBeGreaterThan(0);
	});
});
