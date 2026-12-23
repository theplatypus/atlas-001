import { DIRECTION_COL, DIRECTION_ROW } from './types.js';
import type { FlowGeometry, FlowInput, FlowOutput } from './types.js';
import { accumulateDiffuse, channelCells } from './mfd.js';
import { hypot } from '../../geometry/hypot.js';

/**
 * A grid water is routed over: its size, its geometry, and which cells are
 * land. Plain data, shared by the flow stage and by erosion in the height
 * kernel, which route water the same way.
 */
export interface RoutingGrid extends FlowGeometry {
	width: number;
	height: number;
	/** 1 for land, 0 for ocean. */
	landMask: Float32Array;
}

/**
 * Depression filling, D8 flow direction and flow accumulation.
 *
 * Three passes over the grid:
 *
 *   1. Priority-flood fill. Every cell is raised to at least the lowest path
 *      that reaches an outlet, plus a small epsilon, so no interior cell is a
 *      dead end and water always has somewhere to go.
 *   2. D8 direction: steepest descent to one of the eight neighbours, measured
 *      on the filled surface and per unit distance so diagonals are not
 *      unfairly favoured. Each slope is scaled by a little deterministic
 *      jitter first (see `wander`).
 *   3. Accumulation: cells processed from high to low, each handing its total
 *      to its downstream neighbour. On a filled surface elevation order is a
 *      valid topological order, which is why no cycle detection is needed here.
 *      The flood in step 1 already visits cells in that order, so it is
 *      recorded there and replayed backwards rather than sorted for.
 *      With "Diffuse flow", water on open ground that no channel drains yet
 *      is shared among all its lower neighbours instead (`mfd.ts`).
 *
 * Each pass is exported on its own: erosion in the height kernel routes water
 * the same way, many times over.
 */
export function computeFlow(input: FlowInput): FlowOutput {
	const started = Date.now();
	const grid: RoutingGrid = {
		...input.geometry,
		width: input.width,
		height: input.height_,
		landMask: input.landMask
	};
	const cells = grid.width * grid.height;
	const { params } = input;
	// Water runs down the burned valleys; the elevation stays as it is.
	let surface = input.height;
	if (input.burn) {
		surface = new Float32Array(input.height);
		for (let i = 0; i < cells; i++) {
			if (input.burn[i]! < surface[i]!) surface[i] = input.burn[i]!;
		}
	}
	const { filled, order, reached } = priorityFlood(
		grid,
		surface,
		params.fillEpsilon,
		params.drainAtBorder
	);
	const direction = steepestDescent(grid, filled, params.wander ?? 0, input.seed ?? 0);
	if (input.route) followRoute(grid, direction, input.route, order, reached);
	const spread = Math.min(1, Math.max(0, params.diffuseFlow ?? 0));
	const { accumulation, diffuse } =
		spread > 0
			? accumulateDiffuse(
					grid,
					direction,
					order,
					reached,
					filled,
					input.height,
					input.burn,
					spread,
					channelCells(input.extent, cells, params.channelArea ?? 0)
				)
			: { accumulation: accumulate(grid, direction, order, reached, filled), diffuse: undefined };
	let filledCells = 0;
	for (let i = 0; i < cells; i++) {
		if (filled[i]! > surface[i]! + 1e-6) filledCells += 1;
	}
	let maxAccumulation = 0;
	for (let i = 0; i < cells; i++) {
		if (grid.landMask[i]! >= 0.5 && accumulation[i]! > maxAccumulation) {
			maxAccumulation = accumulation[i]!;
		}
	}
	return {
		direction,
		accumulation,
		...(diffuse ? { diffuse } : {}),
		filled,
		width: grid.width,
		height: grid.height,
		filledCells,
		maxAccumulation,
		computeMs: Date.now() - started
	};
}

/**
 * Length of a D8 step taken from a given row, in world units.
 *
 * Cell width varies by row because a degree of longitude covers less ground
 * towards the poles, and a diagonal step spans two rows, so it uses the mean
 * of their widths.
 */
