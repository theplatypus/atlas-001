import { Delaunay } from 'd3-delaunay';
import { smoothstep, toUnit } from '../noise.js';
import { erodeHeight } from './erosion.js';
import { glaciateHeight } from './glaciation.js';
import type { HeightInput, HeightOutput } from './types.js';
import { prepareTerrainGrid } from './landTerrain.js';
import type { LandSample } from './landTerrain.js';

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
 * The land terrain itself comes from `landTerrain.ts`, which the relief
 * skeleton builds on too.
 * Last, the water that drains the land wears it down (`erodeHeight`):
 * valleys cut back into ranges where much water gathers. Then glaciers carve
 * the ranges above the snowline (`glaciateHeight`) into broad troughs with
 * basins, and the region statistics are taken from the worn ground.
 *
 * This module is imported by both the inline generator and the worker, so it
 * must stay free of DOM and world-model dependencies.
 */
export function computeHeight(input: HeightInput): HeightOutput {
	const started = Date.now();
	const { extent, params } = input;
	const prepared = prepareTerrainGrid(input);
	const { width: gridWidth, height: gridHeight, grid, mask, coast, terrain } = prepared;
	const worldWidth = extent.maxX - extent.minX;
	const worldHeight = extent.maxY - extent.minY;
	const tectonics = prepared.tectonics;
	const hotspotField = prepared.hotspot;
	const sutureField = prepared.suture;
	const { tectonicWeight, rangeShare, hotspotHeight, islandsOn, fbmParams } = terrain;
	const octaves = terrain.octaves;
	const basinNoise = terrain.basinNoise;
	const warped: [number, number] = [0, 0];
	const sample: LandSample = { value: 0, mountain: 0 };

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
			const tectonic = tectonics ? tectonics[i]! : 0;
			let value: number;
			if (distance >= 0) {
				value = terrain.land(
					x,
					y,
					distance,
					tectonic,
					hotspotField ? hotspotField[i]! : 0,
					sutureField ? sutureField[i]! : 0,
					sample
				).value;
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
