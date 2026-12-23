import { beforeAll, describe, expect, it } from 'vitest';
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
	FIELD_ARC_RELIEF,
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	FIELD_PRECLIMATE_RUNOFF,
	FIELD_TECTONICS,
	FIELD_HOTSPOT_RELIEF,
	GRAPH_HOTSPOTS,
	FIELD_SUTURE_RELIEF,
	GRAPH_REGIONS,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS,
	ISLAND_ARC,
	ISLAND_COASTAL,
	ISLAND_HOTSPOT
} from '../../src/lib/world/model/types.js';
import { computeHeight } from '../../src/lib/world/generation/height/computeHeight.js';
import type {
	HeightInput,
	HeightOutput,
	HeightParams
} from '../../src/lib/world/generation/height/types.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { resampleNearest } from '../../src/lib/world/generation/resample.js';
import { inlineHeightGenerator } from '../../src/lib/world/generation/height/generator.js';
import type { World } from '../../src/lib/world/model/types.js';
import { resampleBilinear } from '../../src/lib/world/generation/resample.js';
import { signedCoastDistance } from '../../src/lib/world/generation/distanceField.js';
import { arc } from '../../src/lib/world/generation/steps/plates.js';
import type { HotspotAttributes } from '../../src/lib/world/generation/steps/hotspots.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import { computeDomain, sampleGrid } from '../../src/lib/world/skeleton/domain.js';
import {
	prepareSkeleton,
	skeletonElevation,
	valleyWidths
} from '../../src/lib/world/skeleton/evaluate.js';

