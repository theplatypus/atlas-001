import { Delaunay } from 'd3-delaunay';
import { smoothstep, toUnit } from '../noise.js';
import type { HeightInput, HeightOutput } from './types.js';
import { prepareTerrainGrid } from './landTerrain.js';
import type { LandSample, TerrainGrid } from './landTerrain.js';
import { computeDomain } from '../../skeleton/domain.js';
import { prepareSkeleton, skeletonElevation } from '../../skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../skeleton/evaluate.js';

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
 * The slowly varying land - everything but the micro-relief - is worked out
 * on a grid of half the resolution and read between its points; the
 * micro-relief is added cell by cell.
 *
 * Inside the relief skeleton's domain, the mountains are the skeleton's:
 * each cell is the mean of 2 x 2 samples of its elevation function, blended
 * into the terrain round it by the domain's weight. Valleys, ridges and the
 * glaciers' troughs come from it; nothing wears the grid afterwards.
 *
 * This module is imported by both the inline generator and the worker, so it
 * must stay free of DOM and world-model dependencies.
 */
export function computeHeight(input: HeightInput): HeightOutput {
	const started = Date.now();
	const { extent, params } = input;
	const prepared = prepareTerrainGrid(input);
	const { width: gridWidth, height: gridHeight, grid, coast, terrain } = prepared;
	const worldWidth = extent.maxX - extent.minX;
	const worldHeight = extent.maxY - extent.minY;
	const tectonics = prepared.tectonics;
	const hotspotField = prepared.hotspot;
	const { tectonicWeight, rangeShare, hotspotHeight, islandsOn, fbmParams } = terrain;
	const octaves = terrain.octaves;
	const basinNoise = terrain.basinNoise;
	const warped: [number, number] = [0, 0];
	const half = halfResolutionLand(prepared, extent);
	const skeleton = skeletonFor(input);
	const weight = skeleton ? computeDomain(prepared, extent).weight : undefined;
	const quarterX = worldWidth / gridWidth / 4;
	const quarterY = worldHeight / gridHeight / 4;

	const data = new Float32Array(gridWidth * gridHeight);
	const shaped = skeleton
		? {
				target: new Float32Array(gridWidth * gridHeight),
				base: new Float32Array(gridWidth * gridHeight),
				share: new Float32Array(gridWidth * gridHeight)
			}
		: undefined;
	// Sea cells a volcano raised above the sea, kept once they form islands.
	const islands = new Uint8Array(gridWidth * gridHeight);

	// Each cell belongs to the region whose site is nearest, which is the
	// definition of a Voronoi cell, found in this pass: walking row-major makes
	// the previous result a good search hint.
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
			const tectonic = tectonics ? tectonics[i]! : 0;
			let value: number;
			if (distance >= 0) {
				value = half.value(col, row) + terrain.micro(x, y, distance, half.province(col, row));
				if (skeleton && weight && weight[i]! > 0) {
					const target = Math.min(value, params.maxElevation);
					const base = Math.max(0, Math.min(target, value - half.mountain(col, row)));
					// Where the mountains add little, the ground is the plains' own.
					const share = weight[i]! * smoothstep(MOUNTAIN_FROM, MOUNTAIN_FULL, target - base);
					let sum = 0;
					for (let k = 0; k < 4; k++) {
						const sx = x + (k & 1 ? quarterX : -quarterX);
						const sy = y + (k & 2 ? quarterY : -quarterY);
						sum += skeletonElevation(skeleton, sx, sy, target, base);
					}
					// The mountains are the skeleton's; the land never sinks below the sea.
					value = Math.max(Math.min(1, target), target + share * (sum / 4 - target));
					if (shaped && share > 0) {
						shaped.target[i] = target;
						shaped.base[i] = base;
						shaped.share[i] = share;
					}
				}
			} else {
				const offshore = smoothstep(0, Math.max(params.shelfWidth, 1e-6), -distance);
				const [wx, wy] = terrain.warp(x, y, warped);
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
			if (shaped && shaped.share[i] === 0) {
				// Off the skeleton, it shaped nothing: the ground is its own.
				shaped.target[i] = value;
				shaped.base[i] = value;
			}
			if (islandsOn && distance < 0 && value > 0) islands[i] = 1;

			if (delaunay) {
				hint = delaunay.find(x, y, hint);
				siteOf[i] = hint;
			}
		}
	}

	// Islands too small to read stay shoals just below the surface.
	keepIslands(data, islands, gridWidth, gridHeight, grid.wrapX);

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
		islands,
		...(shaped ? { skeleton: shaped } : {})
	};
}

/** Mountain relief, m, from which the skeleton starts to shape the ground, and by which it does entirely. */
const MOUNTAIN_FROM = 100;
const MOUNTAIN_FULL = 600;

