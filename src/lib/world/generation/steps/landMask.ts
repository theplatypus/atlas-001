import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	GRAPH_REGIONS
} from '../../model/types.js';
import type { ReadonlyWorld, WorldExtent } from '../../model/types.js';
import { extentHeight, extentWidth, spansGlobe } from '../../model/types.js';
import type { RegionAttributes } from './regions.js';
import { smoothstep, toUnit } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import { fieldDimensions, usableOctaves } from '../gridGeometry.js';
import { gaussianBlur } from '../vector/smooth.js';

const STEP_ID = 'landMask';

/** Width of the smoothing applied to the region outlines, in mask cells. */
const REGION_SMOOTHING = 1.5;
/** Size of the coast's own capes and bays, in mask cells. */
const COAST_DETAIL_CELLS = 5;
/** How far that detail can push the coast, against the region term's +-0.5. */
const COAST_DETAIL_AMPLITUDE = 0.3;
/** How far borders are bent, as a share of the spacing between regions. */
const BORDER_WARP = 0.6;

export interface LandMaskParams extends Record<string, unknown> {
	seaLevel: number;
	noiseScale: number;
	octaves: number;
	persistence: number;
	lacunarity: number;
	continentBias: number;
	resolution: number;
	/**
	 * How far the coast follows the regions, from 0 to 1.
	 *
	 * 1 draws it along region borders, so the regions - and the control points
	 * that make them - shape the land; 0 ignores them and draws it where the
	 * continent noise crosses sea level, which is how this stage used to work.
	 */
	regionInfluence: number;
	/**
	 * How far the coast departs from region borders, from 0 to 1: bends them
	 * into headlands and inlets and adds small capes and bays.
	 */
	coastRoughness: number;
}

export interface ContinentSampler {
	/** Continental elevation proxy in [0, 1]; compare against sea level. */
	(x: number, y: number): number;
}

/**
 * Continuous continent field: fBm plus a radial bias that pushes the world
 * edges below sea level, so continents do not run off the map.
 *
 * Domain warping would go here once the basic model reads well.
 */
export function createContinentSampler(
	noise: SurfaceNoise,
	extent: WorldExtent,
	params: LandMaskParams
): ContinentSampler {
	const centerX = (extent.minX + extent.maxX) / 2;
	const centerY = (extent.minY + extent.maxY) / 2;
	const halfWidth = extentWidth(extent) / 2 || 1;
	const halfHeight = extentHeight(extent) / 2 || 1;
	const frequency = 1 / Math.max(params.noiseScale, 1e-6);

	// A planet has no edge to push continents away from, so the radial bias only
	// applies to a bounded region.
	const bounded = !noise.spherical;

	return (x: number, y: number): number => {
		const raw = noise.fbm(x, y, {
			octaves: params.octaves,
			frequency,
			persistence: params.persistence,
			lacunarity: params.lacunarity
		});
		if (!bounded) return Math.max(0, toUnit(raw));
		const u = (x - centerX) / halfWidth;
		const v = (y - centerY) / halfHeight;
		// Normalized elliptical radius: 0 at the centre, 1 at the corners.
		const radius = Math.min(1, Math.hypot(u, v) / Math.SQRT2);
		const edge = smoothstep(0.3, 1, radius);
		return Math.max(0, toUnit(raw) - params.continentBias * edge);
	};
}

/**
 * Phase 4 - land and ocean.
 *
 * Each region is land or sea, decided by sampling the continent field at its
 * site; the mask is then drawn from those decisions, so the regions - and the
 * control points they come from - shape the land. Fewer control points make
 * chunkier continents, more make finer ones, and dragging one moves the coast.
 *
 * This is what the plan asked for and not what was first built: the mask used
 * to threshold the noise cell by cell and never looked at a region, so the
 * number and position of control points changed nothing about the world
 * beyond the overlay drawn on top of it.
 *
 * The coast is the smoothed outline of the land regions, with two things laid
 * over it: some of the continent noise itself, by the `regionInfluence`
 * parameter, and small-scale detail, so the shore has capes and bays of its
 * own instead of tracing region borders exactly.
 */