export function stepLength(grid: FlowGeometry, row: number, d: number): number {
	const dRow = DIRECTION_ROW[d]!;
	const dCol = DIRECTION_COL[d]!;
	if (dCol === 0) return grid.cellHeight;
	const here = grid.cellWidth[row]!;
	if (dRow === 0) return here;
	const dx = (here + (grid.cellWidth[row + dRow] ?? here)) / 2;
	return hypot(dx, grid.cellHeight);
}

/** The cell a D8 code leads to from a cell, or -1 off the grid or for no outflow. */
export function receiverOf(grid: RoutingGrid, i: number, d: number): number {
	if (d === 0) return -1;
	const row = (i / grid.width) | 0;
	const nr = row + DIRECTION_ROW[d]!;
	const nc = wrapColumn((i % grid.width) + DIRECTION_COL[d]!, grid.width, grid.wrapX);
	if (nr < 0 || nc < 0 || nr >= grid.height) return -1;
	return nr * grid.width + nc;
}

/**
 * D8 directions: each land cell's steepest way down on the filled surface.
 *
 * Plain steepest descent sends every cell of an even slope the same way,
 * so the water runs off in parallel lines, one per row, that never meet -
 * a comb of identical streams across every plain. Real ground has small
 * bumps that make neighbouring flows run together. Jittering each slope a
 * little (`wander`, 0 to 2) stands in for them: near-equal ways down are
 * taken at random, so paths wander, and two that step into the same cell
 * merge for good. Only strictly lower neighbours are ever chosen, so water
 * still always drains.
 */
export function steepestDescent(
	grid: RoutingGrid,
	filled: Float32Array,
	wanderParam: number,
	seedParam: number,
	out: Float32Array = new Float32Array(grid.width * grid.height)
): Float32Array {
	const { width, height, wrapX, landMask } = grid;
	const wander = Math.min(2, Math.max(0, wanderParam));
	const seed = seedParam | 0;
	const steps = new Float64Array(9);
	for (let row = 0; row < height; row++) {
		for (let d = 1; d <= 8; d++) steps[d] = stepLength(grid, row, d);
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			out[i] = 0;
			if (landMask[i]! < 0.5) continue;
			let best = 0;
			let bestSlope = 0;
			for (let d = 1; d <= 8; d++) {
				const nr = row + DIRECTION_ROW[d]!;
				const nc = wrapColumn(col + DIRECTION_COL[d]!, width, wrapX);
				if (nr < 0 || nc < 0 || nr >= height) continue;
				const j = nr * width + nc;
				let slope = (filled[i]! - filled[j]!) / steps[d]!;
				if (wander > 0 && slope > 0) slope *= 1 + wander * (cellNoise(i, d, seed) - 0.5);
				if (slope > bestSlope) {
					bestSlope = slope;
					best = d;
				}
			}
			out[i] = best;
		}
	}
	return out;
}

/**
 * Sends water down the given route (per cell, the neighbour to drain to, or
 * -1) wherever that neighbour left the flood earlier. Accumulation replays
 * the flood backwards, so a receiver popped first keeps it a topological
 * order, and every chain of such receivers ends at an outlet: water still
 * always drains, and no loop can form.
 */
export function followRoute(
	grid: RoutingGrid,
	direction: Float32Array,
	route: Int32Array,
	order: Int32Array,
	reached: number
): void {
	const { width, wrapX, landMask } = grid;
	const rank = new Int32Array(width * grid.height).fill(-1);
	for (let k = 0; k < reached; k++) rank[order[k]!] = k;
	for (let i = 0; i < route.length; i++) {
		const j = route[i]!;
		if (j < 0 || landMask[i]! < 0.5 || rank[i]! < 0 || rank[j]! < 0) continue;
		if (rank[j]! >= rank[i]!) continue;
		const row = (i / width) | 0;
		const col = i - row * width;
		for (let d = 1; d <= 8; d++) {
			const nc = wrapColumn(col + DIRECTION_COL[d]!, width, wrapX);
			if (nc >= 0 && (row + DIRECTION_ROW[d]!) * width + nc === j) {
				direction[i] = d;
				break;
			}
		}
	}
}

