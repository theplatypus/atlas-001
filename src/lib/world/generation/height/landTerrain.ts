import { clamp, mix, smoothstep, terrace, toUnit } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import { usableOctaves } from '../gridGeometry.js';
import { rngFromString } from '../rng.js';
import type { HeightParams } from './types.js';
import type { WorldExtent } from '../../model/types.js';
import { signedCoastDistance } from '../distanceField.js';
import { fieldDimensions, gridGeometry } from '../gridGeometry.js';
import type { GridGeometry } from '../gridGeometry.js';
import { resampleBilinear, resampleNearest } from '../resample.js';

/** Uplift at which a belt reaches the highest peaks: about what the hardest collisions make. */
export const FULL_UPLIFT = 0.6;

/** What the terrain is at a land point, before any valley is cut. */
export interface LandSample {
	/** Elevation in metres: uplands, micro-relief, intra-plate relief and ranges or rifts. */
	value: number;
	/** The share of `value` that mountains add: intra-plate relief and collision ranges. */
	mountain: number;
	/** How rough the province is, 0 (calm) to 1. */
	province?: number;
}

export interface FbmSettings {
	octaves: number;
	frequency: number;
	persistence: number;
	lacunarity: number;
}

/**
 * The noise channels and settings the height stage draws its terrain from,
 * and the land terrain at any point.
 *
 * The height kernel evaluates it at every cell centre; the relief skeleton
 * at each of its points, so the mountains it shapes have exactly the heights
 * the height stage would give them. Both must therefore build it from the
 * same seed namespace (the height stage's), parameters and cell size.
 */
export interface Terrain {
	readonly params: HeightParams;
	readonly octaves: number;
	readonly fbmParams: FbmSettings;
	readonly tectonicWeight: number;
	/** How much of their height ranges reach, from tectonic influence. */
	readonly rangeShare: number;
	readonly baseRelief: number;
	readonly hotspotHeight: number;
	readonly ancientHeight: number;
	readonly islandsOn: boolean;
	readonly basinNoise: SurfaceNoise;
	/**
	 * The most mountains can add at a point, without noise: what `land`
	 * would add with the crests at their highest and the coast far away.
	 * Cheap, and never below what `land` adds, so ground it calls low is low.
	 */
	mountainBound(tectonic: number, hot: number, suture: number): number;
	/** The warped sample position, for channels that use it. */
	warp(x: number, y: number, out: [number, number]): [number, number];
	/**
	 * The land elevation at a point `distance` world units inland, before
	 * erosion, from the uplift and intra-plate values there (absent: 0). The
	 * result is not capped at the maximum elevation.
	 */
	land(
		x: number,
		y: number,
		distance: number,
		tectonic: number,
		hot: number,
		suture: number,
		out: LandSample
	): LandSample;
	/**
	 * As `land`, without the micro-relief: what varies slowly enough to be
	 * worked out on a coarser grid. It also gives the province.
	 */
	landCore(
		x: number,
		y: number,
		distance: number,
		tectonic: number,
		hot: number,
		suture: number,
		out: LandSample
	): LandSample;
	/** The micro-relief `land` adds at a point, given the province there. */
	micro(x: number, y: number, distance: number, province: number): number;
}

