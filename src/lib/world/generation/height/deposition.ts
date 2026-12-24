import { burnValleys } from '../../skeleton/burn.js';
import type { SkeletonCurves } from '../../skeleton/curves.js';
import { KM_PER_DEGREE, sampleGrid } from '../../skeleton/domain.js';
import { lonLatGrid } from '../../fields/grid.js';
import type { WorldExtent } from '../../model/types.js';
import {
	followRoute,
	priorityFlood,
	receiverOf,
	steepestDescent,
	stepLength,
	wrapColumn
} from '../flow/computeFlow.js';
import type { RoutingGrid } from '../flow/computeFlow.js';
import { DIRECTION_COL, DIRECTION_ROW } from '../flow/types.js';
import type { GridGeometry } from '../gridGeometry.js';
import { hypot } from '../../geometry/hypot.js';

/**
 * Share of the rock eroded from the mountains that settles on the way down or
 * at the coast. The rest was dissolved, or carried off long ago.
 */
export const DELIVERY = 0.05;
/**
 * Sediment a river of 1 km² of reference runoff carries down a slope of 1,
 * in m·km²: the higher, the gentler and thinner the fills.
 */
export const TRANSPORT = 1e6;
/**
 * How much more of it a river carries between valley walls than spread over
 * open ground: why fans start where valleys open.
 */
export const CONFINEMENT = 20;
/** How the load a river can carry grows with its water. */
const WATER_EXPONENT = 0.5;
/** Rounds of fluxes, then heights: the second sees what the first settled. */
const ROUNDS = 2;
/** How many cells up its river a cell's sediment may be as high as. */
const SOURCE_CELLS = 3;
/** Fall left across a filled hollow, per cell, m. */
const FILL_EPSILON = 0.01;
/** Runoff of a cell that counts as its whole area, mm a year. */
const REFERENCE_RUNOFF = 450;
/** The driest ground still sends this share of its area's water. */
const LEAST_WATER = 0.02;
/** How high a delta lobe stands above the sea, m. */
export const LOBE_TOP = 3;
/** Deepest sea floor a lobe is built on, m: about the edge of a shelf. */
export const LOBE_DEPTH = 120;
/** How far a lobe reaches from its outlet, in cells. */
export const LOBE_REACH = 6;
/**
 * What of the load reaching the sea it takes to raise a lobe's ground by the
 * same volume: most of a delta is the slope it builds under water.
 */
const LOBE_FOUNDATION = 30;
/** What a cell's distance from the outlet counts for against its depth, m: enough for a lobe, not a fringe. */
const LOBE_DISTANCE = 30;
/** Passes that spread a fill to the lower ground beside it, and how much of the difference each moves. */
const SPREAD_PASSES = 6;
const SPREAD_RATE = 0.5;
/** Fewest cells of a lobe. */
const LOBE_CELLS = 2;

export interface DepositionInput {
	extent: WorldExtent;
	width: number;
	height: number;
	geometry: GridGeometry;
	/** The stored elevation, m. */
	elevation: Float32Array;
	/** The land mask, 1 for land: lobes grow off its coast alone. */
	mask: Float32Array;
	/** The elevation the ranges rose to before the skeleton cut them, m. */
	target: Float32Array;
	/** Share of the skeleton in each cell, 0 to 1: above 0 in the mountains. */
	share: Float32Array;
	/** The valleys sediment runs down in the mountains. */
	curves: SkeletonCurves;
	/** Runoff of the climate before the relief, mm a year, on a grid of its own. */
	runoff?: { data: Float32Array; width: number; height: number };
	/** "Deposition", 0 to 3. */
	deposition: number;
}

export interface DepositionOutput {
	/** Thickness of sediment laid on each cell, m. */
	sediment: Float32Array;
	/** 1 on the sea cells a delta lobe raised into land. */
	deltaLand: Uint8Array;
	/** Where the sediment went, m·km². */
	budget: SedimentBudget;
}

export interface SedimentBudget {
	supplied: number;
	settled: number;
	lobes: number;
	exported: number;
}