export const landMaskStep: GenerationStep<LandMaskParams> = {
	id: STEP_ID,
	label: 'Land mask',
	description: 'Splits the world into land and ocean from a continental noise field.',
	inputs: [ARTIFACT_REGIONS],
	outputs: [ARTIFACT_LAND_MASK],

	defaultParams: {
		seaLevel: 0.42,
		noiseScale: 22,
		octaves: 5,
		persistence: 0.5,
		lacunarity: 2,
		continentBias: 0.35,
		resolution: 256,
		regionInfluence: 0.85,
		coastRoughness: 0.5
	},

	paramSpecs: [
		{ key: 'seaLevel', label: 'Sea level', kind: 'number', min: 0, max: 1, step: 0.01 },
		{
			key: 'noiseScale',
			label: 'Noise scale',
			kind: 'number',
			min: 1,
			max: 200,
			step: 1,
			help: 'World units per noise feature; larger means bigger continents.'
		},
		{ key: 'octaves', label: 'Octaves', kind: 'number', min: 1, max: 10, step: 1 },
		{ key: 'persistence', label: 'Persistence', kind: 'number', min: 0.1, max: 0.9, step: 0.05 },
		{ key: 'lacunarity', label: 'Lacunarity', kind: 'number', min: 1.2, max: 4, step: 0.1 },
		{
			key: 'continentBias',
			label: 'Continent bias',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'Pushes the world edges towards ocean. No effect on a planet, which has no edge.'
		},
		{
			key: 'regionInfluence',
			label: 'Region influence',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'How far the coast follows region borders. At 1 the regions shape the land: fewer control points make chunkier continents, and dragging one reshapes the coast. At 0 the coast comes from the noise alone.'
		},
		{
			key: 'coastRoughness',
			label: 'Coast roughness',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'Bends region borders into headlands and inlets and adds small capes and bays, so the coast is not just the outline of the regions. 0 follows the borders exactly.'
		},
		{
			key: 'resolution',
			label: 'Mask resolution',
			kind: 'number',
			min: 32,
			max: 2048,
			step: 32,
			help: 'Cells along the longer axis; the other follows the world aspect ratio.'
		}
	],

	run(world, params, context): WorldPatch {
		const regions = world.graphs.get(GRAPH_REGIONS);
		if (!regions || regions.order === 0) {
			return {
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_LAND_MASK },
					{ kind: 'removeField', fieldId: FIELD_LAND_POTENTIAL }
				],
				counts: { land: 0, ocean: 0 }
			};
		}

		const extent = world.metadata.extent;
		const noise = createSurfaceNoise(context.rng.forStep(STEP_ID), extent);
		// Octaves finer than the raster can hold would only add aliasing.
		const maskDims = fieldDimensions(extent, params.resolution);
		const cellSize = Math.max(
			extentWidth(extent) / maskDims.width,
			extentHeight(extent) / maskDims.height
		);
		const octaves = usableOctaves(params.octaves, params.noiseScale, params.lacunarity, cellSize);
		const sample = createContinentSampler(noise, extent, { ...params, octaves });

		// --- region classification ---
		const graphChanges: GraphPatch[] = [];
		let land = 0;
		let ocean = 0;
		const landOf = new Map<string, boolean>();
		regions.forEachNode((regionId, rawAttributes) => {
			const attributes = rawAttributes as unknown as RegionAttributes;
			const [x, y] = attributes.site ?? attributes.centroid;
			const isLand = sample(x, y) > params.seaLevel;
			landOf.set(regionId, isLand);
			if (isLand) land += 1;
			else ocean += 1;
			graphChanges.push({
				kind: 'setNodeAttributes',
				graphId: GRAPH_REGIONS,
				nodeId: regionId,
				// landOverridden is cleared here; a manual override is replayed on
				// top of this by the pipeline.
				attributes: { land: isLand, landOverridden: false }
			});
		});

		// --- raster mask ---
		const dims = fieldDimensions(extent, params.resolution);
		const data = new Float32Array(dims.width * dims.height);
		// The value the mask thresholds, kept rather than thrown away: it says
		// not only which side of the coast a cell is on but how far, which is
		// what lets the coastline stage place the shore between cells.
		const potential = new Float32Array(dims.width * dims.height);
		const width = extentWidth(extent);
		const height = extentHeight(extent);
		const cells = dims.width * dims.height;

		// The continent noise, relative to sea level, scaled to about +-0.5.
		const relief = new Float32Array(cells);
		let reach = 0;
		for (let row = 0; row < dims.height; row++) {
			const y = extent.minY + ((row + 0.5) / dims.height) * height;
			for (let col = 0; col < dims.width; col++) {
				const x = extent.minX + ((col + 0.5) / dims.width) * width;
				const above = sample(x, y) - params.seaLevel;
				relief[row * dims.width + col] = above;
				reach = Math.max(reach, Math.abs(above));
			}
		}

		// Which region each cell is in, from the regions as drawn - curved
		// borders included - and whether that region is land. Smoothed so the
		// coast rounds the corners of the cells it follows.
		const wrapX = spansGlobe(extent);
		const owner = rasterizeRegions(world, regions, extent, dims.width, dims.height, wrapX);
		const roughness = Math.max(0, params.coastRoughness);

		// Region borders are straight or gently curved for long stretches, and a
		// coast traced along them looks surveyed. Each cell reads the region a
		// short, noisy distance away instead, which bends those borders into
		// headlands and inlets while keeping which regions are land.
		const spacing = Math.sqrt((width * height) / Math.max(regions.order, 1));
		const warpReach = roughness * BORDER_WARP * spacing;
		const warpParams = { octaves: 3, frequency: 1 / spacing, persistence: 0.5, lacunarity: 2 };
		const warpX = createSurfaceNoise(context.rng.forStep(`${STEP_ID}::warpX`), extent);
		const warpY = createSurfaceNoise(context.rng.forStep(`${STEP_ID}::warpY`), extent);
		const regionLand = new Float32Array(cells);
		for (let row = 0; row < dims.height; row++) {
			const y = extent.minY + ((row + 0.5) / dims.height) * height;
			for (let col = 0; col < dims.width; col++) {
				const i = row * dims.width + col;
				const x = extent.minX + ((col + 0.5) / dims.width) * width;
				let source = i;
				if (warpReach > 0) {
					const dx = warpReach * warpX.fbm(x, y, warpParams);
					const dy = warpReach * warpY.fbm(x, y, warpParams);
					let c = Math.round(col + (dx / width) * dims.width);
					const r = Math.min(
						dims.height - 1,
						Math.max(0, Math.round(row + (dy / height) * dims.height))
					);
					c = wrapX
						? ((c % dims.width) + dims.width) % dims.width
						: Math.min(dims.width - 1, Math.max(0, c));
					source = r * dims.width + c;
				}
				const id = owner[source];
				regionLand[i] = id === undefined ? (relief[source]! > 0 ? 1 : 0) : landOf.get(id) ? 1 : 0;
			}
		}
		const shaped = gaussianBlur(regionLand, dims.width, dims.height, REGION_SMOOTHING, wrapX);

		// Detail at a few cells' scale, so the coast has capes and bays of its
		// own instead of being only the outline of the regions.
		const detail = createSurfaceNoise(context.rng.forStep(`${STEP_ID}::coast`), extent);
		const detailParams = {
			octaves: 3,
			frequency: 1 / (COAST_DETAIL_CELLS * Math.max(width / dims.width, height / dims.height)),
			persistence: 0.5,
			lacunarity: 2
		};

		const influence = Math.min(Math.max(params.regionInfluence, 0), 1);
		for (let row = 0; row < dims.height; row++) {
			const y = extent.minY + ((row + 0.5) / dims.height) * height;
			for (let col = 0; col < dims.width; col++) {
				const i = row * dims.width + col;
				const x = extent.minX + ((col + 0.5) / dims.width) * width;
				const value =
					influence * (shaped[i]! - 0.5) +
					((1 - influence) * (0.5 * relief[i]!)) / Math.max(reach, 1e-9) +
					roughness * COAST_DETAIL_AMPLITUDE * detail.fbm(x, y, detailParams);
				potential[i] = value;
				data[i] = value > 0 ? 1 : 0;
			}
		}

		return {
			graphChanges,
			fieldChanges: [
				{
					kind: 'setField',
					fieldId: FIELD_LAND_MASK,
					width: dims.width,
					height: dims.height,
					extent,
					data
				},
				{
					kind: 'setField',
					fieldId: FIELD_LAND_POTENTIAL,
					width: dims.width,
					height: dims.height,
					extent,
					data: potential
				}
			],
			counts: { land, ocean },
			notes:
				octaves < params.octaves
					? [`${octaves} of ${params.octaves} octaves used; the rest are finer than a cell`]
					: []
		};
	}
};

