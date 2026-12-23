import { Delaunay } from 'd3-delaunay';
import { smoothstep, toUnit } from '../noise.js';
import type { HeightInput, HeightOutput } from './types.js';
import { createTerrain, prepareTerrainGrid } from './landTerrain.js';
import type { LandSample, Terrain, TerrainGrid } from './landTerrain.js';
import { runInline } from '../../parallel/rows.js';
import type { RowKernel, RowOutput, RowSteps } from '../../parallel/rows.js';
import { deposit } from './deposition.js';
import { computeDomain } from '../../skeleton/domain.js';
import { forThread, prepareSkeletonSteps, skeletonElevation } from '../../skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../skeleton/evaluate.js';
import { ISLAND_ARC, ISLAND_COASTAL, ISLAND_HOTSPOT } from '../../model/types.js';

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
	return runInline(heightSteps(input));
}

/**
 * The computation as passes of rows, to run inline or by bands on a pool of
 * threads (`runRows`): the same field to the bit either way, since no row
 * reads another's.
 */
export function* heightSteps(input: HeightInput): RowSteps<HeightOutput> {
	const started = Date.now();
	const { extent } = input;
	const prepared = prepareTerrainGrid(input);
	const terrain: TerrainSpec = {
		seed: input.seed,
		extent,
		params: input.params,
		cellSize: prepared.cellSize,
		hasTectonics: Boolean(input.tectonics),
		hasIntraplate: Boolean(
			input.hotspotRelief && input.sutureRelief && input.intraplateWidth && input.intraplateHeight
		)
	};
	const optional = {
		...(prepared.tectonics ? { tectonics: prepared.tectonics } : {}),
		...(prepared.hotspot ? { hotspot: prepared.hotspot } : {})
	};
	const arcOptional = prepared.arc ? { arc: prepared.arc } : {};
	const halfWidth = Math.ceil(prepared.width / 2);
	const halfHeight = Math.ceil(prepared.height / 2);
	const memo = (): Map<string, unknown> => new Map([['terrain', prepared.terrain]]);
	const halfRows = yield {
		name: 'halfLandRows',
		kernel: halfLandRows as RowKernel<never>,
		shared: {
			terrain,
			extent,
			width: prepared.width,
			height: prepared.height,
			wrap: prepared.grid.wrapX,
			mask: prepared.mask,
			coast: prepared.coast,
			...optional,
			...(prepared.suture ? { suture: prepared.suture } : {})
		} satisfies HalfLandShared,
		rows: halfHeight,
		width: halfWidth,
		memo: memo()
	};
	const half: HalfLandGrid = {
		width: halfWidth,
		height: halfHeight,
		wrap: prepared.grid.wrapX,
		value: halfRows.value as Float32Array,
		mountain: halfRows.mountain as Float32Array,
		province: halfRows.province as Float32Array
	};
	const skeleton = yield* skeletonFor(input);
	const weight = skeleton ? computeDomain(prepared, extent).weight : undefined;
	const shared: HeightRowsShared = {
		terrain,
		width: prepared.width,
		height: prepared.height,
		coast: prepared.coast,
		...optional,
		...arcOptional,
		half,
		...(skeleton ? { skeleton, weight } : {}),
		edgeWidth:
			input.closedEdges && input.params.islandsOffEdges === true && !prepared.grid.wrapX
				? edgeWidth(extent, input.sites)
				: 0,
		sites: input.sites
	};
	const rows = yield {
		name: 'heightRows',
		kernel: heightRows as RowKernel<never>,
		shared,
		rows: prepared.height,
		width: prepared.width,
		memo: new Map<string, unknown>([...memo(), ['skeleton', skeleton]])
	};
	return finishHeight(input, { prepared, shared }, rows, started);
}

/** What the terrain is built from on any thread: `createTerrain`'s arguments. */
export interface TerrainSpec {
	seed: string;
	extent: HeightInput['extent'];
	params: HeightInput['params'];
	cellSize: number;
	hasTectonics: boolean;
	hasIntraplate: boolean;
}