export function createTerrain(
	seed: string,
	extent: WorldExtent,
	params: HeightParams,
	cellSize: number,
	hasTectonics: boolean,
	hasIntraplate: boolean
): Terrain {
	// Separate noise channels instead of offsetting the sample position. On a
	// sphere an offset is a rotation, not an independent field, so decorrelation
	// has to come from the seed.
	const channel = (name: string) =>
		createSurfaceNoise(rngFromString(`${seed}::height::${name}`), extent);
	const reliefNoise = channel('relief');
	const crestNoise = channel('crests');
	const provinceNoise = channel('province');
	const basinNoise = channel('basin');
	const microNoise = channel('micro');
	const warpX = channel('warpX');
	const warpY = channel('warpY');
	const frequency = 1 / Math.max(params.noiseScale, 1e-6);
	// Octaves finer than two cells cannot be represented by this grid: they add
	// aliasing rather than detail, and cost a noise evaluation per cell to do it.
	const octaves = usableOctaves(params.octaves, params.noiseScale, params.lacunarity, cellSize);
	const fbmParams = {
		octaves,
		frequency,
		persistence: params.persistence,
		lacunarity: params.lacunarity
	};
	// Provinces are deliberately coarse and low-octave: this field decides what
	// kind of terrain a place is, not what it looks like in detail.
	const provinceParams = {
		octaves: Math.min(3, octaves),
		frequency: 1 / Math.max(params.reliefScale, 1e-6),
		persistence: 0.5,
		lacunarity: 2
	};
	const tectonicWeight = hasTectonics ? clamp(params.tectonicInfluence ?? 0, 0, 1) : 0;
	const microRelief = Math.max(0, params.microRelief ?? 0);
	const microScale = Math.max(params.microScale ?? 1, 1e-6);
	const microParams = {
		octaves: Math.max(1, usableOctaves(2, microScale, 2, cellSize)),
		frequency: 1 / microScale,
		persistence: 0.5,
		lacunarity: 2
	};
	const baseRelief = Math.max(0, Math.min(params.baseRelief ?? 1600, params.maxElevation));
	// What mountains add on top of the base: enough for the strongest belt to
	// reach the highest peaks.
	const mountainRange = Math.max(0, params.maxElevation - baseRelief);
	// Ranges reach their full height from half tectonic influence up; below
	// that, the plates matter less and their ranges are lower.
	const rangeShare = smoothstep(0, 0.5, tectonicWeight);
	// Hotspots and old ranges, from the intra-plate stage's shapes. Scaled as
	// the ranges are, and independent of the highest peaks: raising those
	// makes collisions taller, not volcanoes or worn old ranges.
	const hotspotHeight = Math.max(0, params.hotspotRelief ?? 0);
	const ancientHeight = Math.max(0, params.ancientRelief ?? 0);
	const intraplateOn = hasIntraplate && (hotspotHeight > 0 || ancientHeight > 0) && rangeShare > 0;
	// Whether a seamount tall enough breaks the surface. Absent is off, as in
	// worlds saved before the switch existed.
	const islandsOn = params.hotspotIslands === true;
	const warpFrequency = 1 / Math.max(params.warpScale, 1e-6);
	const warpStrength = Math.max(0, params.warpStrength);

	const warp = (x: number, y: number, out: [number, number]): [number, number] => {
		// Warping the sample position, not the output, keeps the field
		// continuous while breaking up the isotropic look of raw fBm.
		out[0] = warpStrength ? x + warpStrength * warpX.raw(x, y, warpFrequency) : x;
		out[1] = warpStrength ? y + warpStrength * warpY.raw(x, y, warpFrequency) : y;
		return out;
	};
	const warped: [number, number] = [0, 0];

	return {
		params,
		octaves,
		fbmParams,
		tectonicWeight,
		rangeShare,
		baseRelief,
		hotspotHeight,
		ancientHeight,
		islandsOn,
		basinNoise,
		warp,
		mountainBound(tectonic, hot, suture) {
			let bound = 0;
			if (intraplateOn) bound += rangeShare * (hotspotHeight * hot + ancientHeight * suture);
			if (tectonicWeight > 0 && tectonic > 0) {
				bound += mountainRange * rangeShare * Math.pow(clamp(tectonic / FULL_UPLIFT, 0, 1), 1.5);
			}
			return bound;
		},
		land(x, y, distance, tectonic, hot, suture, out) {
			return compute(x, y, distance, tectonic, hot, suture, out, true);
		},
		landCore(x, y, distance, tectonic, hot, suture, out) {
			return compute(x, y, distance, tectonic, hot, suture, out, false);
		},
		micro(x, y, distance, province) {
			if (microRelief <= 0) return 0;
			const rise = toUnit(microNoise.fbm(x, y, microParams));
			const shore = smoothstep(0, cellSize * 1.5, distance);
			return microRelief * (1 - 0.7 * province) * shore * rise;
		}
	};

	function compute(
		x: number,
		y: number,
		distance: number,
		tectonic: number,
		hot: number,
		suture: number,
		out: LandSample,
		withMicro: boolean
	): LandSample {
		const [wx, wy] = warp(x, y, warped);
		const raised = Math.max(tectonic, 0);
		// Raw fBm clusters around its midpoint, so a straight mask would make
		// every province mildly average and none of them genuinely calm.
		// Stretching the middle of the range apart gives distinct provinces.
		//
		// With plates, the noise decides less and the boundaries more: a
		// belt of uplift is rough ground whatever the noise says, and away
		// from belts the noise provinces are damped towards plains.
		const noiseProvince = smoothstep(0.32, 0.68, toUnit(provinceNoise.fbm(wx, wy, provinceParams)));
		const province = Math.max(
			noiseProvince * (1 - 0.4 * tectonicWeight),
			tectonicWeight * smoothstep(0, 0.6, raised)
		);
		// A calm province keeps little of the relief amplitude.
		const roughness = mix(1 - params.reliefVariation, 1, province);
		// Mountainous coasts rise quickly, plains coasts run inland flat.
		const falloff = Math.max(params.coastFalloff * mix(1.6, 0.4, province), 1e-6);
		const inland = smoothstep(0, falloff, distance);

		// Persistence, not just amplitude, follows the province.
		//
		// With persistence 0.5 and lacunarity 2 every octave contributes
		// the same amount of *slope* (amplitude halves as frequency
		// doubles), so scaling the summed relief down cannot flatten
		// anything: the fine octaves put the slope straight back. Damping
		// persistence in calm provinces removes the fine detail itself,
		// which is what leaves genuinely flat ground behind.
		const localParams = { ...fbmParams, persistence: params.persistence * roughness };
		const rolling = toUnit(reliefNoise.fbm(wx, wy, localParams));
		const crests = crestNoise.ridged(wx, wy, localParams);
		// Ridges only form where the province is rough.
		const relief = mix(rolling, crests, params.ridgeWeight * province) * roughness;

		let normalized = clamp(0.15 + 0.85 * relief, 0, 1);
		normalized = Math.pow(normalized, Math.max(params.redistribution, 1e-6));
		normalized = terrace(normalized, params.terraceSteps, params.terraceStrength * (1 - province));
		let value = baseRelief * inland * normalized;
		let mountain = 0;
		if (withMicro && microRelief > 0) {
			// Rises only, never hollows below the ramp, so the land stays
			// above the sea; nothing at the shore itself, where the coast is.
			const rise = toUnit(microNoise.fbm(x, y, microParams));
			const shore = smoothstep(0, cellSize * 1.5, distance);
			value += microRelief * (1 - 0.7 * province) * shore * rise;
		}
		if (intraplateOn) {
			// Volcanoes on their swells, and old ranges with crests long
			// since rounded - the rolling noise, not the ridged one. Laid on
			// after the terracing, so plateaus do not flatten them, and only
			// ever raising the ground, so the coast stays where it is.
			const rise = smoothstep(0, falloff * 0.5, distance);
			const added =
				rangeShare *
				rise *
				(hotspotHeight * hot + ancientHeight * suture * (0.75 + 0.25 * rolling));
			value += added;
			mountain += added;
		}
		if (tectonicWeight > 0) {
			// Ranges rise quickly from the shore: a coastal range like the
			// Andes stands within a belt's width of the sea.
			const steep = smoothstep(0, falloff * 0.5, distance);
			if (tectonic > 0) {
				// Crests and passes along the belt come from the same
				// ridged noise as the rest of the relief. The uplift is
				// sharpened, so ranges stand at the core of a belt and
				// fall away to foothills rather than swelling its width.
				const crest = 0.55 + 0.45 * crests;
				const core = Math.pow(clamp(tectonic / FULL_UPLIFT, 0, 1), 1.5);
				const added = mountainRange * rangeShare * core * crest * steep;
				value += added;
				mountain += added;
			} else {
				// A rift sinks the ground, but never below the sea: the
				// mask says this is land.
				value = Math.max(
					value * (1 + tectonicWeight * tectonic),
					value + baseRelief * 0.6 * tectonicWeight * tectonic * steep,
					inland * 5
				);
			}
		}
		out.value = value;
		out.mountain = mountain;
		out.province = province;
		return out;
	}
}

