import { isDiagonal, SIDES } from '../../fields/directions.js';
import { gridOf } from '../../fields/grid.js';
import type { FieldGrid, GridSpec } from '../../fields/grid.js';
import { MinHeap } from '../flow/minHeap.js';
import { flowSplitter } from '../flow/mfd.js';

/**
 * The water-balance boundary: plain numbers and TypedArrays only, like the
 * flow kernel, so it can move to a worker or to Rust unchanged.
 */
export interface WaterParams {
	/**
	 * How much the climate decides where water is, 0 to 1. At 0 every cell
	 * sheds the same water and nothing evaporates, which is plain flow
	 * accumulation; at 1 runoff, losses and lake evaporation follow the climate.
	 */
	climateInfluence: number;
	/** How fast a channel loses water to dry ground: sqrt-discharge lost per cell at full aridity. */
	channelLoss: number;
	/**
	 * How deep, in metres, the water spilling out of a basin has cut its rim,
	 * for a hundred cells' worth of discharge; more water cuts deeper, as the
	 * square root. A lake sits below the cut, and a basin shallower than it
	 * drains away and keeps none.
	 */
	sillErosion: number;
}

export interface WaterInput {
	grid: GridSpec;
	/** D8 codes from flow routing; 0 for no outflow. */
	direction: Float32Array;
	/** How the flow stage shared water among lower neighbours, as `mfd.ts` codes it. */
	diffuse?: Float32Array;
	/** Elevation, and the same after depression filling, in metres. */
	elevation: Float32Array;
	filled: Float32Array;
	/** 1 on land, 0 at sea. */
	landMask: Float32Array;
	/** Annual precipitation and potential evaporation, in mm. */
	precipitation: Float32Array;
	evaporation: Float32Array | Float64Array;
	params: WaterParams;
}

export type LakeKind = 'fresh' | 'saline' | 'playa';

export interface LakeRecord {
	/**
	 * A cell to know the lake by: the one all of its basin drains through, or,
	 * for a smaller pool of a basin that holds several, the pool's lowest.
	 */
	key: number;
	kind: LakeKind;
	/** Water surface, metres. */
	level: number;
	/** Deepest point, metres below the surface. */
	depth: number;
	cells: number;
	/**
	 * Discharge reaching the lake, and leaving it, in the units of `discharge`.
	 * A basin's water is counted on the pool it drains through, or else on its
	 * biggest; the others have none.
	 */
	inflow: number;
	outflow: number;
}

export interface WaterOutput {
	/**
	 * Water passing through each cell, in cells of reference runoff: a cell
	 * of a temperate climate sheds 1, a desert cell next to nothing. With no
	 * climate influence this is exactly the flow accumulation.
	 */
	discharge: Float32Array;
	/** Index into `lakes` of the lake covering each cell, or -1. */
	lake: Int32Array;
	lakes: LakeRecord[];
	computeMs: number;
}

/**
 * Runoff of a cell that counts as one, in mm a year: about the mean of a
 * generated world's land, so the climate moves rivers about without making
 * them, on the whole, more or fewer.
 */
export const REFERENCE_RUNOFF = 450;
/** Fewer cells than this is a pond the map cannot draw. */
export const MIN_LAKE_CELLS = 3;
/**
 * A hollow shallower than this, in metres, holds no lake: the dips between
 * the low rises of a plain are where water gathers into streams, not ponds.
 */
export const MIN_LAKE_DEPTH = 8;
/** Discharge, in cells, that cuts a basin's rim by exactly `sillErosion`. */
const INCISION_REFERENCE = 100;
/** Open water evaporates a little faster than the land around it transpires. */
const OPEN_WATER_FACTOR = 1.2;

/**
 * Runoff, mm a year: what is left of the rain once the ground has taken what
 * it can evaporate. Pike's form of the Budyko curve: in a wet climate nearly
 * all the excess runs off, in a dry one nearly nothing does.
 */
export function runoff(precipitation: number, evaporation: number): number {
	const p = Math.max(0, precipitation);
	if (evaporation <= 0) return p;
	return p - p / Math.sqrt(1 + (p / Math.max(evaporation, 1)) ** 2);
}