/**
 * Upstream totals: each land cell's own weight (1, the cell count, unless
 * `weights` are given) plus everything that drains through it.
 *
 * Every cell drains to a neighbour whose filled elevation is strictly lower,
 * and the flood pops cells in non-decreasing order of exactly that value, so
 * a cell's downstream neighbour always left the heap before it did. Walking
 * the flood's order backwards therefore hands every total downstream before
 * that downstream cell passes its own on - a topological order at no cost.
 */
export function accumulate(
	grid: RoutingGrid,
	direction: Float32Array,
	order: Int32Array,
	reached: number,
	filled: Float32Array,
	weights?: Float32Array | Float64Array,
	out: Float32Array = new Float32Array(grid.width * grid.height)
): Float32Array {
	const cells = grid.width * grid.height;
	const { landMask } = grid;
	for (let i = 0; i < cells; i++) {
		out[i] = landMask[i]! >= 0.5 ? (weights ? weights[i]! : 1) : 0;
	}
	const handOn = (i: number): void => {
		const j = receiverOf(grid, i, direction[i]!);
		if (j >= 0) out[j] = out[j]! + out[i]!;
	};
	for (let k = reached - 1; k >= 0; k--) handOn(order[k]!);
	for (const i of strandedCells(order, reached, filled)) handOn(i);
	return out;
}

/**
 * Cells the flood never reached, highest first: possible only with no ocean
 * and no draining edge. They form basins with no reached neighbour, since the
 * flood visits every neighbour of everything it pops, and exchange water only
 * among themselves, so they are ordered on their own. That is rare enough for
 * a sort.
 */
export function strandedCells(order: Int32Array, reached: number, filled: Float32Array): number[] {
	const stranded: number[] = [];
	if (reached >= filled.length) return stranded;
	const seen = new Uint8Array(filled.length);
	for (let k = 0; k < reached; k++) seen[order[k]!] = 1;
	for (let i = 0; i < filled.length; i++) if (!seen[i]) stranded.push(i);
	return stranded.sort((a, b) => filled[b]! - filled[a]!);
}

/**
 * Priority-flood depression filling (Barnes et al.).
 *
 * Ocean cells - and optionally the world border - are outlets. Everything else
 * is raised to the lowest elevation at which it can still reach one, plus an
 * epsilon per step so filled basins retain a drainable gradient - the least a
 * height can rise by, when the epsilon is less than that. The order
 * cells leave the heap in is non-decreasing filled elevation, which doubles
 * as the accumulation order.
 *
 * With `landOnly`, only ocean cells touching land are outlets, and the open
 * sea is left out of the heap and the order altogether: what land drains to
 * is the same, for a fraction of the work on a world that is mostly sea.
 */
export function priorityFlood(
	grid: RoutingGrid,
	elevation: Float32Array,
	fillEpsilon: number,
	drainAtBorder: boolean,
	landOnly = false
): { filled: Float32Array; order: Int32Array; reached: number } {
	const { width, height, wrapX, landMask } = grid;
	const cells = width * height;
	const filled = new Float32Array(cells);
	const order = new Int32Array(cells);
	let reached = 0;
	const visited = new Uint8Array(cells);
	const heap = new MinHeap(cells);
	const epsilon = Math.max(fillEpsilon, 0);

	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const isOcean = landMask[i]! < 0.5;
			// With a wrapped grid the left and right columns are interior, so only
			// the poles can act as an edge outlet.
			const atEdge = wrapX
				? row === 0 || row === height - 1
				: row === 0 || col === 0 || row === height - 1 || col === width - 1;
			const isBorder = drainAtBorder && atEdge;
			if (isOcean || isBorder) {
				filled[i] = elevation[i]!;
				visited[i] = 1;
				if (!landOnly || isBorder || touchesLand(grid, row, col)) heap.push(i, filled[i]!);
			} else {
				filled[i] = Infinity;
			}
		}
	}

	while (heap.size > 0) {
		const i = heap.pop();
		order[reached++] = i;
		const row = (i / width) | 0;
		const col = i % width;
		const level = filled[i]!;
		for (let d = 1; d <= 8; d++) {
			const nr = row + DIRECTION_ROW[d]!;
			const nc = wrapColumn(col + DIRECTION_COL[d]!, width, wrapX);
			if (nr < 0 || nc < 0 || nr >= height) continue;
			const j = nr * width + nc;
			if (visited[j]) continue;
			visited[j] = 1;
			filled[j] = Math.max(elevation[j]!, level + epsilon);
			// Water always drains, whatever the epsilon: at 0, or where it is
			// too small for a 32-bit height to hold, take the next height up.
			if (filled[j]! <= level) filled[j] = nextHeightUp(level);
			heap.push(j, filled[j]!);
		}
	}

	// Any cell the flood could not reach keeps its original elevation.
	for (let i = 0; i < cells; i++) {
		if (!Number.isFinite(filled[i]!)) filled[i] = elevation[i]!;
	}
	return { filled, order, reached };
}

