import { Delaunay } from 'd3-delaunay';
import { clamp, mix, smoothstep, terrace, toUnit } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import { signedCoastDistance } from '../distanceField.js';
import { fieldDimensions, gridGeometry, usableOctaves } from '../gridGeometry.js';
import { resampleBilinear, resampleNearest } from '../resample.js';
import { rngFromString } from '../rng.js';
import { erodeHeight } from './erosion.js';
import { glaciateHeight } from './glaciation.js';
import type { HeightInput, HeightOutput } from './types.js';

/**
 * Phase 5 terrain, as a pure function.
 *
 * Two kinds of height. Base relief - hills, uplands, plateaus - comes from
 * noise and stays within `baseRelief` whatever the peaks do. Mountains come
 * from the plates alone: they rise where plates converge, highest at the core
 * of the hardest collisions, where they reach `maxElevation`. So raising the
 * highest peaks makes ranges taller without lifting every plain with them.
 *
 * The shape of the base relief comes from four things rather than one:
 *
 *   province     a low-frequency mask deciding whether this part of the world
 *                is calm or mountainous, so plains and ranges are different
 *                places rather than the same recipe everywhere
 *   relief       fBm blended towards ridged noise, weighted by the province
 *   redistribution  an exponent that broadens lowlands and makes peaks rare
 *   terracing    flat treads with steep risers, applied where the province is
 *                calm, which is what actually produces plateaus
 *
 * The coastal ramp only takes elevation to zero at the shore; its reach varies
 * with the province so the interior is not a dome centred on the landmass.
 *
 * Away from the boundaries, the plates still carry two kinds of mountain:
 * volcanoes along hotspot tracks (seamounts at sea) and worn-down old ranges
 * along the sutures of an earlier cycle, each with a height of its own.
 *
 * Over all of it lies micro-relief: low rises a few cells across, strongest on
 * plains. Calm provinces deliberately lose their fine octaves, which left
 * coastal plains as perfectly even ramps - and water on an even ramp runs off
 * in parallel lines that never meet. Rises a few tens of metres high are
 * nothing in the mountains but steer water on a plain into shallow valleys,
 * where streams gather into networks as they do on real lowlands.
 * Last, the water that drains the land wears it down (`erodeHeight`):
 * valleys cut back into ranges where much water gathers. Then glaciers carve
 * the ranges above the snowline (`glaciateHeight`) into broad troughs with
 * basins, and the region statistics are taken from the worn ground.
 *
 * This module is imported by both the inline generator and the worker, so it
 * must stay free of DOM and world-model dependencies.
 */
/** Uplift at which a belt reaches the highest peaks: about what the hardest collisions make. */
const FULL_UPLIFT = 0.6;