/**
 * Where water goes once the climate has a say.
 *
 * Flow routing alone sends every drop to the sea and fills every hollow to
 * its brim, so all rivers reach the coast and no lake ever forms. This walks
 * the same flow directions, upstream first, and lets water be gained and lost:
 *
 * - each cell sheds its runoff, which is most of the rain in a wet climate
 *   and almost none of it in a dry one;
 * - a channel crossing dry ground loses water to it, at a rate that grows
 *   with the channel's width rather than its flow, so a great river crosses a
 *   desert that swallows a small one;
 * - each basin flow routing filled keeps a lake below its rim, less the cut
 *   rivers have made in that rim. The lake spreads until it evaporates what
 *   reaches it: if it fills to the cut it overflows as a freshwater lake; if
 *   not it is a saline lake with no outlet, and if almost nothing reaches it
 *   a dry salt flat. A lake is one body of water: where ground above the
 *   water parts it into pools, each is a lake.
 */
export function computeWater(input: WaterInput): WaterOutput {
	const started = Date.now();
	const { direction, elevation, filled, landMask, params } = input;
	const grid = gridOf(input.grid);
	const cells = grid.cellCount;
	const influence = Math.min(1, Math.max(0, params.climateInfluence));

	// --- downstream neighbour and a topological order over them ---
	const downstream = new Int32Array(cells).fill(-1);
	const inDegree = new Int32Array(cells);
	for (let i = 0; i < cells; i++) {
		const j = grid.neighbour(i, direction[i]!);
		if (j < 0) continue;
		downstream[i] = j;
		inDegree[j] = inDegree[j]! + 1;
	}
	// Where the flow stage spread a cell's water, it runs to several cells.
	const spread = input.diffuse;
	const splitter = spread && flowSplitter(grid, filled);
	const splits = (i: number): boolean => spread !== undefined && spread[i]! > 0;
	if (splitter) {
		for (let i = 0; i < cells; i++) {
			if (!splits(i)) continue;
			inDegree[downstream[i]!] = inDegree[downstream[i]!]! - 1;
			splitter.lower(i);
			for (let d = 1; d <= 8; d++) {
				const j = splitter.to[d]!;
				if (j >= 0) inDegree[j] = inDegree[j]! + 1;
			}
		}
	}
	const order = new Int32Array(cells);
	let head = 0;
	let tail = 0;
	for (let i = 0; i < cells; i++) if (inDegree[i] === 0) order[tail++] = i;
	const passOn = (j: number): void => {
		if (j < 0) return;
		inDegree[j] = inDegree[j]! - 1;
		if (inDegree[j] === 0) order[tail++] = j;
	};
	while (head < tail) {
		const i = order[head++]!;
		if (splitter && splits(i)) {
			splitter.lower(i);
			for (let d = 1; d <= 8; d++) passOn(splitter.to[d]!);
		} else passOn(downstream[i]!);
	}
	const rank = new Int32Array(cells).fill(-1);
	for (let k = 0; k < tail; k++) rank[order[k]!] = k;

	// --- climate per cell ---
	const shed = new Float32Array(cells);
	const dryness = new Float32Array(cells);
	const evaporation = new Float32Array(cells);
	for (let i = 0; i < cells; i++) {
		if (landMask[i]! < 0.5) continue;
		const p = input.precipitation[i]!;
		const pet = input.evaporation[i]!;
		shed[i] = 1 - influence + (influence * runoff(p, pet)) / REFERENCE_RUNOFF;
		// Where nothing evaporates, nothing is dry.
		dryness[i] = pet > 0 ? Math.min(1, Math.max(0, 1 - p / pet)) : 0;
		evaporation[i] = (influence * (OPEN_WATER_FACTOR * pet - p)) / REFERENCE_RUNOFF;
	}

	// --- basins: the hollows flow routing filled, and the cell each drains through ---
	const basin = new Int32Array(cells).fill(-1);
	const basinCells: number[][] = [];
	const basinExit: number[] = [];
	const basinSpill: number[] = [];
	const stack: number[] = [];
	const filledHere = (i: number) => landMask[i]! >= 0.5 && filled[i]! - elevation[i]! > 1e-3;
	for (let start = 0; start < cells; start++) {
		if (basin[start] !== -1 || !filledHere(start)) continue;
		const id = basinCells.length;
		const members: number[] = [];
		let exit = start;
		let spill = Infinity;
		basin[start] = id;
		stack.push(start);
		while (stack.length > 0) {
			const i = stack.pop()!;
			members.push(i);
			if (rank[i]! > rank[exit]!) exit = i;
			if (filled[i]! < spill) spill = filled[i]!;
			for (let d = 1; d <= 8; d++) {
				const j = grid.neighbour(i, d);
				if (j >= 0 && basin[j] === -1 && filledHere(j)) {
					basin[j] = id;
					stack.push(j);
				}
			}
		}
		basinCells.push(members);
		basinExit.push(exit);
		basinSpill.push(spill);
	}
	const exitOf = new Int32Array(cells).fill(-1);
	basinExit.forEach((exit, id) => (exitOf[exit] = id));

	// --- route the water, upstream first ---
	const discharge = new Float32Array(cells);
	const lake = new Int32Array(cells).fill(-1);
	const lakes: LakeRecord[] = [];
	const sill = Math.max(0, params.sillErosion);
	const loss = Math.max(0, params.channelLoss) * influence;
	for (let k = 0; k < tail; k++) {
		const i = order[k]!;
		if (landMask[i]! < 0.5) continue;
		let q = discharge[i]! + shed[i]!;
		const b = exitOf[i]!;
		if (b >= 0) {
			q = settleLake(b, q);
		} else if (basin[i] === -1 && loss > 0 && dryness[i]! > 0 && q > 0) {
			// Seepage scales with the wetted width, which grows as the square
			// root of the flow: so it is the root of the flow that falls,
			// steadily, mile after dry mile.
			const step = isDiagonal(direction[i]!) ? Math.SQRT2 : 1;
			const root = Math.sqrt(q) - loss * dryness[i]! * step;
			q = root > 0 ? root * root : 0;
		}
		discharge[i] = q;
		if (splitter && splits(i)) {
			splitter.shares(i, direction[i]!, spread![i]!);
			for (let d = 1; d <= 8; d++) {
				const j = splitter.to[d]!;
				if (j >= 0) discharge[j] = discharge[j]! + q * splitter.share[d]!;
			}
			continue;
		}
		const j = downstream[i]!;
		if (j >= 0) discharge[j] = discharge[j]! + q;
	}

	/**
	 * Puts a lake in basin `b`, given everything that reaches it, and returns
	 * what flows on. The lake spreads from its lowest cell until its surface
	 * evaporates the inflow, or until it reaches the cut in the rim.
	 */
	function settleLake(b: number, inflow: number): number {
		const members = basinCells[b]!;
		const sorted = spreadingOrder(grid, elevation, members);
		// Spread over the ground until the surface evaporates the inflow.
		const fill = (candidates: number[]) => {
			let evaporated = 0;
			for (let n = 0; n < candidates.length; n++) {
				evaporated += evaporation[candidates[n]!]!;
				if (evaporated >= inflow) return { reach: n + 1, evaporated, overflows: false };
			}
			return { reach: candidates.length, evaporated, overflows: true };
		};
		let candidates = sorted.filter((i) => elevation[i]! < basinSpill[b]!);
		if (candidates.length === 0 || basinSpill[b]! - elevation[candidates[0]!]! < MIN_LAKE_DEPTH) {
			return inflow;
		}
		let { reach, evaporated, overflows } = fill(candidates);
		if (overflows) {
			// What spills over cuts down through the rim, and the more water,
			// the deeper the cut: the stream power law, with discharge to the
			// half power. A closed basin has nothing spilling, so no cut.
			const cut = sill * Math.sqrt(Math.max(0, inflow - evaporated) / INCISION_REFERENCE);
			const top = basinSpill[b]! - cut;
			candidates = candidates.filter((i) => elevation[i]! < top);
			({ reach, evaporated, overflows } = fill(candidates));
		}
		if (candidates.length < MIN_LAKE_CELLS) return inflow;
		let kind: LakeKind = overflows ? 'fresh' : 'saline';
		if (!overflows && reach < MIN_LAKE_CELLS) {
			// Too little water for a lake that shows: the floor is a salt flat.
			kind = 'playa';
			reach = Math.min(
				candidates.length,
				Math.max(MIN_LAKE_CELLS, Math.round(candidates.length * 0.3))
			);
		}
		// Pools too small to show are left out.
		const pools = patchesOf(grid, candidates.slice(0, reach)).filter(
			(pool) => pool.length >= MIN_LAKE_CELLS
		);
		if (pools.length === 0) return inflow;
		// The pool the basin drains through stands for it, or else the biggest.
		const outlet = pools.findIndex((pool) => pool.includes(basinExit[b]!));
		if (outlet > 0) pools.unshift(...pools.splice(outlet, 1));
		const outflow = overflows ? Math.max(0, inflow - evaporated) : 0;
		const first = lakes.length;
		pools.forEach((pool, n) => {
			let low = pool[0]!;
			let level = -Infinity;
			for (const i of pool) {
				lake[i] = lakes.length;
				if (elevation[i]! < elevation[low]!) low = i;
				if (elevation[i]! > level) level = elevation[i]!;
			}
			lakes.push({
				key: n === 0 ? basinExit[b]! : low,
				kind,
				level,
				depth: level - elevation[low]!,
				cells: pool.length,
				inflow: n === 0 ? inflow : 0,
				outflow: n === 0 ? outflow : 0
			});
		});
		if (!overflows) {
			// A closed basin keeps all its water: everything in it runs to a
			// lake, and none of it reaches the rim. Flow routing filled the
			// basin flat and sent some of it straight for the rim, so whatever
			// in the basin does not reach the lake on its way carries nothing.
			const reachesLake = new Map<number, boolean>();
			const resolve = (start: number): boolean => {
				const chain: number[] = [];
				let i = start;
				let found = false;
				for (;;) {
					if (lake[i]! >= first) {
						found = true;
						break;
					}
					const known = reachesLake.get(i);
					if (known !== undefined) {
						found = known;
						break;
					}
					chain.push(i);
					const j = downstream[i]!;
					if (j < 0 || basin[j] !== b) break;
					i = j;
				}
				for (const c of chain) reachesLake.set(c, found);
				return found;
			};
			for (const i of members) {
				if (lake[i]! < first && !resolve(i)) discharge[i] = 0;
			}
		}
		return outflow;
	}

	return { discharge, lake, lakes, computeMs: Date.now() - started };
}