const heightValue = new Float32Array(1);
const heightBits = new Int32Array(heightValue.buffer);

/** The smallest 32-bit float above a finite one. */
function nextHeightUp(value: number): number {
	heightValue[0] = value;
	if (heightValue[0] === 0) heightBits[0] = 1;
	else heightBits[0]! += heightValue[0]! > 0 ? 1 : -1;
	return heightValue[0]!;
}

/** Whether any of a cell's eight neighbours is land. */
function touchesLand(grid: RoutingGrid, row: number, col: number): boolean {
	for (let d = 1; d <= 8; d++) {
		const nr = row + DIRECTION_ROW[d]!;
		const nc = wrapColumn(col + DIRECTION_COL[d]!, grid.width, grid.wrapX);
		if (nr < 0 || nc < 0 || nr >= grid.height) continue;
		if (grid.landMask[nr * grid.width + nc]! >= 0.5) return true;
	}
	return false;
}

/** A deterministic number in [0, 1) for a cell and a direction. */
function cellNoise(cell: number, d: number, seed: number): number {
	let h = (Math.imul(cell, 374761393) + Math.imul(d, 668265263) + seed) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}

/** Column of a horizontal neighbour: wrapped, or -1 when off the grid. */
export function wrapColumn(col: number, width: number, wrapX: boolean): number {
	if (col >= 0 && col < width) return col;
	if (!wrapX) return -1;
	return (col + width) % width;
}

/** Binary min-heap over cell indices, keyed by elevation. */
class MinHeap {
	readonly #keys: Float64Array;
	readonly #values: Int32Array;
	#size = 0;

	constructor(capacity: number) {
		this.#keys = new Float64Array(capacity + 1);
		this.#values = new Int32Array(capacity + 1);
	}

	get size(): number {
		return this.#size;
	}

	push(value: number, key: number): void {
		let index = ++this.#size;
		this.#keys[index] = key;
		this.#values[index] = value;
		while (index > 1) {
			const parent = index >> 1;
			if (this.#keys[parent]! <= this.#keys[index]!) break;
			this.#swap(parent, index);
			index = parent;
		}
	}

	pop(): number {
		const top = this.#values[1]!;
		this.#keys[1] = this.#keys[this.#size]!;
		this.#values[1] = this.#values[this.#size]!;
		this.#size -= 1;
		let index = 1;
		for (;;) {
			const left = index << 1;
			const right = left + 1;
			let smallest = index;
			if (left <= this.#size && this.#keys[left]! < this.#keys[smallest]!) smallest = left;
			if (right <= this.#size && this.#keys[right]! < this.#keys[smallest]!) smallest = right;
			if (smallest === index) break;
			this.#swap(smallest, index);
			index = smallest;
		}
		return top;
	}

	#swap(a: number, b: number): void {
		const key = this.#keys[a]!;
		const value = this.#values[a]!;
		this.#keys[a] = this.#keys[b]!;
		this.#values[a] = this.#values[b]!;
		this.#keys[b] = key;
		this.#values[b] = value;
	}
}