/** The terrain `spec` describes, built once per thread and job. */
function terrainFor(spec: TerrainSpec, memo: Map<string, unknown>): Terrain {
	let terrain = memo.get('terrain') as Terrain | undefined;
	if (!terrain) {
		terrain = createTerrain(
			spec.seed,
			spec.extent,
			spec.params,
			spec.cellSize,
			spec.hasTectonics,
			spec.hasIntraplate
		);
		memo.set('terrain', terrain);
	}
	return terrain;
}

/** What the rows are computed from: plain values, sent as they are to other threads. */
export interface HeightRowsShared {
	terrain: TerrainSpec;
	width: number;
	height: number;
	coast: Float32Array;
	tectonics?: Float32Array;
	hotspot?: Float32Array;
	arc?: Float32Array;
	half: HalfLandGrid;
	skeleton?: PreparedSkeleton;
	weight?: Float32Array;
	/** How far from the frame islands start to sink, in world units; 0 where they may reach it. */
	edgeWidth: number;
	sites: Float64Array;
}

interface HeightJob {
	prepared: TerrainGrid;
	shared: HeightRowsShared;
}

/**
 * Rows `from` to `to - 1` of the elevation field, and of what goes with it:
 * the skeleton's share, the island candidates and each cell's region.
 */
export function heightRows(
	shared: HeightRowsShared,
	from: number,
	to: number,
	memo: Map<string, unknown>
): RowOutput {
	const { width: gridWidth, height: gridHeight, coast, weight, edgeWidth } = shared;
	const { extent, params } = shared.terrain;
	// Every query writes to the skeleton's scratch: each thread has its own.
	let skeleton = memo.get('skeleton') as PreparedSkeleton | undefined;
	if (!skeleton && shared.skeleton) {
		skeleton = forThread(shared.skeleton);
		memo.set('skeleton', skeleton);
	}
	const terrain = terrainFor(shared.terrain, memo);
	let half = memo.get('half') as HalfResolutionLand | undefined;
	if (!half) {
		half = halfReader(shared.half);
		memo.set('half', half);
	}
	const siteCount = shared.sites.length / 2;
	let delaunay = memo.get('delaunay') as Delaunay<number> | undefined;
	if (!delaunay && siteCount > 0) {
		delaunay = new Delaunay(shared.sites);
		memo.set('delaunay', delaunay);
	}
	const worldWidth = extent.maxX - extent.minX;
	const worldHeight = extent.maxY - extent.minY;
	const tectonics = shared.tectonics;
	const hotspotField = shared.hotspot;
	const arcField = shared.arc;
	const { tectonicWeight, rangeShare, hotspotHeight, arcHeight, islandsOn, fbmParams } = terrain;
	const basinNoise = terrain.basinNoise;
	const warped: [number, number] = [0, 0];
	const quarterX = worldWidth / gridWidth / 4;
	const quarterY = worldHeight / gridHeight / 4;

	const cells = (to - from) * gridWidth;
	const offset = from * gridWidth;
	const data = new Float32Array(cells);
	const shaped = skeleton
		? {
				target: new Float32Array(cells),
				base: new Float32Array(cells),
				share: new Float32Array(cells)
			}
		: undefined;
	// Sea cells raised above the sea, kept once they form islands, each
	// marked with the origin of what raised it most.
	const islands = new Uint8Array(cells);

	// Each cell belongs to the region whose site is nearest, which is the
	// definition of a Voronoi cell, found in this pass: walking row-major makes
	// the previous result a good search hint.
	const siteOf = new Int32Array(cells).fill(-1);
	let hint = 0;

	for (let row = from; row < to; row++) {
		const y = extent.minY + ((row + 0.5) / gridHeight) * worldHeight;
		for (let col = 0; col < gridWidth; col++) {
			const i = row * gridWidth + col;
			const o = i - offset;
			const x = extent.minX + ((col + 0.5) / gridWidth) * worldWidth;
			const distance = coast[i]!;
			const tectonic = tectonics ? tectonics[i]! : 0;
			let value: number;
			// What each kind of volcano adds to the sea floor here.
			let hotAdded = 0;
			let arcAdded = 0;
			// What the drowned relief adds near a coast.
			let coastAdded = 0;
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
						shaped.target[o] = target;
						shaped.base[o] = base;
						shaped.share[o] = share;
					}
				}
				// Land is where the ground stands above the sea, for every stage
				// after this one: the land mask's land always does.
				if (value < LAND_FLOOR) value = LAND_FLOOR;
			} else {
				const offshore = smoothstep(0, Math.max(params.shelfWidth, 1e-6), -distance);
				const sunk = edgeWidth > 0 ? edgeSink(col, row, shared, edgeWidth) : 0;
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
					if (hotspotField) hotAdded = hotspotHeight * rangeShare * hotspotField[i]! * offshore;
					// Arc volcanoes behind ocean-ocean trenches, set on the floor
					// as hotspot volcanoes are.
					if (arcField) arcAdded = arcHeight * rangeShare * arcField[i]! * offshore;
					if (islandsOn) {
						// Near a closed edge, sunk clear of the frame.
						if (sunk > 0) {
							const share = sunk * rangeShare * offshore;
							hotAdded = Math.max(0, hotAdded - share * hotspotHeight);
							arcAdded = Math.max(0, arcAdded - share * arcHeight);
						}
						// The sea floor first, held under the sea as ever; then the
						// volcanoes set on it, which break the surface where a cone
						// is taller than the water is deep.
						value = Math.min(value, -5 * offshore);
						value += hotAdded + arcAdded;
					} else {
						// Seamounts: they shallow the sea, but the cap below keeps
						// every one of them under it.
						value += hotAdded + arcAdded;
						value = Math.min(value, -5 * offshore);
					}
				}
				// Coastal islands: the peaks of the relief, drowned off the coast.
				// Skipped, before any noise, where even the highest peak could not
				// reach the surface.
				const reach = terrain.drownedReach(-distance);
				if (reach > 0 && value + reach > 0) {
					coastAdded = terrain.drowned(x, y, half.province(col, row), -distance);
					if (sunk > 0) coastAdded = Math.max(0, coastAdded - sunk * reach);
					value += coastAdded;
				}
			}
			if (value > params.maxElevation) value = params.maxElevation;
			data[o] = value;
			if (shaped && shaped.share[o] === 0) {
				// Off the skeleton, it shaped nothing: the ground is its own.
				shaped.target[o] = value;
				shaped.base[o] = value;
			}
			if (distance < 0 && value > 0) {
				// Marked with what raised it most. With volcanic islands off,
				// the volcanoes are held under the sea: only the drowned relief
				// can have raised it.
				if (!islandsOn) islands[o] = ISLAND_COASTAL;
				else if (coastAdded >= hotAdded && coastAdded >= arcAdded) islands[o] = ISLAND_COASTAL;
				else islands[o] = arcAdded > hotAdded ? ISLAND_ARC : ISLAND_HOTSPOT;
			}

			if (delaunay) {
				hint = delaunay.find(x, y, hint);
				siteOf[o] = hint;
			}
		}
	}
	return { data, islands, siteOf, ...(shaped ?? {}) };
}