/**
 * A basin's cells in the order its water covers them: from the lowest, always
 * on to the lowest cell beside the water, over sides. Of cells level with each
 * other the nearest to the lowest goes first, so the water is one round patch
 * even where sediment has filled the floor flat. Where several places are the
 * lowest, it starts in the broadest: a pocket no deeper than the floor beside
 * it does not fill first. Parts of the basin joined to the rest only at a
 * corner follow, each from its own lowest cell.
 */
function spreadingOrder(grid: FieldGrid, elevation: Float32Array, members: number[]): number[] {
	const rising = members.slice().sort((p, q) => elevation[p]! - elevation[q]! || p - q);
	// The cells not reached yet, with their height counted in steps up.
	const dry = new Map<number, number>();
	let steps = 0;
	rising.forEach((i, k) => {
		if (k > 0 && elevation[i]! > elevation[rising[k - 1]!]!) steps += 1;
		dry.set(i, steps);
	});
	const lowest = rising.filter((i) => dry.get(i) === 0);
	const broadest = patchesOf(grid, lowest)[0]![0]!;
	const order: number[] = [];
	const shore = new MinHeap(rising.length);
	for (const start of [broadest, ...rising]) {
		if (!dry.delete(start)) continue;
		shore.push(start, 0);
		while (shore.size > 0) {
			const i = shore.pop();
			order.push(i);
			for (const d of SIDES) {
				const j = grid.neighbour(i, d);
				const step = dry.get(j);
				if (step === undefined) continue;
				dry.delete(j);
				const away = grid.cellsApart(start, j);
				// Under one step, whatever the distance.
				shore.push(j, step + away / (away + 1));
			}
		}
	}
	return order;
}

/** The patches some cells form, joined over sides, biggest first. */
function patchesOf(grid: FieldGrid, cells: number[]): number[][] {
	const left = new Set(cells);
	const patches: number[][] = [];
	for (const start of cells) {
		if (!left.delete(start)) continue;
		const patch = [start];
		for (let n = 0; n < patch.length; n++) {
			for (const d of SIDES) {
				const j = grid.neighbour(patch[n]!, d);
				if (left.delete(j)) patch.push(j);
			}
		}
		patches.push(patch);
	}
	return patches.sort((a, b) => b.length - a.length);
}