export function computeHeight(input: HeightInput): HeightOutput {
	const started = Date.now();
	const { extent, params } = input;
	const dims = fieldDimensions(extent, params.resolution);
	const gridWidth = dims.width;
	const gridHeight = dims.height;
	const worldWidth = extent.maxX - extent.minX;
	const worldHeight = extent.maxY - extent.minY;

	// The land mask is resampled to the terrain resolution before the distance
	// transform so the coastline is measured at the resolution we render at.
	const mask = resampleNearest(
		input.landMask,
		input.landMaskWidth,
		input.landMaskHeight,
		gridWidth,
		gridHeight
	);
	const grid = gridGeometry(extent, gridWidth, gridHeight);
	const coast = signedCoastDistance(mask, {
		width: gridWidth,
		height: gridHeight,
		cellWidth: grid.cellWidth,
		cellHeight: grid.cellHeight,
		wrapX: grid.wrapX
	});

	// Separate noise channels instead of offsetting the sample position. On a
	// sphere an offset is a rotation, not an independent field, so decorrelation
	// has to come from the seed.
	const channel = (name: string) =>
		createSurfaceNoise(rngFromString(`${input.seed}::height::${name}`), extent);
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
	const cellSize = Math.max(worldWidth / gridWidth, worldHeight / gridHeight);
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
	// Tectonic uplift, read bilinearly: it is on the land mask's grid, which
	// need not be this one.
	const tectonicWeight = input.tectonics ? clamp(params.tectonicInfluence ?? 0, 0, 1) : 0;
	const tectonics =
		input.tectonics && input.tectonicsWidth && input.tectonicsHeight
			? resampleBilinear(
					input.tectonics,
					input.tectonicsWidth,
					input.tectonicsHeight,
					gridWidth,
					gridHeight
				)
			: undefined;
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
	const intraplateGrid =
		input.hotspotRelief && input.sutureRelief && input.intraplateWidth && input.intraplateHeight
			? { width: input.intraplateWidth, height: input.intraplateHeight }
			: undefined;
	const hotspotField =
		intraplateGrid && hotspotHeight > 0 && rangeShare > 0
			? resampleBilinear(
					input.hotspotRelief!,
					intraplateGrid.width,
					intraplateGrid.height,
					gridWidth,
					gridHeight
				)
			: undefined;
	const sutureField =
		intraplateGrid && ancientHeight > 0 && rangeShare > 0
			? resampleBilinear(
					input.sutureRelief!,
					intraplateGrid.width,
					intraplateGrid.height,
					gridWidth,
					gridHeight
				)
			: undefined;
	// Whether a seamount tall enough breaks the surface. Absent is off, as in
	// worlds saved before the switch existed.
	const islandsOn = params.hotspotIslands === true;
	const warpFrequency = 1 / Math.max(params.warpScale, 1e-6);
	const warpStrength = Math.max(0, params.warpStrength);

	const data = new Float32Array(gridWidth * gridHeight);
	// Sea cells a volcano raised above the sea, kept once they form islands.
	const islands = new Uint8Array(gridWidth * gridHeight);

	// Each cell belongs to the region whose site is nearest, which is the
	// definition of a Voronoi cell, found in this pass: walking row-major makes
	// the previous result a good search hint. The statistics are taken after
	// erosion, from the worn ground.
	const siteCount = input.sites.length / 2;
	const siteOf = new Int32Array(gridWidth * gridHeight).fill(-1);
	const delaunay = siteCount > 0 ? new Delaunay(input.sites) : undefined;
	let hint = 0;

	for (let row = 0; row < gridHeight; row++) {
		const y = extent.minY + ((row + 0.5) / gridHeight) * worldHeight;
		for (let col = 0; col < gridWidth; col++) {
			const i = row * gridWidth + col;
			const x = extent.minX + ((col + 0.5) / gridWidth) * worldWidth;
			const distance = coast[i]!;
			// Warping the sample position, not the output, keeps the field
			// continuous while breaking up the isotropic look of raw fBm.
			const wx = warpStrength ? x + warpStrength * warpX.raw(x, y, warpFrequency) : x;
			const wy = warpStrength ? y + warpStrength * warpY.raw(x, y, warpFrequency) : y;

			const tectonic = tectonics ? tectonics[i]! : 0;
			const raised = Math.max(tectonic, 0);
			let value: number;
			if (distance >= 0) {
				// Raw fBm clusters around its midpoint, so a straight mask would make
				// every province mildly average and none of them genuinely calm.
				// Stretching the middle of the range apart gives distinct provinces.
				//
				// With plates, the noise decides less and the boundaries more: a
				// belt of uplift is rough ground whatever the noise says, and away
				// from belts the noise provinces are damped towards plains.
				const noiseProvince = smoothstep(
					0.32,
					0.68,
					toUnit(provinceNoise.fbm(wx, wy, provinceParams))
				);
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
				normalized = terrace(
					normalized,
					params.terraceSteps,
					params.terraceStrength * (1 - province)
				);
				value = baseRelief * inland * normalized;
				if (microRelief > 0) {
					// Rises only, never hollows below the ramp, so the land stays
					// above the sea; nothing at the shore itself, where the coast is.
					const rise = toUnit(microNoise.fbm(x, y, microParams));
					const shore = smoothstep(0, cellSize * 1.5, distance);
					value += microRelief * (1 - 0.7 * province) * shore * rise;
				}
				if (hotspotField || sutureField) {
					// Volcanoes on their swells, and old ranges with crests long
					// since rounded - the rolling noise, not the ridged one. Laid on
					// after the terracing, so plateaus do not flatten them, and only
					// ever raising the ground, so the coast stays where it is.
					const rise = smoothstep(0, falloff * 0.5, distance);
					const hot = hotspotField ? hotspotField[i]! : 0;
					const suture = sutureField ? sutureField[i]! : 0;
					value +=
						rangeShare *
						rise *
						(hotspotHeight * hot + ancientHeight * suture * (0.75 + 0.25 * rolling));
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
						value += mountainRange * rangeShare * core * crest * steep;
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
			} else {
				const offshore = smoothstep(0, Math.max(params.shelfWidth, 1e-6), -distance);
				const basin = toUnit(basinNoise.fbm(wx, wy, fbmParams));
				value = -params.maxDepth * offshore * (0.35 + 0.65 * basin);
				if (tectonicWeight > 0) {
					if (tectonic > 0) {
						// Ridges and island arcs shallow the sea without breaking it.
						value *= 1 - 0.6 * tectonicWeight * tectonic;
					} else {
						// Trenches start at the foot of the shelf.
						const deep = smoothstep(0, Math.max(params.shelfWidth, 1e-6) * 0.5, -distance);
						value += params.trenchDepth * tectonicWeight * tectonic * deep;
					}
					if (islandsOn) {
						// The sea floor first, held under the sea as ever; then the
						// volcano set on it, which breaks the surface where its cone
						// is taller than the water is deep.
						value = Math.min(value, -5 * offshore);
						if (hotspotField) value += hotspotHeight * rangeShare * hotspotField[i]! * offshore;
					} else {
						// Seamounts along hotspot tracks: they shallow the sea, but
						// the cap below keeps every one of them under it.
						if (hotspotField) value += hotspotHeight * rangeShare * hotspotField[i]! * offshore;
						value = Math.min(value, -5 * offshore);
					}
				}
			}
			if (value > params.maxElevation) value = params.maxElevation;
			data[i] = value;
			if (islandsOn && distance < 0 && value > 0) islands[i] = 1;

			if (delaunay) {
				hint = delaunay.find(x, y, hint);
				siteOf[i] = hint;
			}
		}
	}

	// Islands too small to read stay shoals just below the surface. The rest
	// are worn like land: erosion and glaciation keep land above the sea.
	const islandCells = keepIslands(data, islands, gridWidth, gridHeight, grid.wrapX);
	let land = mask;
	if (islandCells > 0) {
		land = new Float32Array(mask);
		for (let i = 0; i < islands.length; i++) if (islands[i]) land[i] = 1;
	}
	erodeHeight(data, land, gridWidth, gridHeight, extent, {
		strength: params.erosion ?? 0,
		seed: input.routingSeed ?? 0
	});
	glaciateHeight(data, land, gridWidth, gridHeight, extent, {
		strength: params.glaciation ?? 0,
		seed: input.routingSeed ?? 0
	});

	let min = Infinity;
	let max = -Infinity;
	const regionMin = new Float32Array(siteCount).fill(Infinity);
	const regionMax = new Float32Array(siteCount).fill(-Infinity);
	const regionMean = new Float32Array(siteCount);
	const regionSum = new Float64Array(siteCount);
	const regionCount = new Float64Array(siteCount);
	for (let i = 0; i < data.length; i++) {
		const value = data[i]!;
		if (value < min) min = value;
		if (value > max) max = value;
		const site = siteOf[i]!;
		if (site < 0) continue;
		if (value < regionMin[site]!) regionMin[site] = value;
		if (value > regionMax[site]!) regionMax[site] = value;
		regionSum[site] = regionSum[site]! + value;
		regionCount[site] = regionCount[site]! + 1;
	}

	for (let i = 0; i < siteCount; i++) {
		const samples = regionCount[i]!;
		if (samples > 0) {
			regionMean[i] = regionSum[i]! / samples;
		} else {
			// A site can lose every cell at very low resolutions.
			regionMin[i] = 0;
			regionMax[i] = 0;
			regionMean[i] = 0;
		}
	}

	return {
		data,
		width: gridWidth,
		height: gridHeight,
		octaves,
		min: Number.isFinite(min) ? min : 0,
		max: Number.isFinite(max) ? max : 0,
		computeMs: Date.now() - started,
		regionMin,
		regionMean,
		regionMax,
		islands
	};
}

/** Fewest cells an island may have; smaller ones are shoals. */
const MIN_ISLAND_CELLS = 2;
/** Depth a shoal is set back to, in metres. */
const SHOAL_DEPTH = -1;

/**
 * Keeps the island candidates in `islands` that form 4-connected islands of
 * at least `MIN_ISLAND_CELLS` cells, and sets the others back below the sea
 * as shoals, in `data` and in `islands`. Returns how many island cells are
 * left.
 */
function keepIslands(
	data: Float32Array,
	islands: Uint8Array,
	width: number,
	height: number,
	wrapX: boolean
): number {
	const stack: number[] = [];
	const component: number[] = [];
	const seen = new Uint8Array(islands.length);
	let kept = 0;
	for (let start = 0; start < islands.length; start++) {
		if (!islands[start] || seen[start]) continue;
		component.length = 0;
		stack.push(start);
		seen[start] = 1;
		while (stack.length > 0) {
			const i = stack.pop()!;
			component.push(i);
			const row = (i / width) | 0;
			const col = i - row * width;
			const visit = (c: number, r: number) => {
				if (r < 0 || r >= height) return;
				if (c < 0 || c >= width) {
					if (!wrapX) return;
					c = (c + width) % width;
				}
				const j = r * width + c;
				if (islands[j] && !seen[j]) {
					seen[j] = 1;
					stack.push(j);
				}
			};
			visit(col - 1, row);
			visit(col + 1, row);
			visit(col, row - 1);
			visit(col, row + 1);
		}
		if (component.length >= MIN_ISLAND_CELLS) {
			kept += component.length;
		} else {
			for (const i of component) {
				islands[i] = 0;
				data[i] = SHOAL_DEPTH;
			}
		}
	}
	return kept;
}