/** The way down from each cell, as sediment takes it. */
export interface SedimentRouting {
	grid: RoutingGrid;
	/** The next cell down, or -1. */
	receiver: Int32Array;
	/** Cells the flood reached, lowest first; read backwards, every cell comes before the one below it. */
	order: Int32Array;
	reached: number;
	direction: Float32Array;
	filled: Float32Array;
	/** The elevation with the valleys burned in. */
	surface: Float32Array;
	/** Where a valley was burned in. */
	burned: Uint8Array;
}

/**
 * Routes the grid as the flow stage does, down the skeleton's valleys in the
 * mountains, but without its wander: what settles must not hang on chance.
 */
export function routeSediment(
	input: Pick<DepositionInput, 'extent' | 'width' | 'height' | 'geometry' | 'elevation' | 'curves'>
): SedimentRouting {
	const { extent, width, height, geometry, elevation } = input;
	const cells = width * height;
	const landMask = new Float32Array(cells);
	for (let i = 0; i < cells; i++) landMask[i] = elevation[i]! > 0 ? 1 : 0;
	const grid: RoutingGrid = { ...geometry, width, height, landMask };
	const { bed, route } = burnValleys(input.curves, extent, width, height);
	const surface = new Float32Array(elevation);
	const burned = new Uint8Array(cells);
	for (let i = 0; i < cells; i++) {
		if (bed[i]! === Infinity) continue;
		burned[i] = 1;
		if (bed[i]! < surface[i]!) surface[i] = bed[i]!;
	}
	const { filled, order, reached } = priorityFlood(grid, surface, FILL_EPSILON, true, true);
	const direction = steepestDescent(grid, filled, 0, 0);
	followRoute(grid, direction, route, order, reached);
	const receiver = new Int32Array(cells).fill(-1);
	for (let k = 0; k < reached; k++) {
		const i = order[k]!;
		if (landMask[i]! >= 0.5) receiver[i] = receiverOf(grid, i, direction[i]!);
	}
	return { grid, receiver, order, reached, direction, filled, surface, burned };
}

/** A closed hollow: its cells, lowest first, and the height it spills at. */
interface Basin {
	exit: number;
	spill: number;
	cells: number[];
}

/**
 * The hollows the flood filled. Water in one always leaves through a single
 * cell, its exit: a filled cell draining to another filled cell shares its
 * hollow, so each is a tree of cells down to its exit. Ground above the
 * flood is in none, though a valley burned into it may lie below the rim.
 */
export function findBasins(routing: SedimentRouting, elevation: Float32Array) {
	const { grid, receiver, order, reached, filled } = routing;
	const of = new Int32Array(filled.length).fill(-1);
	const basins: Basin[] = [];
	for (let k = 0; k < reached; k++) {
		const i = order[k]!;
		if (grid.landMask[i]! < 0.5 || filled[i]! - elevation[i]! <= 1e-3) continue;
		const j = receiver[i]!;
		if (j >= 0 && of[j]! >= 0) {
			of[i] = of[j]!;
			basins[of[i]!]!.cells.push(i);
		} else {
			of[i] = basins.length;
			// The rim it spills over is the cell its water runs to.
			basins.push({ exit: i, spill: j >= 0 ? filled[j]! : filled[i]!, cells: [i] });
		}
	}
	for (const { cells } of basins) cells.sort((a, b) => elevation[a]! - elevation[b]! || a - b);
	return { of, basins };
}

/**
 * The ground each cell's river comes from: the highest of the last
 * `SOURCE_CELLS` it crossed, of the biggest river at each confluence. One
 * cell alone would not do: a cell in the mountains averages crests and floor,
 * so it can stand a little lower than the next one down. A hollow's own
 * cells don't count: what is laid below it must not lift the rim it spills
 * over.
 */
function upstreamGround(
	{ receiver, order, reached }: SedimentRouting,
	elevation: Float32Array,
	drained: Float64Array,
	basinOf: Int32Array
): Float32Array {
	const donor = new Int32Array(elevation.length).fill(-1);
	for (let k = 0; k < reached; k++) {
		const i = order[k]!;
		const j = receiver[i]!;
		if (j >= 0 && (donor[j]! < 0 || drained[i]! > drained[donor[j]!]!)) donor[j] = i;
	}
	const ground = new Float32Array(elevation.length);
	for (let i = 0; i < ground.length; i++) {
		let highest = elevation[i]!;
		let from = donor[i]!;
		for (let n = 0; n < SOURCE_CELLS && from >= 0 && basinOf[from]! < 0; n++) {
			highest = Math.max(highest, elevation[from]!);
			from = donor[from]!;
		}
		ground[i] = highest;
	}
	return ground;
}