/**
 * The region each cell centre falls in, by scanline over the region polygons.
 *
 * From the polygons rather than the nearest site, so the land follows the
 * regions as they are drawn, curved borders included. Rings run continuously
 * across the antimeridian on a planet, so columns are wrapped there.
 */
function rasterizeRegions(
	world: ReadonlyWorld,
	regions: NonNullable<ReturnType<ReadonlyWorld['graphs']['get']>>,
	extent: WorldExtent,
	width: number,
	height: number,
	wrapX: boolean
): Array<string | undefined> {
	const owner: Array<string | undefined> = new Array(width * height);
	const cellX = extentWidth(extent) / width;
	const cellY = extentHeight(extent) / height;
	regions.forEachNode((regionId, raw) => {
		const geometry = world.geometries.get((raw as unknown as RegionAttributes).geometryId);
		if (!geometry || geometry.type !== 'Polygon') return;
		const ring = geometry.coordinates[0]!;
		let minY = Infinity;
		let maxY = -Infinity;
		for (const [, y] of ring) {
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
		}
		const r0 = Math.max(0, Math.ceil((minY - extent.minY) / cellY - 0.5));
		const r1 = Math.min(height - 1, Math.floor((maxY - extent.minY) / cellY - 0.5));
		for (let row = r0; row <= r1; row++) {
			const y = extent.minY + (row + 0.5) * cellY;
			const xs: number[] = [];
			for (let k = 1; k < ring.length; k++) {
				const [ax, ay] = ring[k - 1]!;
				const [bx, by] = ring[k]!;
				if (ay > y !== by > y) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
			}
			xs.sort((a, b) => a - b);
			for (let k = 0; k + 1 < xs.length; k += 2) {
				const c0 = Math.ceil((xs[k]! - extent.minX) / cellX - 0.5);
				const c1 = Math.floor((xs[k + 1]! - extent.minX) / cellX - 0.5);
				for (let col = c0; col <= c1; col++) {
					const c = wrapX ? ((col % width) + width) % width : col;
					if (c < 0 || c >= width) continue;
					owner[row * width + c] = regionId;
				}
			}
		}
	});
	return owner;
}