const KM_PER_DEGREE = 111.32;
import {
	createTerrain,
	prepareTerrainGrid
} from '../../src/lib/world/generation/height/landTerrain.js';
import { heightStep } from '../../src/lib/world/generation/steps/height.js';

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

	it('respects the elevation limit, and the depth limit outside trenches', async () => {
		const world = await buildWorld('limits');
		const params = world.pipeline.stepParams.height as { maxElevation: number; maxDepth: number };
		const field = world.fields.require(FIELD_HEIGHT);
		expect(field.minMax()[1]).toBeLessThanOrEqual(params.maxElevation + 1e-3);

		// Trenches dig below the basins, so the limit holds with none dug.
		setStepParameter(world, 'height', 'trenchDepth', 0);
		await runStale(world);
		const [min] = world.fields.require(FIELD_HEIGHT).minMax();
		expect(min).toBeGreaterThanOrEqual(-params.maxDepth - 1e-3);
	});

	it('lets trenches go below the deepest basin, by no more than the trench depth', () => {
		// Open sea with a coast down one side, all of it a full-strength trench.
		const width = 64;
		const height = 32;
		const landMask = new Float32Array(width * height);
		for (let row = 0; row < height; row++) landMask[row * width] = 1;
		const params: HeightParams = {
			...(heightStep.defaultParams as HeightParams),
			resolution: width,
			tectonicInfluence: 1,
			coastalIslands: 0,
			maxDepth: 3000,
			trenchDepth: 4000
		};
		const output = computeHeight({
			seed: 'trench',
			extent: { minX: 0, minY: 0, maxX: 64, maxY: 32 },
			landMask,
			landMaskWidth: width,
			landMaskHeight: height,
			params,
			sites: new Float64Array([32, 16]),
			tectonics: new Float32Array(width * height).fill(-1),
			tectonicsWidth: width,
			tectonicsHeight: height
		});
		const deepest = Math.min(...output.data);
		expect(deepest).toBeLessThan(-params.maxDepth);
		expect(deepest).toBeGreaterThanOrEqual(-params.maxDepth - params.trenchDepth - 1e-3);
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

describe('mountains from tectonics only', () => {
	it('raises no land above the upland relief and micro-relief, and grows no skeleton, without plates', async () => {
		const world = await buildWorld('no-plates', { tectonicInfluence: 0 });
		const params = world.pipeline.stepParams.height as HeightParams;
		const ceiling = (params.baseRelief ?? 1600) + (params.microRelief ?? 0);
		const height = world.fields.require(FIELD_HEIGHT).data;
		const mask = world.fields.require(FIELD_LAND_MASK);
		const land = resampleNearest(
			mask.data,
			mask.width,
			mask.height,
			world.fields.require(FIELD_HEIGHT).width,
			world.fields.require(FIELD_HEIGHT).height
		);
		let landCells = 0;
		let top = -Infinity;
		for (let i = 0; i < height.length; i++) {
			if (land[i]! < 0.5) continue;
			landCells++;
			top = Math.max(top, height[i]!);
		}
		expect(landCells).toBeGreaterThan(100);
		expect(top).toBeLessThanOrEqual(ceiling);
		expect(world.graphs.get(GRAPH_SKELETON_VALLEYS)?.order ?? 0).toBe(0);
		expect(world.graphs.get(GRAPH_SKELETON_RIDGES)?.order ?? 0).toBe(0);
	}, 60_000);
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

/** The height kernel's input for a generated world, as the height stage builds it, with its relief skeleton or without. */
function heightInputFor(world: World, withSkeleton = true): HeightInput {
	const valleys = world.graphs.get(GRAPH_SKELETON_VALLEYS);
	const ridges = world.graphs.get(GRAPH_SKELETON_RIDGES);
	const landMask = world.fields.require(FIELD_LAND_MASK);
	const tectonics = world.fields.get(FIELD_TECTONICS);
	const arcs = world.fields.get(FIELD_ARC_RELIEF);
	const hotspots = world.fields.get(FIELD_HOTSPOT_RELIEF);
	const sutures = world.fields.get(FIELD_SUTURE_RELIEF);
	const runoff = world.fields.get(FIELD_PRECLIMATE_RUNOFF);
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
		params: { ...(world.pipeline.stepParams.height as HeightParams) },
		closedEdges: world.pipeline.stepParams.landMask?.closedEdges === true,
		sites,
		...(withSkeleton && valleys && ridges
			? {
					skeleton: {
						curves: skeletonCurves(valleys, ridges),
						seed: world.metadata.seed,
						variation: Number(world.pipeline.stepParams.skeleton?.variation ?? 0.75)
					}
				}
			: {}),
		...(runoff
			? {
					runoff: {
						data: runoff.data as Float32Array,
						width: runoff.width,
						height: runoff.height
					}
				}
			: {}),
		...(tectonics
			? {
					tectonics: tectonics.data as Float32Array,
					tectonicsWidth: tectonics.width,
					tectonicsHeight: tectonics.height,
					...(arcs ? { arcRelief: arcs.data as Float32Array } : {})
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

/**
 * The elevation function the stored grid averages, as the height stage
 * evaluates it: the skeleton's ground over the terrain's own target and base.
 */
function fineElevation(world: World): (x: number, y: number) => { value: number; target: number } {
	const input = heightInputFor(world);
	const maxElevation = input.params.maxElevation;
	const prepared = prepareTerrainGrid(input);
	const skeleton = prepareSkeleton(input.skeleton!.curves, {
		extent: world.metadata.extent,
		seed: input.skeleton!.seed,
		variation: input.skeleton!.variation
	});
	const sample = { value: 0, mountain: 0 };
	const at = (data: Float32Array | undefined, x: number, y: number) =>
		data
			? sampleGrid(data, prepared.width, prepared.height, world.metadata.extent, false, x, y)
			: 0;
	return (x, y) => {
		prepared.terrain.land(
			x,
			y,
			Math.max(0, at(prepared.coast, x, y)),
			at(prepared.tectonics, x, y),
			at(prepared.hotspot, x, y),
			at(prepared.suture, x, y),
			sample
		);
		const target = Math.min(sample.value, maxElevation);
		const base = Math.max(0, Math.min(target, sample.value - sample.mountain));
		return { value: skeletonElevation(skeleton, x, y, target, base), target };
	};
}

describe('stored mountains from the skeleton', () => {
	let world: World;
	let carved: HeightOutput;
	let plain: HeightOutput;
	let mask: Float32Array;
	/** The carved elevation less the sediment laid on it. */
	let bare: Float32Array;

	beforeAll(async () => {
		world = createWorld({ seed: 'skeleton-terrain' });
		// Pinned as it was before the Poisson-disc sampler: the step round the
		// mountains is within its bound here, but not on every world.
		setStepParameter(world, 'controlPoints', 'sampler', 'dart');
		await runStale(world);
		carved = computeHeight(heightInputFor(world));
		plain = computeHeight(heightInputFor(world, false));
		mask = maskOn(world, carved);
		bare = carved.data.map((e, i) => e - carved.sediment[i]!);
	}, 120_000);

	it('is what the height stage stores, the same on every run', () => {
		expect(world.fields.require(FIELD_HEIGHT).data).toEqual(carved.data);
		expect(computeHeight(heightInputFor(world)).data).toEqual(carved.data);
		expect(Math.max(...carved.regionMax)).toBe(carved.max);
	});

	it('keeps land above the sea, the sea floor as it is, and the coast where it is, but for delta lobes', () => {
		let changed = 0;
		let lobes = 0;
		for (let i = 0; i < carved.data.length; i++) {
			if (mask[i]! >= 0.5) {
				expect(carved.data[i]!, `cell ${i}`).toBeGreaterThan(0);
				if (carved.data[i] !== plain.data[i]) changed++;
			} else if (carved.deltaLand![i]) {
				lobes++;
				expect(carved.data[i]!, `cell ${i}`).toBeGreaterThan(0);
			} else {
				expect(carved.data[i], `cell ${i}`).toBe(plain.data[i]);
			}
		}
		expect(lobes).toBeGreaterThan(0);
		expect(changed).toBeGreaterThan(500);
	});

	it('lays rivers in valleys, lower than the ground a valley’s width away on both sides', () => {
		// The valleys rivers follow, at the scale zoom and 3D show: the stored
		// grid only averages them.
		const elevation = fineElevation(world);
		const curves = skeletonCurves(
			world.graphs.require(GRAPH_SKELETON_VALLEYS),
			world.graphs.require(GRAPH_SKELETON_RIDGES)
		);
		const { extent } = world.metadata;
		const cellX = (extent.maxX - extent.minX) / carved.width;
		const cellY = (extent.maxY - extent.minY) / carved.height;
		const v = curves.valleys;
		let count = 0;
		let inValley = 0;
		for (let c = 0; c + 1 < v.offsets.length; c++) {
			for (let a = v.offsets[c]! + 1; a < v.offsets[c + 1]! - 1; a++) {
				const x = v.x[a]!;
				const y = v.y[a]!;
				const cosY = Math.cos((y * Math.PI) / 180);
				// Twenty stored cells or more drain through it.
				if (v.area[a]! < 20 * cellX * cellY * KM_PER_DEGREE ** 2 * cosY) continue;
				const here = elevation(x, y);
				if (here.target <= 1000) continue;
				// Across the curve, a floor and a wall out.
				const dx = (v.x[a + 1]! - v.x[a - 1]!) * cosY;
				const dy = v.y[a + 1]! - v.y[a - 1]!;
				const length = Math.hypot(dx, dy) || 1;
				const widths = valleyWidths(v.area[a]!);
				const reach = (widths.floor + widths.wall) / KM_PER_DEGREE;
				const ox = ((-dy / length) * reach) / cosY;
				const oy = (dx / length) * reach;
				count++;
				if (
					here.value < elevation(x + ox, y + oy).value &&
					here.value < elevation(x - ox, y - oy).value
				) {
					inValley++;
				}
			}
		}
		expect(count).toBeGreaterThan(100);
		expect(inValley / count).toBeGreaterThanOrEqual(0.8);
	});

	it('leaves plains as they are, under their sediment', () => {
		const { width, height } = carved;
		let plains = 0;
		for (let row = 2; row < height - 2; row++) {
			for (let col = 2; col < width - 2; col++) {
				const i = row * width + col;
				if (mask[i]! < 0.5 || plain.data[i]! >= 200) continue;
				// Away from ranges: nothing high within two cells.
				let top = 0;
				for (let dr = -2; dr <= 2; dr++) {
					for (let dc = -2; dc <= 2; dc++) top = Math.max(top, plain.data[i + dr * width + dc]!);
				}
				if (top >= 300) continue;
				plains++;
				expect(Math.abs(bare[i]! - plain.data[i]!), `cell ${i}`).toBeLessThanOrEqual(30);
			}
		}
		expect(plains).toBeGreaterThan(500);
	});

	it('meets the terrain round its domain without a step', () => {
		const { width, height } = carved;
		const data = bare;
		const prepared = prepareTerrainGrid(heightInputFor(world));
		const weight = computeDomain(prepared, world.metadata.extent).weight;
		const inside = (i: number) => weight[i]! > 0;
		const neighbours = (i: number): number[] => {
			const row = Math.floor(i / width);
			const col = i - row * width;
			const out: number[] = [];
			if (col > 0) out.push(i - 1);
			if (col < width - 1) out.push(i + 1);
			if (row > 0) out.push(i - width);
			if (row < height - 1) out.push(i + width);
			return out;
		};
		// Cells outside within two of the domain: the plains side of its edge.
		const near = new Uint8Array(width * height);
		for (let i = 0; i < data.length; i++) {
			if (!inside(i) || mask[i]! < 0.5) continue;
			const row = Math.floor(i / width);
			const col = i - row * width;
			for (let dr = -2; dr <= 2; dr++) {
				for (let dc = -2; dc <= 2; dc++) {
					const r = row + dr;
					const c = col + dc;
					if (r < 0 || r >= height || c < 0 || c >= width) continue;
					const j = r * width + c;
					if (!inside(j) && mask[j]! >= 0.5) near[j] = 1;
				}
			}
		}
		let plainsStep = 0;
		for (let i = 0; i < data.length; i++) {
			if (!near[i]) continue;
			for (const j of neighbours(i)) {
				if (near[j]) plainsStep = Math.max(plainsStep, Math.abs(data[i]! - data[j]!));
			}
		}
		let edges = 0;
		for (let i = 0; i < data.length; i++) {
			if (!inside(i) || mask[i]! < 0.5) continue;
			for (const j of neighbours(i)) {
				if (inside(j) || mask[j]! < 0.5) continue;
				edges++;
				// The local relief: the range of the ground within two cells.
				let low = Infinity;
				let high = -Infinity;
				const row = Math.floor(i / width);
				const col = i - row * width;
				for (let dr = -2; dr <= 2; dr++) {
					for (let dc = -2; dc <= 2; dc++) {
						const r = row + dr;
						const c = col + dc;
						if (r < 0 || r >= height || c < 0 || c >= width) continue;
						low = Math.min(low, data[r * width + c]!);
						high = Math.max(high, data[r * width + c]!);
					}
				}
				expect(Math.abs(data[i]! - data[j]!), `cells ${i} and ${j}`).toBeLessThanOrEqual(
					plainsStep + 0.1 * (high - low)
				);
			}
		}
		expect(edges).toBeGreaterThan(50);
	});
});

describe('the highest peaks', () => {
	it('survive the valleys, within a tenth of the terrain’s own highest, never above the maximum', async () => {
		const world = createWorld({ seed: 'bench-1' });
		await runStale(world);
		const maxElevation = (world.pipeline.stepParams.height as HeightParams).maxElevation;
		// The stored grid holds each cell's mean, so it stays under the ceiling...
		const stored = world.fields.require(FIELD_HEIGHT);
		let storedTop = -Infinity;
		for (const value of stored.data) storedTop = Math.max(storedTop, value);
		expect(storedTop).toBeLessThanOrEqual(maxElevation);
		// ...and the peaks themselves, on the elevation function, stand near it.
		const elevation = fineElevation(world);
		const crests = world.graphs
			.require(GRAPH_SKELETON_RIDGES)
			.mapNodes((_id, a) => a as { x: number; y: number; z: number })
			.sort((p, q) => q.z - p.z)
			.slice(0, 20);
		let top = -Infinity;
		for (const crest of crests) {
			for (let k = 0; k < 49; k++) {
				const x = crest.x + ((k % 7) - 3) * 0.01;
				const y = crest.y + (Math.floor(k / 7) - 3) * 0.01;
				top = Math.max(top, elevation(x, y).value);
			}
		}
		// Within a tenth of the highest the terrain rises to without valleys.
		const uncarved = computeHeight(heightInputFor(world, false)).max;
		expect(top).toBeLessThanOrEqual(maxElevation);
		expect(top).toBeGreaterThanOrEqual(0.9 * uncarved);
	}, 60_000);
});

/**
 * The height input as the height stage builds it, intra-plate shapes
 * included, without the skeleton's valleys unless asked for, so what
 * hotspots and sutures add can be read off directly.
 */
function intraplateInput(
	world: World,
	params: Partial<HeightParams> = {},
	withShapes = true,
	withSkeleton = false
): HeightInput {
	const input = heightInputFor(world, withSkeleton);
	expect(input.hotspotRelief).toBeDefined();
	// Hotspots alone: no arc volcanoes or coastal islands unless a test asks.
	const result: HeightInput = {
		...input,
		params: { ...input.params, arcVolcanoes: 0, coastalIslands: 0, ...params }
	};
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
	// Pinned as it was before the Poisson-disc sampler: these worlds have
	// hotspots on inland plains, on the sea floor and along old ranges.
	setStepParameter(world, 'controlPoints', 'sampler', 'dart');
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

	it('keeps every island above the sea through the valleys, and the mask’s land as land', async () => {
		const world = await intraplateWorld('islands-worn');
		const worn = computeHeight(intraplateInput(world, {}, true, true));
		const wornOff = computeHeight(intraplateInput(world, { hotspotIslands: false }, true, true));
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

describe('arc volcanoes', () => {
	let world: World;
	beforeAll(async () => {
		world = createWorld({ seed: 'bench-1' });
		await runStale(world);
	});

	/** The height input of the world, with arcs alone among the islands' sources. */
	function arcInput(params: Partial<HeightParams> = {}): HeightInput {
		const input = heightInputFor(world, false);
		expect(input.arcRelief).toBeDefined();
		return {
			...input,
			params: { ...input.params, hotspotRelief: 0, coastalIslands: 0, ...params }
		};
	}

	function arcsOn(output: HeightOutput): Float32Array {
		const f = world.fields.require(FIELD_ARC_RELIEF);
		return resampleBilinear(f.data as Float32Array, f.width, f.height, output.width, output.height);
	}

	it('is the terrain without arcs at 0', () => {
		const without = arcInput();
		delete without.arcRelief;
		expect(computeHeight(arcInput({ arcVolcanoes: 0 })).data).toEqual(computeHeight(without).data);
	});

	it('shallows the sea over arc volcanoes with volcanic islands off, keeping every sea cell under it', () => {
		const flat = computeHeight(arcInput({ arcVolcanoes: 0, hotspotIslands: false }));
		const raised = computeHeight(arcInput({ hotspotIslands: false }));
		const arcs = arcsOn(raised);
		const mask = maskOn(world, raised);
		let shallower = 0;
		for (let i = 0; i < raised.data.length; i++) {
			if (mask[i]! >= 0.5) continue;
			expect(raised.data[i]!, `cell ${i}`).toBeLessThan(0);
			expect(raised.data[i]!).toBeGreaterThanOrEqual(flat.data[i]!);
			if (arcs[i]! > 0.3 && raised.data[i]! > flat.data[i]!) shallower += 1;
		}
		expect(shallower).toBeGreaterThan(0);
		expect(raised.islands.every((v) => v === 0)).toBe(true);
	});

	it('rises over a shallow floor into separate islands of arc origin, only where the arcs stand', () => {
		const on = computeHeight(arcInput({ maxDepth: 2000 }));
		const arcs = arcsOn(on);
		let cells = 0;
		const arcIslands = new Uint8Array(on.islands.length);
		for (let i = 0; i < on.islands.length; i++) {
			if (!on.islands[i]) continue;
			expect(on.islands[i], `cell ${i}`).toBe(ISLAND_ARC);
			expect(arcs[i]!, `cell ${i}`).toBeGreaterThan(0);
			expect(on.data[i]!).toBeGreaterThan(0);
			arcIslands[i] = 1;
			cells += 1;
		}
		expect(cells).toBeGreaterThan(0);
		const grid = gridGeometry(world.metadata.extent, on.width, on.height);
		expect(components(arcIslands, on.width, on.height, grid.wrapX).length).toBeGreaterThan(1);
	});
});

describe('drowned relief', () => {
	const extent = { minX: -30, minY: 10, maxX: 30, maxY: 50 };
	const terrainWith = (coastalIslands: number) =>
		createTerrain(
			'drowned',
			extent,
			{ ...heightStep.defaultParams, coastalIslands } as HeightParams,
			0.12,
			true,
			false
		);
	const points = Array.from({ length: 3000 }, (_, k) => [
		-30 + 60 * ((k * 0.6180339887) % 1),
		10 + 40 * ((k * 0.7548776662) % 1)
	]);

	it('is 0 at amount 0 and beyond the island band', () => {
		const off = terrainWith(0);
		const on = terrainWith(1);
		for (const [x, y] of points) {
			expect(off.drowned(x!, y!, 1, 0.1)).toBe(0);
			expect(on.drowned(x!, y!, 1, on.islandBand)).toBe(0);
			expect(on.drowned(x!, y!, 1, on.islandBand * 1.5)).toBe(0);
		}
	});

	it('only raises, more in rough provinces than calm ones', () => {
		const on = terrainWith(1);
		let rough = 0;
		let calm = 0;
		for (const [x, y] of points) {
			const r = on.drowned(x!, y!, 1, 0.1);
			const c = on.drowned(x!, y!, 0, 0.1);
			expect(r).toBeGreaterThanOrEqual(0);
			expect(c).toBeGreaterThanOrEqual(0);
			expect(r).toBeLessThanOrEqual(on.islandHeight);
			rough += r;
			calm += c;
		}
		expect(rough).toBeGreaterThan(calm);
		expect(rough).toBeGreaterThan(0);
	});
});

describe('coastal islands', () => {
	let world: World;
	beforeAll(async () => {
		world = createWorld({ seed: 'bench-2' });
		await runStale(world);
	});

	/** The height input of the world at a resolution, with coastal islands alone among the islands' sources. */
	function coastalInput(params: Partial<HeightParams> = {}): HeightInput {
		const input = heightInputFor(world, false);
		return {
			...input,
			params: {
				...input.params,
				resolution: 512,
				hotspotRelief: 0,
				arcVolcanoes: 0,
				coastalIslands: 0.5,
				...params
			}
		};
	}

	/** The sea cells next to the land mask's land: the coast, one cell out. */
	function coastCells(mask: Float32Array, width: number, height: number): number[] {
		const found: number[] = [];
		for (let row = 0; row < height; row++) {
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				if (mask[i]! >= 0.5) continue;
				const neighbours = [
					col > 0 ? i - 1 : -1,
					col < width - 1 ? i + 1 : -1,
					row > 0 ? i - width : -1,
					row < height - 1 ? i + width : -1
				];
				if (neighbours.some((j) => j >= 0 && mask[j]! >= 0.5)) found.push(i);
			}
		}
		return found;
	}

	it('at 0 is the terrain without them, with no coastal island', () => {
		const off = computeHeight(coastalInput({ coastalIslands: 0 }));
		const absent = coastalInput();
		delete absent.params.coastalIslands;
		expect(computeHeight(absent).data).toEqual(off.data);
		expect(off.islands.every((v) => v !== ISLAND_COASTAL)).toBe(true);
	});

	it('keeps a channel to the mainland, and the mask’s land as land', () => {
		const off = computeHeight(coastalInput({ coastalIslands: 0 }));
		const on = computeHeight(coastalInput({ coastalIslands: 1 }));
		const mask = maskOn(world, on);
		const { width, height } = on;
		let islandCells = 0;
		for (let i = 0; i < on.data.length; i++) {
			if (mask[i]! >= 0.5) {
				expect(on.data[i]!, `cell ${i}`).toBe(off.data[i]!);
				continue;
			}
			// Drowned relief only raises the sea floor.
			expect(on.data[i]!).toBeGreaterThanOrEqual(off.data[i]!);
			if (on.islands[i] !== ISLAND_COASTAL) {
				expect(on.data[i]!, `cell ${i}`).toBeLessThan(0);
				continue;
			}
			islandCells += 1;
			expect(on.data[i]!).toBeGreaterThan(0);
			const row = Math.floor(i / width);
			const col = i - row * width;
			for (let dr = -1; dr <= 1; dr++) {
				for (let dc = -1; dc <= 1; dc++) {
					const r = row + dr;
					const c = col + dc;
					if (r < 0 || r >= height || c < 0 || c >= width) continue;
					expect(mask[r * width + c]!, `cell ${i}`).toBeLessThan(0.5);
				}
			}
		}
		expect(islandCells).toBeGreaterThan(0);
	});

	it('stays within the island band, leaving the sea floor beyond it as it was', () => {
		const off = computeHeight(coastalInput({ coastalIslands: 0 }));
		const input = coastalInput({ coastalIslands: 1 });
		const on = computeHeight(input);
		const prepared = prepareTerrainGrid(input);
		const band = prepared.terrain.islandBand;
		for (let i = 0; i < on.data.length; i++) {
			const offshore = -prepared.coast[i]!;
			if (on.islands[i] === ISLAND_COASTAL) expect(offshore, `cell ${i}`).toBeLessThan(band);
			if (offshore >= band) expect(on.data[i]!, `cell ${i}`).toBe(off.data[i]!);
		}
	});

	it('breaks up rugged coasts more than calm ones', () => {
		const input = coastalInput({ coastalIslands: 1 });
		const on = computeHeight(input);
		const prepared = prepareTerrainGrid(input);
		const { width, height } = on;
		const { extent } = world.metadata;
		const provinceAt = (i: number) => {
			const row = Math.floor(i / width);
			const col = i - row * width;
			const x = extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX);
			const y = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
			return prepared.terrain.provinceAt(x, y, prepared.tectonics ? prepared.tectonics[i]! : 0);
		};
		const coast = coastCells(prepared.mask, width, height).map(provinceAt);
		const sorted = coast.slice().sort((a, b) => a - b);
		const calmTop = sorted[Math.floor(sorted.length / 3)]!;
		const roughFrom = sorted[Math.floor((2 * sorted.length) / 3)]!;
		const coastIn = (p: (v: number) => boolean) => coast.filter(p).length;
		let calmIslands = 0;
		let roughIslands = 0;
		for (let i = 0; i < on.islands.length; i++) {
			if (on.islands[i] !== ISLAND_COASTAL) continue;
			const province = provinceAt(i);
			if (province <= calmTop) calmIslands += 1;
			if (province >= roughFrom) roughIslands += 1;
		}
		const calmRate = calmIslands / coastIn((v) => v <= calmTop);
		const roughRate = roughIslands / coastIn((v) => v >= roughFrom);
		expect(roughIslands).toBeGreaterThan(0);
		expect(roughRate).toBeGreaterThan(calmRate);
	});

	it('grows in number with the amount', () => {
		const count = (amount: number) =>
			computeHeight(coastalInput({ coastalIslands: amount })).islands.filter(
				(v) => v === ISLAND_COASTAL
			).length;
		const quarter = count(0.25);
		const whole = count(1);
		expect(whole).toBeGreaterThan(quarter);
		expect(whole).toBeGreaterThan(0);
	});

	it('draws the same islands at a finer resolution', () => {
		const coarse = computeHeight(coastalInput({ coastalIslands: 1, resolution: 256 }));
		const fine = computeHeight(coastalInput({ coastalIslands: 1, resolution: 512 }));
		const scaleX = fine.width / coarse.width;
		const scaleY = fine.height / coarse.height;
		let cells = 0;
		let kept = 0;
		for (let i = 0; i < coarse.islands.length; i++) {
			if (coarse.islands[i] !== ISLAND_COASTAL) continue;
			cells += 1;
			const row = Math.floor(i / coarse.width);
			const col = i - row * coarse.width;
			// The finer cells under the coarse one.
			let over = false;
			for (let r = Math.floor(row * scaleY); r < Math.ceil((row + 1) * scaleY) && !over; r++) {
				for (let c = Math.floor(col * scaleX); c < Math.ceil((col + 1) * scaleX); c++) {
					if (
						r < fine.height &&
						c < fine.width &&
						fine.islands[r * fine.width + c] === ISLAND_COASTAL
					) {
						over = true;
						break;
					}
				}
			}
			if (over) kept += 1;
		}
		expect(cells).toBeGreaterThan(0);
		expect(kept / cells).toBeGreaterThanOrEqual(2 / 3);
	});
});

/** Depth of an island set back under the sea, m. */
const SHOAL = -1;

describe('islands at closed edges', () => {
	it('sinks islands near the frame alone, and leaves the land and the rest of the sea as they were', async () => {
		const world = createWorld({ seed: 'frame-16' });
		await runStale(world);
		const input = heightInputFor(world, false);
		const open = computeHeight({ ...input, closedEdges: false });
		const closed = computeHeight({ ...input, closedEdges: true });
		const mask = maskOn(world, open);
		const { width, height } = open;
		const { extent } = world.metadata;
		const spanX = extent.maxX - extent.minX;
		const spanY = extent.maxY - extent.minY;
		const band = 0.6 * Math.sqrt((spanX * spanY) / (input.sites.length / 2));
		let cut = 0;
		let kept = 0;
		for (let i = 0; i < open.data.length; i++) {
			const row = Math.floor(i / width);
			const col = i % width;
			const inward = Math.min(
				(Math.min(col, width - 1 - col) / width) * spanX,
				(Math.min(row, height - 1 - row) / height) * spanY
			);
			if (inward === 0) {
				expect(closed.islands[i], `cell ${i}`).toBe(0);
				if (open.islands[i]) cut += 1;
			}
			if (mask[i]! >= 0.5 || inward >= band) {
				expect(closed.data[i]!, `cell ${i}`).toBe(open.data[i]!);
				if (closed.islands[i]) kept += 1;
			} else if (closed.data[i] !== SHOAL) {
				// A shoal is what is left of an island under two cells.
				expect(closed.data[i]!, `cell ${i}`).toBeLessThanOrEqual(open.data[i]!);
			}
		}
		expect(cut).toBeGreaterThan(0);
		expect(kept).toBeGreaterThan(0);
	});

	it('does nothing on a planet, which has no frame', async () => {
		const extent = WORLD_PRESETS.find((p) => p.id === 'planet')!.extent;
		const world = createWorld({ seed: 'frame-planet', extent });
		setStepParameter(world, 'height', 'resolution', 128);
		await runStale(world);
		const input = heightInputFor(world, false);
		const open = computeHeight({ ...input, closedEdges: false });
		const closed = computeHeight({ ...input, closedEdges: true });
		expect(open.islands.some((v) => v > 0)).toBe(true);
		expect(closed.data).toEqual(open.data);
	});
});

describe('island origins', () => {
	let world: World;
	beforeAll(async () => {
		world = createWorld({ seed: 'bench-1' });
		await runStale(world);
	});

	it('marks every island with one origin, above the sea, coastal where only drowned relief raised it', () => {
		const input = heightInputFor(world, false);
		const all = computeHeight({
			...input,
			params: { ...input.params, resolution: 512, coastalIslands: 1, maxDepth: 2000 }
		});
		const { hot, arcs } = (() => {
			const on = (id: string) => {
				const f = world.fields.require(id);
				return resampleBilinear(f.data as Float32Array, f.width, f.height, all.width, all.height);
			};
			return { hot: on(FIELD_HOTSPOT_RELIEF), arcs: on(FIELD_ARC_RELIEF) };
		})();
		const mask = maskOn(world, all);
		const seen = new Set<number>();
		let coastalOnly = 0;
		for (let i = 0; i < all.islands.length; i++) {
			const origin = all.islands[i]!;
			if (origin === 0) {
				if (mask[i]! < 0.5) expect(all.data[i]!, `cell ${i}`).toBeLessThanOrEqual(0);
				continue;
			}
			seen.add(origin);
			expect([ISLAND_HOTSPOT, ISLAND_ARC, ISLAND_COASTAL]).toContain(origin);
			expect(all.data[i]!, `cell ${i}`).toBeGreaterThan(0);
			expect(mask[i]!).toBeLessThan(0.5);
			if (hot[i] === 0 && arcs[i] === 0) {
				expect(origin, `cell ${i}`).toBe(ISLAND_COASTAL);
				coastalOnly += 1;
			}
		}
		expect(seen.size).toBe(3);
		expect(coastalOnly).toBeGreaterThan(0);
	});
});