/**
 * Lays the rock eroded from the mountains down again.
 *
 * The load is what the skeleton cut out of the ranges. It runs down the
 * drainage, and settles where the ground is too gentle for the water to carry
 * it: each cell is raised to the slope its river needs for its load. A closed
 * hollow keeps all that reaches it, up to its rim. What reaches the sea builds
 * land off the shore where that is shallow, or is lost to the deep.
 *
 * It is not a landscape evolving through time: two rounds of loads and slopes
 * stand for the surface such a landscape would settle to.
 */
export function deposit(input: DepositionInput): DepositionOutput {
	const { extent, width, height, geometry, elevation, target, share } = input;
	const cells = width * height;
	const routing = routeSediment(input);
	const { grid, receiver, order, reached, direction, burned } = routing;
	const { landMask } = grid;

	const rowArea = new Float64Array(height);
	for (let row = 0; row < height; row++) {
		rowArea[row] = geometry.cellWidth[row]! * geometry.cellHeight * KM_PER_DEGREE ** 2;
	}
	const areaOf = (i: number): number => rowArea[(i / width) | 0]!;

	const supply = new Float64Array(cells);
	const water = new Float64Array(cells);
	const delivery = Math.max(0, input.deposition) * DELIVERY;
	const { runoff } = input;
	const runoffGrid = runoff && lonLatGrid(extent, runoff.width, runoff.height);
	for (let row = 0; row < height; row++) {
		const y = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			if (landMask[i]! < 0.5) continue;
			const x = extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX);
			const wet = runoff ? sampleGrid(runoff.data, runoffGrid!, x, y) / REFERENCE_RUNOFF : 1;
			water[i] = rowArea[row]! * Math.max(LEAST_WATER, wet);
			supply[i] = delivery * Math.max(0, target[i]! - elevation[i]!) * rowArea[row]!;
		}
	}
	// Upstream first, so each cell's water is whole before it is passed on.
	const drained = water;
	for (let k = reached - 1; k >= 0; k--) {
		const i = order[k]!;
		if (receiver[i]! >= 0) drained[receiver[i]!] = drained[receiver[i]!]! + drained[i]!;
	}
	const { of: basinOf, basins } = findBasins(routing, elevation);
	/** The cells hollows spill over: raising one would deepen its hollow. */
	const rim = new Uint8Array(cells);
	for (const { exit } of basins) if (receiver[exit]! >= 0) rim[receiver[exit]!] = 1;
	const ceiling = upstreamGround(routing, elevation, drained, basinOf);

	/** The load reaching each cell, its own included, m·km². */
	const load = new Float64Array(cells);
	/** What settles on each cell, m·km². */
	const settled = new Float64Array(cells);

	/** Lays `volume` in a hollow, lowest ground first and never above its rim; returns what does not fit. */
	const fillBasin = ({ cells: members, spill }: Basin, volume: number): number => {
		let level = elevation[members[0]!]!;
		let area = 0;
		let left = volume;
		let n = 0;
		while (n < members.length && level < spill && left > 0) {
			while (n < members.length && elevation[members[n]!]! <= level) area += areaOf(members[n++]!);
			const next = Math.min(spill, n < members.length ? elevation[members[n]!]! : spill);
			const rise = Math.min(next - level, left / area);
			left -= rise * area;
			if (rise < next - level) {
				level += rise;
				break;
			}
			level = next;
		}
		for (const i of members) settled[i] = Math.max(0, level - elevation[i]!) * areaOf(i);
		return Math.max(0, left);
	};

	/** Carries the load down, leaving on each cell no more than reaches it. */
	const carry = (): void => {
		load.set(supply);
		for (let k = reached - 1; k >= 0; k--) {
			const i = order[k]!;
			if (landMask[i]! < 0.5) continue;
			let on = load[i]!;
			const b = basinOf[i]!;
			if (b < 0) {
				settled[i] = Math.min(settled[i]!, on);
				on -= settled[i]!;
			} else if (basins[b]!.exit === i) {
				on = fillBasin(basins[b]!, on);
			}
			const j = receiver[i]!;
			if (j >= 0) load[j] = load[j]! + on;
			else lost += on;
		}
	};

	let lost = 0;
	for (let round = 0; round < ROUNDS; round++) {
		carry();
		for (let k = 0; k < reached; k++) {
			const i = order[k]!;
			if (landMask[i]! < 0.5 || basinOf[i]! >= 0) continue;
			const j = receiver[i]!;
			settled[i] = 0;
			if (j < 0 || rim[i] || load[i]! <= 0) continue;
			// A burned valley's cell below its receiver: crests averaged into the
			// grid stand in the way, not ground to fill.
			if (burned[i] && elevation[j]! > elevation[i]!) continue;
			const area = areaOf(i);
			const below = landMask[j]! < 0.5 ? 0 : elevation[j]! + settled[j]! / areaOf(j);
			const confined = 1 + (CONFINEMENT - 1) * Math.min(1, 2 * share[i]!);
			const slope = load[i]! / (TRANSPORT * confined * drained[i]! ** WATER_EXPONENT);
			const metres = stepLength(grid, (i / width) | 0, direction[i]!) * KM_PER_DEGREE * 1000;
			// Up to its graded slope, but never above the ground its river comes from.
			const top = Math.min(below + slope * metres, ceiling[i]!);
			const rise = top - elevation[i]!;
			settled[i] = Math.min(Math.max(0, rise) * area, load[i]!);
		}
	}
	lost = 0;
	carry();
	spread(input, routing, (i) => basinOf[i]! < 0 && !rim[i], settled, areaOf);

	const sediment = new Float32Array(cells);
	let onLand = 0;
	for (let i = 0; i < cells; i++) {
		if (settled[i]! <= 0) continue;
		onLand += settled[i]!;
		sediment[i] = settled[i]! / areaOf(i);
	}
	const { deltaLand, lobes, exported } = buildLobes(input, routing, load, sediment, areaOf);
	return {
		sediment,
		deltaLand,
		budget: { supplied: sum(supply), settled: onLand, lobes, exported: exported + lost }
	};
}