/** What the terrain is built from: the height stage's input, less what only it needs. */
export interface TerrainGridInput {
	/** The height stage's seed namespace. */
	seed: string;
	extent: WorldExtent;
	landMask: Float32Array;
	landMaskWidth: number;
	landMaskHeight: number;
	params: HeightParams;
	tectonics?: Float32Array;
	tectonicsWidth?: number;
	tectonicsHeight?: number;
	hotspotRelief?: Float32Array;
	sutureRelief?: Float32Array;
	intraplateWidth?: number;
	intraplateHeight?: number;
}

/** The inputs of the terrain, brought onto the height grid, and the terrain itself. */
export interface TerrainGrid {
	width: number;
	height: number;
	grid: GridGeometry;
	/** The larger side of a cell, in world units. */
	cellSize: number;
	/** The land mask on this grid, nearest-sampled: 1 for land. */
	mask: Float32Array;
	/** Distance to the coast in world units: positive inland, negative at sea. */
	coast: Float32Array;
	/** Plate uplift, bilinear; absent without plates. */
	tectonics?: Float32Array;
	/** Hotspot and old-range shapes, bilinear; absent where they add nothing. */
	hotspot?: Float32Array;
	suture?: Float32Array;
	terrain: Terrain;
}

/**
 * Brings the terrain's inputs onto the height grid, as the height kernel
 * reads them, and builds the terrain. The relief skeleton calls it too, so
 * that its mountains stand where, and as high as, the height stage's would.
 */
