import { Delaunay } from 'd3-delaunay';
import { createNoise2D, fbm2D, mix, ridged2D, smoothstep, toUnit } from '../noise.js';
import { signedCoastDistance } from '../distanceField.js';
import { rngFromString } from '../rng.js';
import type { HeightInput, HeightOutput } from './types.js';

/**
 * Phase 5 terrain, as a pure function.
 *
 * fBm for the broad relief, ridged noise for crests, and a coastline weighting
 * that takes elevation to zero at the shore from both sides so land and sea
 * meet continuously. No erosion: that is a later stage.
 *
 * This module is imported by both the inline generator and the worker, so it
 * must stay free of DOM and world-model dependencies.
 */
export function computeHeight(input: HeightInput): HeightOutput {
	const started = Date.now();
	const { extent, params } = input;
	const size = Math.max(8, Math.floor(params.resolution));
	const worldWidth = extent.maxX - extent.minX;
	const worldHeight = extent.maxY - extent.minY;

	// The land mask is resampled to the terrain resolution before the distance
	// transform so the coastline is measured at the resolution we render at.
	const mask = resampleMask(input, size);
	const coast = signedCoastDistance(mask, {
		width: size,
		height: size,
		cellWidth: worldWidth / size,
		cellHeight: worldHeight / size
	});

	const noise = createNoise2D(rngFromString(`${input.seed}::height`));
	const frequency = 1 / Math.max(params.noiseScale, 1e-6);
	const fbmParams = {
		octaves: params.octaves,
		frequency,
		persistence: params.persistence,
		lacunarity: params.lacunarity
	};

	const data = new Float32Array(size * size);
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

	for (let row = 0; row < size; row++) {
		const y = extent.minY + ((row + 0.5) / size) * worldHeight;
		for (let col = 0; col < size; col++) {
			const i = row * size + col;
			const x = extent.minX + ((col + 0.5) / size) * worldWidth;
			const distance = coast[i]!;
			let value: number;
			if (distance >= 0) {
				const inland = smoothstep(0, Math.max(params.coastFalloff, 1e-6), distance);
				const rolling = toUnit(fbm2D(noise, x, y, fbmParams));
				const crests = ridged2D(noise, x + 1000, y - 1000, fbmParams);
				const relief = mix(rolling, crests, params.ridgeWeight);
				value = params.maxElevation * inland * (0.15 + 0.85 * relief);
			} else {
				const offshore = smoothstep(0, Math.max(params.shelfWidth, 1e-6), -distance);
				const basin = toUnit(fbm2D(noise, x - 500, y + 500, fbmParams));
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
		width: size,
		height: size,
		min: Number.isFinite(min) ? min : 0,
		max: Number.isFinite(max) ? max : 0,
		computeMs: Date.now() - started,
		regionMin,
		regionMean,
		regionMax
	};
}

/** Nearest-neighbour resample of the land mask onto a size x size grid. */
function resampleMask(input: HeightInput, size: number): Float32Array {
	const { landMask, landMaskWidth, landMaskHeight } = input;
	if (landMaskWidth === size && landMaskHeight === size) return landMask;
	const out = new Float32Array(size * size);
	for (let row = 0; row < size; row++) {
		const sourceRow = Math.min(
			landMaskHeight - 1,
			Math.floor(((row + 0.5) / size) * landMaskHeight)
		);
		for (let col = 0; col < size; col++) {
			const sourceCol = Math.min(
				landMaskWidth - 1,
				Math.floor(((col + 0.5) / size) * landMaskWidth)
			);
			out[row * size + col] = landMask[sourceRow * landMaskWidth + sourceCol]!;
		}
	}
	return out;
}