/**
 * Spreads the fills over the lower ground beside them, on the open plains: a
 * river lays its load now on one side, now on the other, so a fill is a fan
 * and not a ridge one cell wide that would dam the streams beside it. Volume
 * is kept, no cell rises above the one that feeds it, and hollows, which
 * filled level, and their rims take no part.
 */
function spread(
	{ width, height, elevation, share }: DepositionInput,
	{ grid }: SedimentRouting,
	free: (i: number) => boolean,
	settled: Float64Array,
	areaOf: (i: number) => number
): void {
	const { landMask, wrapX } = grid;
	const open = (i: number): boolean => landMask[i]! >= 0.5 && share[i]! === 0 && free(i);
	let active: number[] = [];
	for (let i = 0; i < settled.length; i++) if (settled[i]! > 0 && open(i)) active.push(i);
	const change = new Float64Array(settled.length);
	for (let pass = 0; pass < SPREAD_PASSES; pass++) {
		const touched: number[] = [];
		for (const i of active) {
			const area = areaOf(i);
			const thickness = settled[i]! / area;
			const row = (i / width) | 0;
			for (let d = 1; d <= 8; d++) {
				const nr = row + DIRECTION_ROW[d]!;
				const nc = wrapColumn((i % width) + DIRECTION_COL[d]!, width, wrapX);
				if (nr < 0 || nr >= height || nc < 0) continue;
				const j = nr * width + nc;
				if (!open(j)) continue;
				const other = settled[j]! / areaOf(j);
				const above = elevation[i]! + thickness - elevation[j]! - other;
				const step = (SPREAD_RATE / 8) * Math.min(thickness - other, above);
				if (step <= 0) continue;
				const volume = step * Math.min(area, areaOf(j));
				change[i] = change[i]! - volume;
				change[j] = change[j]! + volume;
				touched.push(j);
			}
		}
		const next = new Set(active);
		for (const j of touched) next.add(j);
		active = [...next].sort((a, b) => a - b);
		for (const i of active) {
			settled[i] = Math.max(0, settled[i]! + change[i]!);
			change[i] = 0;
		}
	}
}

