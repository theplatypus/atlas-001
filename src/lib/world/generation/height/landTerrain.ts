import { clamp, mix, smoothstep, terrace, toUnit } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import { fieldDimensions, gridFor, usableOctaves } from '../gridGeometry.js';
import { rngFromString } from '../rng.js';
import type { HeightParams } from './types.js';
import type { WorldExtent } from '../../model/types.js';
import { onCubeSphere } from '../../model/planetGrid.js';
import { CubeSphereGrid } from '../../fields/cubeSphere.js';
import { gridOfShape, lonLatGrid } from '../../fields/grid.js';
import type { FieldGrid } from '../../fields/grid.js';
import { signedCoastOn } from '../gridKernels.js';
import { resampleBilinear, resampleNearest } from '../resample.js';

const RADIANS = Math.PI / 180;

/** Uplift at which a belt reaches the highest peaks: about what the hardest collisions make. */
export const FULL_UPLIFT = 0.6;

/**
 * Share of the drowned relief's range that rises into coastal islands with
 * "Coastal islands" at 1, in the calmest and the roughest provinces: the
 * peaks above `1 - mix(0.55, 1, amount) · mix(PEAK_CALM, PEAK_ROUGH, province)`
 * emerge. The relief is roughly normal about 0.5, so the share of it above
 * the threshold grows quickly as the threshold falls: the amount only moves
 * the threshold over the upper part of its range, which keeps the number of
 * islands roughly in step with it.
 */
export const PEAK_CALM = 0.25;
export const PEAK_ROUGH = 0.55;

/** The most the drowned relief adds, as a multiple of the base relief. */
export const ISLAND_HEIGHT = 3;

/**
 * Octaves of the relief the drowned relief leaves out, from the coarsest:
 * its peaks are then the hills of the coast, a few cells across, scattered
 * over the band, rather than broad swells as wide as the band that would
 * only emerge in a strip along the shore.
 */