/** The skeleton, prepared for its elevation function; none if there is no valley. */
function skeletonFor(input: HeightInput): PreparedSkeleton | undefined {
	const skeleton = input.skeleton;
	if (!skeleton || skeleton.curves.valleys.offsets.length < 2) return undefined;
	return prepareSkeleton(skeleton.curves, {
		extent: input.extent,
		seed: skeleton.seed,
		variation: skeleton.variation
	});
}

interface HalfResolutionLand {
	value(col: number, row: number): number;
	mountain(col: number, row: number): number;
	province(col: number, row: number): number;
}

/**
 * The land less its micro-relief, on a grid of half the resolution: a point
 * at the middle of each 2 x 2 block of cells near land, from the block's mean
 * coast distance, uplift and intra-plate relief. Read back bilinearly.
 */
function halfResolutionLand(
	prepared: TerrainGrid,
	extent: HeightInput['extent']
): HalfResolutionLand {
	const { width, height, mask, coast, terrain, grid } = prepared;
	const wrap = grid.wrapX;
	const halfWidth = Math.ceil(width / 2);
	const halfHeight = Math.ceil(height / 2);
	const value = new Float32Array(halfWidth * halfHeight);
	const mountain = new Float32Array(halfWidth * halfHeight);
	const province = new Float32Array(halfWidth * halfHeight);
	const worldWidth = extent.maxX - extent.minX;
	const worldHeight = extent.maxY - extent.minY;
	const sample: LandSample = { value: 0, mountain: 0 };
	const cell = (c: number, r: number): number => {
		if (r < 0 || r >= height) return -1;
		if (c < 0 || c >= width) {
			if (!wrap) return -1;
			c = (c + width) % width;
		}
		return r * width + c;
	};
	for (let hr = 0; hr < halfHeight; hr++) {
		for (let hc = 0; hc < halfWidth; hc++) {
			// Only blocks within a cell of land are read.
			let near = false;
			for (let r = 2 * hr - 1; r <= 2 * hr + 2 && !near; r++) {
				for (let c = 2 * hc - 1; c <= 2 * hc + 2; c++) {
					const i = cell(c, r);
					if (i >= 0 && mask[i]! >= 0.5) {
						near = true;
						break;
					}
				}
			}
			if (!near) continue;
			let distance = 0;
			let tectonic = 0;
			let hot = 0;
			let suture = 0;
			let n = 0;
			for (let r = 2 * hr; r <= 2 * hr + 1; r++) {
				for (let c = 2 * hc; c <= 2 * hc + 1; c++) {
					if (r >= height || c >= width) continue;
					const i = r * width + c;
					distance += coast[i]!;
					tectonic += prepared.tectonics ? prepared.tectonics[i]! : 0;
					hot += prepared.hotspot ? prepared.hotspot[i]! : 0;
					suture += prepared.suture ? prepared.suture[i]! : 0;
					n++;
				}
			}
			const x = extent.minX + (Math.min(2 * hc + 1, width - 0.5) / width) * worldWidth;
			const y = extent.minY + (Math.min(2 * hr + 1, height - 0.5) / height) * worldHeight;
			terrain.landCore(x, y, Math.max(0, distance / n), tectonic / n, hot / n, suture / n, sample);
			const k = hr * halfWidth + hc;
			value[k] = sample.value;
			mountain[k] = sample.mountain;
			province[k] = sample.province ?? 0;
		}
	}
	// A cell's centre in half-grid units: cell 2k lies a quarter before point k.
	const read = (data: Float32Array, col: number, row: number): number => {
		const u = (col - 0.5) / 2;
		const v = Math.max(0, Math.min(halfHeight - 1, (row - 0.5) / 2));
		const r0 = Math.floor(v);
		const r1 = Math.min(halfHeight - 1, r0 + 1);
		const fv = v - r0;
		let c0: number;
		let c1: number;
		let fu: number;
		if (wrap) {
			c0 = Math.floor(u);
			fu = u - c0;
			c1 = (c0 + 1) % halfWidth;
			c0 = (c0 + halfWidth) % halfWidth;
		} else {
			const clamped = Math.max(0, Math.min(halfWidth - 1, u));
			c0 = Math.floor(clamped);
			c1 = Math.min(halfWidth - 1, c0 + 1);
			fu = clamped - c0;
		}
		const top = data[r0 * halfWidth + c0]! * (1 - fu) + data[r0 * halfWidth + c1]! * fu;
		const bottom = data[r1 * halfWidth + c0]! * (1 - fu) + data[r1 * halfWidth + c1]! * fu;
		return top * (1 - fv) + bottom * fv;
	};
	return {
		value: (col, row) => read(value, col, row),
		mountain: (col, row) => read(mountain, col, row),
		province: (col, row) => read(province, col, row)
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