const sum = (values: Float64Array): number => values.reduce((a, b) => a + b, 0);

/**
 * Builds land off the outlets of the land mask's coast with what reaches the
 * sea there: the shallowest and nearest cells first, each raised to
 * `LOBE_TOP` while the load lasts, most of which goes into its slope under
 * water. The biggest loads build first. A lobe never joins an island to the
 * mainland.
 */
function buildLobes(
	{ width, height, elevation, mask }: DepositionInput,
	{ grid, receiver, order, reached }: SedimentRouting,
	load: Float64Array,
	sediment: Float32Array,
	areaOf: (i: number) => number
): { deltaLand: Uint8Array; lobes: number; exported: number } {
	const deltaLand = new Uint8Array(width * height);
	const { landMask, wrapX } = grid;
	const outlets: number[] = [];
	/** Outlets a river of the mask's own land runs to, not an island's. */
	const mainland = new Set<number>();
	for (let k = 0; k < reached; k++) {
		const i = order[k]!;
		if (landMask[i]! < 0.5) {
			if (load[i]! > 0) outlets.push(i);
		} else if (mask[i]! >= 0.5 && receiver[i]! >= 0 && landMask[receiver[i]!]! < 0.5) {
			mainland.add(receiver[i]!);
		}
	}
	outlets.sort((a, b) => load[b]! - load[a]! || a - b);
	/** Whether an island stands beside a cell: lobes leave it its channel. */
	const besideIsland = (i: number): boolean => {
		const row = (i / width) | 0;
		for (let d = 1; d <= 8; d++) {
			const nr = row + DIRECTION_ROW[d]!;
			const nc = wrapColumn((i % width) + DIRECTION_COL[d]!, width, wrapX);
			if (nr < 0 || nr >= height || nc < 0) continue;
			const j = nr * width + nc;
			if (landMask[j]! >= 0.5 && mask[j]! < 0.5) return true;
		}
		return false;
	};
	let lobes = 0;
	let exported = 0;
	for (const outlet of outlets) {
		let left = load[outlet]!;
		const chosen: number[] = [];
		if (mainland.has(outlet)) {
			const outletRow = (outlet / width) | 0;
			const outletCol = outlet % width;
			/** Cells beside the lobe, and what each costs to take next. */
			const open = new Map<number, number>();
			const seen = new Set<number>();
			const offer = (i: number): void => {
				if (seen.has(i)) return;
				seen.add(i);
				if (landMask[i]! >= 0.5 || deltaLand[i] || elevation[i]! < -LOBE_DEPTH) return;
				if (besideIsland(i)) return;
				const dRow = ((i / width) | 0) - outletRow;
				let dCol = Math.abs((i % width) - outletCol);
				if (wrapX) dCol = Math.min(dCol, width - dCol);
				// A cell short of the reach: the outlet is itself a cell off the coast.
				const away = hypot(dRow, dCol);
				if (away <= LOBE_REACH - 1) open.set(i, LOBE_DISTANCE * away - elevation[i]!);
			};
			offer(outlet);
			while (open.size > 0) {
				let best = -1;
				let least = Infinity;
				for (const [i, cost] of open) {
					if (cost < least || (cost === least && i < best)) [best, least] = [i, cost];
				}
				const volume = LOBE_FOUNDATION * (LOBE_TOP - elevation[best]!) * areaOf(best);
				if (volume > left) break;
				open.delete(best);
				left -= volume;
				chosen.push(best);
				const row = (best / width) | 0;
				for (let d = 1; d <= 8; d++) {
					const nr = row + DIRECTION_ROW[d]!;
					const nc = wrapColumn((best % width) + DIRECTION_COL[d]!, width, wrapX);
					if (nr >= 0 && nr < height && nc >= 0) offer(nr * width + nc);
				}
			}
		}
		if (chosen.length < LOBE_CELLS) {
			exported += load[outlet]!;
			continue;
		}
		let built = 0;
		for (const i of chosen) {
			deltaLand[i] = 1;
			sediment[i] = LOBE_TOP - elevation[i]!;
			built += sediment[i]! * areaOf(i);
		}
		lobes += built;
		exported += load[outlet]! - built;
	}
	return { deltaLand, lobes, exported };
}