/** The whole field from its rows: islands kept or drowned, and each region's elevation. */
function finishHeight(
	input: HeightInput,
	job: HeightJob,
	rows: RowOutput,
	started: number
): HeightOutput {
	const { prepared, shared } = job;
	const { width: gridWidth, height: gridHeight, grid } = prepared;
	const data = rows.data as Float32Array;
	const islands = rows.islands as Uint8Array;
	const siteOf = rows.siteOf as Int32Array;
	const shaped = shared.skeleton
		? {
				target: rows.target as Float32Array,
				base: rows.base as Float32Array,
				share: rows.share as Float32Array
			}
		: undefined;
	const siteCount = shared.sites.length / 2;

	// A channel to the mainland: coastal islands never touch the land mask's
	// land, nor, on a bounded world, the frame.
	if (prepared.terrain.coastalAmount > 0) {
		cutChannels(data, islands, prepared.mask, gridWidth, gridHeight, grid.wrapX);
	}
	// Islands too small to read stay shoals just below the surface.
	keepIslands(data, islands, gridWidth, gridHeight, grid.wrapX);

	// The rock the skeleton cut out of the ranges settles where the ground
	// levels out, last of all: islands and shoals stand by now.
	const deposited =
		shaped && input.skeleton && (input.params.deposition ?? 0) > 0
			? deposit({
					extent: input.extent,
					width: gridWidth,
					height: gridHeight,
					geometry: grid,
					elevation: data,
					mask: prepared.mask,
					target: shaped.target,
					share: shaped.share,
					curves: input.skeleton.curves,
					...(input.runoff ? { runoff: input.runoff } : {}),
					deposition: input.params.deposition!
				})
			: undefined;
	if (deposited) {
		const { sediment } = deposited;
		for (let i = 0; i < data.length; i++) if (sediment[i]! > 0) data[i] = data[i]! + sediment[i]!;
	}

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
		sediment: deposited?.sediment ?? new Float32Array(data.length),
		...(deposited ? { deltaLand: deposited.deltaLand } : {}),
		width: gridWidth,
		height: gridHeight,
		octaves: prepared.terrain.octaves,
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

/**
 * Lowest elevation of a land mask cell, m. Land after the height is the ground
 * above 0 m, so the mask's land must never sit on it.
 */
export const LAND_FLOOR = 1;

/**
 * How far from a closed edge islands start to sink, in region spacings. Land
 * regions stop one region short of the frame; islands stop within one too.
 */
const EDGE_WIDTH = 0.6;

function edgeWidth(extent: HeightInput['extent'], sites: Float64Array): number {
	const area = (extent.maxX - extent.minX) * (extent.maxY - extent.minY);
	return EDGE_WIDTH * Math.sqrt(area / Math.max(sites.length / 2, 1));
}

/**
 * How far islands are sunk at a cell near a closed edge, as a share of the
 * tallest their relief can be: 1 on the frame, so none can stand there, down
 * to 0 `reach` world units in, easing in so the sea floor shows no crease
 * there. Subtracted, not multiplied: a cone less a slope
 * still has a round shore, where a cone scaled down has one along the frame.
 */
function edgeSink(
	col: number,
	row: number,
	shared: Pick<HeightRowsShared, 'terrain' | 'width' | 'height'>,
	reach: number
): number {
	const { width, height } = shared;
	const { extent } = shared.terrain;
	const dx = (Math.min(col, width - 1 - col) / width) * (extent.maxX - extent.minX);
	const dy = (Math.min(row, height - 1 - row) / height) * (extent.maxY - extent.minY);
	const near = Math.max(0, 1 - Math.min(dx, dy) / reach);
	return near * near;
}

/** Mountain relief, m, from which the skeleton starts to shape the ground, and by which it does entirely. */
const MOUNTAIN_FROM = 100;
const MOUNTAIN_FULL = 600;

/** The skeleton, prepared for its elevation function; none if there is no valley. */
function* skeletonFor(input: HeightInput): RowSteps<PreparedSkeleton | undefined> {
	const skeleton = input.skeleton;
	if (!skeleton || skeleton.curves.valleys.offsets.length < 2) return undefined;
	return yield* prepareSkeletonSteps(skeleton.curves, {
		extent: input.extent,
		seed: skeleton.seed,
		variation: skeleton.variation
	});
}

/** The land less its micro-relief, on a grid of half the resolution. */
interface HalfLandGrid {
	width: number;
	height: number;
	wrap: boolean;
	value: Float32Array;
	mountain: Float32Array;
	province: Float32Array;
}

interface HalfResolutionLand {
	value(col: number, row: number): number;
	mountain(col: number, row: number): number;
	province(col: number, row: number): number;
}

/**
 * Sets back below the sea every coastal island candidate that is one of the
 * eight neighbours of a land mask cell, and, on a bounded world, every one
 * on the frame, so each coastal island is cut off from the mainland by sea.
 */
function cutChannels(
	data: Float32Array,
	islands: Uint8Array,
	mask: Float32Array,
	width: number,
	height: number,
	wrapX: boolean
): void {
	const coastal = ISLAND_COASTAL;
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			if (islands[i] !== coastal) continue;
			let cut = !wrapX && (col === 0 || col === width - 1 || row === 0 || row === height - 1);
			for (let dr = -1; dr <= 1 && !cut; dr++) {
				const r = row + dr;
				if (r < 0 || r >= height) continue;
				for (let dc = -1; dc <= 1; dc++) {
					let c = col + dc;
					if (c < 0 || c >= width) {
						if (!wrapX) continue;
						c = (c + width) % width;
					}
					if (mask[r * width + c]! >= 0.5) {
						cut = true;
						break;
					}
				}
			}
			if (cut) {
				islands[i] = 0;
				data[i] = SHOAL_DEPTH;
			}
		}
	}
}