export const DROWNED_SKIP = 2;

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
	/** Height of the arc volcanoes, m; 0 for none. */
	readonly arcHeight: number;
	readonly ancientHeight: number;
	readonly islandsOn: boolean;
	/** "Coastal islands", 0 to 1; 0 for none. */
	readonly coastalAmount: number;
	/** Width of the island band off the coast, world units: the inner half of the shelf. */
	readonly islandBand: number;
	/** The most the drowned relief adds, m: at a peak's top, at the shore. */
	readonly islandHeight: number;
	/**
	 * The most mountains can add at a point, without noise: what `land`
	 * would add with the crests at their highest and the coast far away.
	 * Cheap, and never below what `land` adds, so ground it calls low is low.
	 */
	mountainBound(tectonic: number, hot: number, suture: number): number;
	/** How high the sea floor's basins and swells stand at a place, 0 to 1. */
	basin(x: number, y: number): number;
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
	/** How rough the province is at a point, 0 (calm) to 1, as `landCore` gives it. */
	provinceAt(x: number, y: number, tectonic: number): number;
	/**
	 * The most `drowned` can add `offshore` world units out from the shore:
	 * 0 beyond the island band, and with coastal islands off.
	 */
	drownedReach(offshore: number): number;
	/**
	 * The drowned relief at a sea point `offshore` world units out from the
	 * shore, m: the peaks of the terrain's own relief, by "Coastal islands"
	 * and the province, fading to nothing at the outer edge of the band.
	 */
	drowned(x: number, y: number, province: number, offshore: number): number;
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
	// On a cube-sphere a place is moved along the ground by a vector, with no
	// east and north to turn about at the poles.
	const warpZ = onCubeSphere(extent) ? channel('warpZ') : undefined;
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
	// Arc volcanoes are scaled by tectonic influence as the ranges are.
	const arcHeight = tectonicWeight > 0 ? Math.max(0, params.arcVolcanoes ?? 0) : 0;
	// Coastal islands: the peaks of the relief, drowned off the coast.
	const coastalAmount = clamp(params.coastalIslands ?? 0, 0, 1);
	const islandBand = Math.max(params.shelfWidth, 1e-6) / 2;
	const islandHeight = ISLAND_HEIGHT * baseRelief;
	const skip = Math.max(0, Math.min(DROWNED_SKIP, fbmParams.octaves - 1));
	const drownedParams = {
		...fbmParams,
		octaves: fbmParams.octaves - skip,
		frequency: fbmParams.frequency * Math.pow(fbmParams.lacunarity, skip)
	};
	const warpFrequency = 1 / Math.max(params.warpScale, 1e-6);
	const warpStrength = Math.max(0, params.warpStrength);

	/** Where `moveTo` last went: a longitude and latitude, or a direction on a cube-sphere. */
	let wx = 0;
	let wy = 0;
	let wz = 0;
	// Warping the sample position, not the output, keeps the field continuous
	// while breaking up the isotropic look of raw fBm.
	const moveTo = (x: number, y: number): void => {
		if (!warpZ) {
			wx = warpStrength ? x + warpStrength * warpX.raw(x, y, warpFrequency) : x;
			wy = warpStrength ? y + warpStrength * warpY.raw(x, y, warpFrequency) : y;
			return;
		}
		const lambda = x * RADIANS;
		const across = Math.cos(y * RADIANS);
		const px = across * Math.cos(lambda);
		const py = across * Math.sin(lambda);
		const pz = Math.sin(y * RADIANS);
		wx = px;
		wy = py;
		wz = pz;
		if (!warpStrength) return;
		const reach = warpStrength * RADIANS;
		const dx = reach * warpX.rawAt(px, py, pz, warpFrequency);
		const dy = reach * warpY.rawAt(px, py, pz, warpFrequency);
		const dz = reach * warpZ.rawAt(px, py, pz, warpFrequency);
		const up = 1 - (dx * px + dy * py + dz * pz);
		const mx = dx + up * px;
		const my = dy + up * py;
		const mz = dz + up * pz;
		const length = Math.sqrt(mx * mx + my * my + mz * mz);
		wx = mx / length;
		wy = my / length;
		wz = mz / length;
	};
	const fbm = (noise: SurfaceNoise, settings: FbmSettings): number =>
		warpZ ? noise.fbmAt(wx, wy, wz, settings) : noise.fbm(wx, wy, settings);
	const ridged = (noise: SurfaceNoise, settings: FbmSettings): number =>
		warpZ ? noise.ridgedAt(wx, wy, wz, settings) : noise.ridged(wx, wy, settings);

	return {
		params,
		octaves,
		fbmParams,
		tectonicWeight,
		rangeShare,
		baseRelief,
		hotspotHeight,
		arcHeight,
		ancientHeight,
		islandsOn,
		coastalAmount,
		islandBand,
		islandHeight,
		basin(x, y) {
			moveTo(x, y);
			return toUnit(fbm(basinNoise, fbmParams));
		},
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
		},
		provinceAt(x, y, tectonic) {
			moveTo(x, y);
			return provinceOf(Math.max(tectonic, 0));
		},
		drownedReach(offshore) {
			if (coastalAmount <= 0 || offshore >= islandBand) return 0;
			// Whole over the inner half of the band, where the floor's own
			// depth decides what emerges, fading to nothing at its outer edge.
			return islandHeight * (1 - smoothstep(0.5 * islandBand, islandBand, offshore));
		},
		drowned(x, y, province, offshore) {
			const reach = this.drownedReach(offshore);
			if (reach <= 0) return 0;
			moveTo(x, y);
			// The relief as on land, with no coastal ramp, terracing,
			// micro-relief or mountains: only its peaks emerge. Its amplitude
			// is left whole, unlike on land, where a calm province keeps little
			// of it: the province chooses how much emerges through the
			// threshold, and how fine the detail is through the persistence.
			const roughness = mix(1 - params.reliefVariation, 1, province);
			drownedParams.persistence = params.persistence * roughness;
			const rolling = toUnit(fbm(reliefNoise, drownedParams));
			const crests = ridged(crestNoise, drownedParams);
			const relief = mix(rolling, crests, params.ridgeWeight * province);
			const threshold = 1 - mix(0.55, 1, coastalAmount) * mix(PEAK_CALM, PEAK_ROUGH, province);
			const peak = Math.max(0, (relief - threshold) / (1 - threshold));
			return reach * peak;
		}
	};

	/** The province where `moveTo` went, from the uplift raised there. */
	function provinceOf(raised: number): number {
		// Raw fBm clusters around its midpoint, so a straight mask would make
		// every province mildly average and none of them genuinely calm.
		// Stretching the middle of the range apart gives distinct provinces.
		//
		// With plates, the noise decides less and the boundaries more: a
		// belt of uplift is rough ground whatever the noise says, and away
		// from belts the noise provinces are damped towards plains.
		const noiseProvince = smoothstep(0.32, 0.68, toUnit(fbm(provinceNoise, provinceParams)));
		return Math.max(
			noiseProvince * (1 - 0.4 * tectonicWeight),
			tectonicWeight * smoothstep(0, 0.6, raised)
		);
	}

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
		moveTo(x, y);
		const raised = Math.max(tectonic, 0);
		const province = provinceOf(raised);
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
		const rolling = toUnit(fbm(reliefNoise, localParams));
		const crests = ridged(crestNoise, localParams);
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
	/** Arc volcanoes, 0 to 1, on the tectonics grid. */
	arcRelief?: Float32Array;
}

