import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	GRAPH_REGIONS
} from '../../model/types.js';
import type { WorldExtent } from '../../model/types.js';
import { extentHeight, extentWidth } from '../../model/types.js';
import type { RegionAttributes } from './regions.js';
import { smoothstep, toUnit } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import { fieldDimensions, usableOctaves } from '../gridGeometry.js';

const STEP_ID = 'landMask';

export interface LandMaskParams extends Record<string, unknown> {
	seaLevel: number;
	noiseScale: number;
	octaves: number;
	persistence: number;
	lacunarity: number;
	continentBias: number;
	resolution: number;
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
 * Produces the low-resolution `landMask` field and stamps `land` onto every
 * region node. Regions are classified by sampling the continuous field at
 * their generating site rather than by reading the raster, so the result does
 * not wobble when the mask resolution changes.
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
		resolution: 256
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
		regions.forEachNode((regionId, rawAttributes) => {
			const attributes = rawAttributes as unknown as RegionAttributes;
			const [x, y] = attributes.site ?? attributes.centroid;
			const isLand = sample(x, y) > params.seaLevel;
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
		for (let row = 0; row < dims.height; row++) {
			const y = extent.minY + ((row + 0.5) / dims.height) * height;
			for (let col = 0; col < dims.width; col++) {
				const x = extent.minX + ((col + 0.5) / dims.width) * width;
				const above = sample(x, y) - params.seaLevel;
				potential[row * dims.width + col] = above;
				data[row * dims.width + col] = above > 0 ? 1 : 0;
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
