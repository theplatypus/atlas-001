import { nearestSite, siteFinder, siteNetOf } from '../../geometry/sphericalVoronoi.js';
import type { RegionSites } from '../../geometry/sphericalVoronoi.js';
import type { Position } from '../../geometry/geometry.js';
import { smoothstep } from '../noise.js';
import { edgeSink, edgeWidth } from '../closedEdges.js';
import type { HeightInput, HeightOutput } from './types.js';
import { createTerrain, prepareTerrainGrid } from './landTerrain.js';
import type { LandSample, Terrain, TerrainGrid } from './landTerrain.js';
import { SIDES } from '../../fields/directions.js';
import { CubeSphereGrid } from '../../fields/cubeSphere.js';
import {
	asLonLat,
	atWorldEdge,
	cubeSphereGrid,
	gridOf,
	gridOfShape,
	newLocated,
	readBetween
} from '../../fields/grid.js';
import type { FieldGrid, GridSpec } from '../../fields/grid.js';
import { LonLatGrid } from '../../fields/lonLatGrid.js';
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
	const { grid } = prepared;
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
			grid: prepared.grid.spec,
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
		value: halfRows.value as Float32Array,
		mountain: halfRows.mountain as Float32Array,
		province: halfRows.province as Float32Array
	};
	const skeleton = yield* skeletonFor(input);
	const weight = skeleton ? computeDomain(prepared).weight : undefined;
	const siteNet = input.regionsOnSphere ? siteNetOf(input.sites) : undefined;
	const shared: HeightRowsShared = {
		terrain,
		grid: prepared.grid.spec,
		coast: prepared.coast,
		...optional,
		...arcOptional,
		half,
		...(skeleton ? { skeleton, weight } : {}),
		edgeReach:
			input.closedEdges && input.params.islandsOffEdges === true && hasFrame(grid)
				? edgeWidth(extent, input.sites.length / 2)
				: 0,
		sites: input.sites,
		...(siteNet ? { siteNet } : {})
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
export interface HeightRowsShared extends RegionSites {
	terrain: TerrainSpec;
	grid: GridSpec;
	coast: Float32Array;
	tectonics?: Float32Array;
	hotspot?: Float32Array;
	arc?: Float32Array;
	half: HalfLandGrid;
	skeleton?: PreparedSkeleton;
	weight?: Float32Array;
	/** How far from the frame islands start to sink, in world units; 0 where they may reach it. */
	edgeReach: number;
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
	const { coast, weight, edgeReach } = shared;
	const { params } = shared.terrain;
	const grid = gridOf(shared.grid);
	const sphere = grid instanceof CubeSphereGrid ? grid : undefined;
	const flat = sphere ? undefined : asLonLat(grid);
	const gridWidth = grid.columns;
	// Every query writes to the skeleton's scratch: each thread has its own.
	let skeleton = memo.get('skeleton') as PreparedSkeleton | undefined;
	if (!skeleton && shared.skeleton) {
		skeleton = forThread(shared.skeleton);
		memo.set('skeleton', skeleton);
	}
	const terrain = terrainFor(shared.terrain, memo);
	let half = memo.get('half') as HalfResolutionLand | undefined;
	if (!half) {
		half = halfReader(shared.half, grid);
		memo.set('half', half);
	}
	const siteCount = shared.sites.length / 2;
	let finder = memo.get('sites') as ReturnType<typeof siteFinder> | undefined;
	if (!finder && siteCount > 0) {
		finder = siteFinder(shared);
		memo.set('sites', finder);
	}
	const tectonics = shared.tectonics;
	const hotspotField = shared.hotspot;
	const arcField = shared.arc;
	const { tectonicWeight, rangeShare, hotspotHeight, arcHeight, islandsOn } = terrain;
	const quarterX = flat ? flat.columnDegrees / 4 : 0;
	const quarterY = flat ? flat.cellHeight / 4 : 0;
	const place: Position = [0, 0];
	const towards: [number, number, number] = [0, 0, 0];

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
	// definition of a Voronoi cell, found in this pass.
	const siteOf = new Int32Array(cells).fill(-1);
	const nearest = finder?.();
	const net = sphere && shared.siteNet;
	let site = 0;

	for (let row = from; row < to; row++) {
		let y = flat ? flat.latitude(row) : 0;
		for (let col = 0; col < gridWidth; col++) {
			const i = row * gridWidth + col;
			const o = i - offset;
			let x: number;
			if (flat) x = flat.longitude(col);
			else [x, y] = sphere!.lonLatOf(i, place);
			const distance = coast[i]!;
			const tectonic = tectonics ? tectonics[i]! : 0;
			let value: number;
			// What each kind of volcano adds to the sea floor here.
			let hotAdded = 0;
			let arcAdded = 0;
			// What the drowned relief adds near a coast.
			let coastAdded = 0;
			if (distance >= 0) {
				value = half.value(i) + terrain.micro(x, y, distance, half.province(i));
				if (skeleton && weight && weight[i]! > 0) {
					const target = Math.min(value, params.maxElevation);
					const base = Math.max(0, Math.min(target, value - half.mountain(i)));
					// Where the mountains add little, the ground is the plains' own.
					const share = weight[i]! * smoothstep(MOUNTAIN_FROM, MOUNTAIN_FULL, target - base);
					let sum = 0;
					for (let k = 0; k < 4; k++) {
						let sx = x + (k & 1 ? quarterX : -quarterX);
						let sy = y + (k & 2 ? quarterY : -quarterY);
						if (sphere)
							[sx, sy] = sphere.lonLatWithin(i, k & 1 ? 0.25 : -0.25, k & 2 ? 0.25 : -0.25, place);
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
				const sunk = flat && edgeReach > 0 ? edgeSink(flat, i, edgeReach) : 0;
				const basin = terrain.basin(x, y);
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
					coastAdded = terrain.drowned(x, y, half.province(i), -distance);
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

			if (net) {
				const [vx, vy, vz] = sphere!.directionOf(i, towards);
				siteOf[o] = site = nearestSite(net, vx, vy, vz, site);
			} else if (nearest) siteOf[o] = nearest(x, y);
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
		cutChannels(data, islands, prepared.mask, grid);
	}
	// Islands too small to read stay shoals just below the surface.
	keepIslands(data, islands, grid);

	// The rock the skeleton cut out of the ranges settles where the ground
	// levels out, last of all: islands and shoals stand by now.
	const { runoff } = input;
	const deposited =
		shaped && input.skeleton && (input.params.deposition ?? 0) > 0
			? deposit({
					grid,
					elevation: data,
					mask: prepared.mask,
					target: shaped.target,
					share: shaped.share,
					curves: input.skeleton.curves,
					...(runoff
						? {
								runoff: {
									data: runoff.data,
									grid: gridOfShape(input.extent, runoff.width, runoff.height)
								}
							}
						: {}),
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
	// Cells of a cube-sphere are nearly equal, but not quite: each counts by its ground.
	const sphere = grid instanceof CubeSphereGrid ? grid : undefined;
	for (let i = 0; i < data.length; i++) {
		const value = data[i]!;
		if (value < min) min = value;
		if (value > max) max = value;
		const site = siteOf[i]!;
		if (site < 0) continue;
		if (value < regionMin[site]!) regionMin[site] = value;
		if (value > regionMax[site]!) regionMax[site] = value;
		const counts = sphere ? sphere.areaKm2(i) : 1;
		regionSum[site] = regionSum[site]! + value * counts;
		regionCount[site] = regionCount[site]! + counts;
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

/** Whether the world ends at its grid's edges. A planet's first and last rows are no frame. */
const hasFrame = (grid: FieldGrid): boolean => grid instanceof LonLatGrid && !grid.wrapX;

/** The land less its micro-relief, on a grid of half the resolution. */
interface HalfLandGrid {
	value: Float32Array;
	mountain: Float32Array;
	province: Float32Array;
}

interface HalfResolutionLand {
	value(i: number): number;
	mountain(i: number): number;
	province(i: number): number;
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
	grid: FieldGrid
): void {
	const framed = hasFrame(grid);
	for (let i = 0; i < grid.cellCount; i++) {
		if (islands[i] !== ISLAND_COASTAL) continue;
		let cut = framed && atWorldEdge(grid, i);
		for (let d = 1; d <= 8 && !cut; d++) {
			const j = grid.neighbour(i, d);
			cut = j >= 0 && mask[j]! >= 0.5;
		}
		if (cut) {
			islands[i] = 0;
			data[i] = SHOAL_DEPTH;
		}
	}
}

/** What the half-resolution land is computed from. */
export interface HalfLandShared {
	terrain: TerrainSpec;
	/** The full grid the halves are taken of. */
	grid: GridSpec;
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
	const { mask, coast } = shared;
	const grid = gridOf(shared.grid);
	const { columns: width, rows: height } = grid;
	const { extent } = shared.terrain;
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
	const bandReach = terrain.coastalAmount > 0 ? terrain.islandBand + 2 * grid.cellSize : -1;
	// A cube-sphere's faces have an even number of cells to a side, so the
	// blocks are the cells of one of half the size.
	const halves = grid instanceof CubeSphereGrid ? cubeSphereGrid(halfWidth) : undefined;
	const place: Position = [0, 0];
	/** Whether a cell or one of its neighbours is land. */
	const besideLand = (i: number): boolean => {
		if (mask[i]! >= 0.5) return true;
		const edge = grid.onEdge(i);
		for (let d = 1; d <= 8; d++) {
			const j = edge ? grid.edgeNeighbour(i, d) : i + grid.offsets[d]!;
			if (j >= 0 && mask[j]! >= 0.5) return true;
		}
		return false;
	};
	for (let hr = from; hr < to; hr++) {
		for (let hc = 0; hc < halfWidth; hc++) {
			// Only blocks within a cell of land are read.
			let near = false;
			for (let r = 2 * hr; r <= 2 * hr + 1 && r < height && !near; r++) {
				for (let c = 2 * hc; c <= 2 * hc + 1 && c < width && !near; c++) {
					near = besideLand(r * width + c);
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
			let x = extent.minX + (Math.min(2 * hc + 1, width - 0.5) / width) * worldWidth;
			let y = extent.minY + (Math.min(2 * hr + 1, height - 0.5) / height) * worldHeight;
			if (halves) [x, y] = halves.lonLatOf(hr * halfWidth + hc, place);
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

/** Reads a half-resolution grid bilinearly at the cells of the full grid. */
function halfReader(half: HalfLandGrid, grid: FieldGrid): HalfResolutionLand {
	const at = newLocated();
	let located = -1;
	const read = (data: Float32Array, i: number): number => {
		if (i !== located) grid.locateInHalf((located = i), at);
		return readBetween(data, at);
	};
	return {
		value: (i) => read(half.value, i),
		mountain: (i) => read(half.mountain, i),
		province: (i) => read(half.province, i)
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
function keepIslands(data: Float32Array, islands: Uint8Array, grid: FieldGrid): number {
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
			for (const d of SIDES) {
				const j = grid.neighbour(i, d);
				if (j >= 0 && islands[j] && !seen[j]) {
					seen[j] = 1;
					stack.push(j);
				}
			}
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