/** The inputs of the terrain, brought onto the height grid, and the terrain itself. */
export interface TerrainGrid {
	width: number;
	height: number;
	grid: FieldGrid;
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
	/** Arc volcanoes, bilinear; absent where they add nothing. */
	arc?: Float32Array;
	terrain: Terrain;
}

/**
 * Brings the terrain's inputs onto the height grid, as the height kernel
 * reads them, and builds the terrain. The relief skeleton calls it too, so
 * that its mountains stand where, and as high as, the height stage's would.
 */
export function prepareTerrainGrid(input: TerrainGridInput): TerrainGrid {
	const { extent, params } = input;
	// The land mask is resampled to the terrain resolution before the distance
	// transform so the coastline is measured at the resolution we render at.
	const maskGrid = gridOfShape(extent, input.landMaskWidth, input.landMaskHeight);
	const dims = fieldDimensions(extent, params.resolution);
	const grid =
		maskGrid instanceof CubeSphereGrid
			? gridFor(extent, params.resolution)
			: lonLatGrid(extent, dims.width, dims.height);
	const { columns: width, rows: height } = grid;
	const mask = resampleNearest(input.landMask, maskGrid, grid);
	const coast = signedCoastOn(grid, mask);

	const { cellSize } = grid;
	// Tectonic uplift, read bilinearly: it is on the land mask's grid, which
	// need not be this one.
	const tectonics =
		input.tectonics && input.tectonicsWidth && input.tectonicsHeight
			? resampleBilinear(
					input.tectonics,
					gridOfShape(extent, input.tectonicsWidth, input.tectonicsHeight),
					grid
				)
			: undefined;
	const intraplateGrid =
		input.hotspotRelief && input.sutureRelief && input.intraplateWidth && input.intraplateHeight
			? gridOfShape(extent, input.intraplateWidth, input.intraplateHeight)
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
			? resampleBilinear(input.hotspotRelief!, intraplateGrid, grid)
			: undefined;
	const suture =
		intraplateGrid && terrain.ancientHeight > 0 && terrain.rangeShare > 0
			? resampleBilinear(input.sutureRelief!, intraplateGrid, grid)
			: undefined;
	// Arc volcanoes, from the tectonics stage, on the same grid as the uplift.
	const arc =
		input.arcRelief &&
		input.tectonicsWidth &&
		input.tectonicsHeight &&
		terrain.arcHeight > 0 &&
		terrain.rangeShare > 0
			? resampleBilinear(
					input.arcRelief,
					gridOfShape(extent, input.tectonicsWidth, input.tectonicsHeight),
					grid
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
		...(arc ? { arc } : {}),
		terrain
	};
}