export function prepareTerrainGrid(input: TerrainGridInput): TerrainGrid {
	const { extent, params } = input;
	const dims = fieldDimensions(extent, params.resolution);
	const width = dims.width;
	const height = dims.height;
	const worldWidth = extent.maxX - extent.minX;
	const worldHeight = extent.maxY - extent.minY;

	// The land mask is resampled to the terrain resolution before the distance
	// transform so the coastline is measured at the resolution we render at.
	const mask = resampleNearest(
		input.landMask,
		input.landMaskWidth,
		input.landMaskHeight,
		width,
		height
	);
	const grid = gridGeometry(extent, width, height);
	const coast = signedCoastDistance(mask, {
		width,
		height,
		cellWidth: grid.cellWidth,
		cellHeight: grid.cellHeight,
		wrapX: grid.wrapX
	});

	const cellSize = Math.max(worldWidth / width, worldHeight / height);
	// Tectonic uplift, read bilinearly: it is on the land mask's grid, which
	// need not be this one.
	const tectonics =
		input.tectonics && input.tectonicsWidth && input.tectonicsHeight
			? resampleBilinear(
					input.tectonics,
					input.tectonicsWidth,
					input.tectonicsHeight,
					width,
					height
				)
			: undefined;
	const intraplateGrid =
		input.hotspotRelief && input.sutureRelief && input.intraplateWidth && input.intraplateHeight
			? { width: input.intraplateWidth, height: input.intraplateHeight }
			: undefined;
	const terrain = createTerrain(
		input.seed,
		extent,
		params,
		cellSize,
		Boolean(input.tectonics),
		Boolean(intraplateGrid)
	);
	// Hotspots and old ranges, from the intra-plate stage's shapes.
	const hotspot =
		intraplateGrid && terrain.hotspotHeight > 0 && terrain.rangeShare > 0
			? resampleBilinear(
					input.hotspotRelief!,
					intraplateGrid.width,
					intraplateGrid.height,
					width,
					height
				)
			: undefined;
	const suture =
		intraplateGrid && terrain.ancientHeight > 0 && terrain.rangeShare > 0
			? resampleBilinear(
					input.sutureRelief!,
					intraplateGrid.width,
					intraplateGrid.height,
					width,
					height
				)
			: undefined;
	return {
		width,
		height,
		grid,
		cellSize,
		mask,
		coast,
		...(tectonics ? { tectonics } : {}),
		...(hotspot ? { hotspot } : {}),
		...(suture ? { suture } : {}),
		terrain
	};
}
