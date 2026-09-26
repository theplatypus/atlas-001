import { Delaunay } from 'd3-delaunay';
import { clamp, mix, smoothstep, terrace, toUnit } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import { signedCoastDistance } from '../distanceField.js';
import { fieldDimensions, gridGeometry, usableOctaves } from '../gridGeometry.js';
import { rngFromString } from '../rng.js';
import type { HeightInput, HeightOutput } from './types.js';

/**
 * Phase 5 terrain, as a pure function.
 *
 * The shape of a point comes from four things rather than one:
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
 * No erosion: that is a later stage.
 *
 * This module is imported by both the inline generator and the worker, so it
 * must stay free of DOM and world-model dependencies.
 */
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
	const mask = resampleMask(input, gridWidth, gridHeight);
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
	const warpFrequency = 1 / Math.max(params.warpScale, 1e-6);
	const warpStrength = Math.max(0, params.warpStrength);

	const data = new Float32Array(gridWidth * gridHeight);
	let min = Infinity;
	let max = -Infinity;

	// Per-region aggregation shares this pass over the grid: a cell belongs to
	// the region whose site is nearest, which is the definition of a Voronoi
	// cell. Walking row-major makes the previous result a good search hint.
	const siteCount = input.sites.length / 2;
	const regionMin = new Float32Array(siteCount).fill(Infinity);
	const regionMax = new Float32Array(siteCount).fill(-Infinity);
	const regionMean = new Float32Array(siteCount);
	const regionSum = new Float64Array(siteCount);
	const regionCount = new Float64Array(siteCount);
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

			let value: number;
			if (distance >= 0) {
				// Raw fBm clusters around its midpoint, so a straight mask would make
				// every province mildly average and none of them genuinely calm.
				// Stretching the middle of the range apart gives distinct provinces.
				const province = smoothstep(0.32, 0.68, toUnit(provinceNoise.fbm(wx, wy, provinceParams)));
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
				value = params.maxElevation * inland * normalized;
			} else {
				const offshore = smoothstep(0, Math.max(params.shelfWidth, 1e-6), -distance);
				const basin = toUnit(basinNoise.fbm(wx, wy, fbmParams));
				value = -params.maxDepth * offshore * (0.35 + 0.65 * basin);
			}
			data[i] = value;
			if (value < min) min = value;
			if (value > max) max = value;

			if (delaunay) {
				hint = delaunay.find(x, y, hint);
				if (value < regionMin[hint]!) regionMin[hint] = value;
				if (value > regionMax[hint]!) regionMax[hint] = value;
				regionSum[hint] = regionSum[hint]! + value;
				regionCount[hint] = regionCount[hint]! + 1;
			}
		}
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
		regionMax
	};
}

/** Nearest-neighbour resample of the land mask onto the terrain grid. */
function resampleMask(input: HeightInput, width: number, height: number): Float32Array {
	const { landMask, landMaskWidth, landMaskHeight } = input;
	if (landMaskWidth === width && landMaskHeight === height) return landMask;
	const out = new Float32Array(width * height);
	for (let row = 0; row < height; row++) {
		const sourceRow = Math.min(
			landMaskHeight - 1,
			Math.floor(((row + 0.5) / height) * landMaskHeight)
		);
		for (let col = 0; col < width; col++) {
			const sourceCol = Math.min(
				landMaskWidth - 1,
				Math.floor(((col + 0.5) / width) * landMaskWidth)
			);
			out[row * width + col] = landMask[sourceRow * landMaskWidth + sourceCol]!;
		}
	}
	return out;
}