/** What the half-resolution land is computed from. */
export interface HalfLandShared {
	terrain: TerrainSpec;
	extent: HeightInput['extent'];
	width: number;
	height: number;
	wrap: boolean;
	mask: Float32Array;
	coast: Float32Array;
	tectonics?: Float32Array;
	hotspot?: Float32Array;
	suture?: Float32Array;
}

/**
 * Rows `from` to `to - 1` of the land less its micro-relief, on a grid of
 * half the resolution: a point at the middle of each 2 x 2 block of cells
 * near land, from the block's mean coast distance, uplift and intra-plate
 * relief. Read back bilinearly.
 */
export function halfLandRows(
	shared: HalfLandShared,
	from: number,
	to: number,
	memo: Map<string, unknown>
): RowOutput {
	const { width, height, wrap, mask, coast, extent } = shared;
	const terrain = terrainFor(shared.terrain, memo);
	const halfWidth = Math.ceil(width / 2);
	const value = new Float32Array(halfWidth * (to - from));
	const mountain = new Float32Array(halfWidth * (to - from));
	const province = new Float32Array(halfWidth * (to - from));
	const worldWidth = extent.maxX - extent.minX;
	const worldHeight = extent.maxY - extent.minY;
	const sample: LandSample = { value: 0, mountain: 0 };
	// With coastal islands, the province is also wanted over the island band,
	// a block's width beyond it so that reading it back bilinearly holds.
	const bandReach =
		terrain.coastalAmount > 0
			? terrain.islandBand + 2 * Math.max(worldWidth / width, worldHeight / height)
			: -1;
	const cell = (c: number, r: number): number => {
		if (r < 0 || r >= height) return -1;
		if (c < 0 || c >= width) {
			if (!wrap) return -1;
			c = (c + width) % width;
		}
		return r * width + c;
	};
	for (let hr = from; hr < to; hr++) {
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
			if (!near && bandReach < 0) continue;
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
					tectonic += shared.tectonics ? shared.tectonics[i]! : 0;
					hot += shared.hotspot ? shared.hotspot[i]! : 0;
					suture += shared.suture ? shared.suture[i]! : 0;
					n++;
				}
			}
			const x = extent.minX + (Math.min(2 * hc + 1, width - 0.5) / width) * worldWidth;
			const y = extent.minY + (Math.min(2 * hr + 1, height - 0.5) / height) * worldHeight;
			const k = (hr - from) * halfWidth + hc;
			if (!near) {
				// At sea in the island band: its province alone, the land 0.
				if (-distance / n <= bandReach) province[k] = terrain.provinceAt(x, y, tectonic / n);
				continue;
			}
			terrain.landCore(x, y, Math.max(0, distance / n), tectonic / n, hot / n, suture / n, sample);
			value[k] = sample.value;
			mountain[k] = sample.mountain;
			province[k] = sample.province ?? 0;
		}
	}
	return { value, mountain, province };
}

/** Reads a half-resolution grid bilinearly at a cell of the full grid. */
function halfReader(half: HalfLandGrid): HalfResolutionLand {
	const { width: halfWidth, height: halfHeight, wrap } = half;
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
		value: (col, row) => read(half.value, col, row),
		mountain: (col, row) => read(half.mountain, col, row),
		province: (col, row) => read(half.province, col, row)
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
