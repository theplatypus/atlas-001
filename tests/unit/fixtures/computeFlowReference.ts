import { rasterSpec } from '../../../src/lib/world/fields/grid.js';
import { gridGeometry } from './gridReference.js';
import type { FlowInput, FlowOutput } from '../../../src/lib/world/generation/flow/types.js';

const DIRECTION_ROW = [0, -1, -1, -1, 0, 0, 1, 1, 1];
const DIRECTION_COL = [0, -1, 0, 1, -1, 1, -1, 0, 1];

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
 *
 * No hydraulic erosion: this only routes water over the terrain as given.
 */
export function computeFlow(input: FlowInput): FlowOutput {
	const started = Date.now();
	const { width, height, extent } = rasterSpec(input.grid);
	const cells = width * height;
	const { params } = input;
	const { wrapX, cellWidth, cellHeight } = gridGeometry(extent, width, height);

	/**
	 * Length of a D8 step taken from a given row, in world units.
	 *
	 * Cell width varies by row because a degree of longitude covers less ground
	 * towards the poles, and a diagonal step spans two rows, so it uses the mean
	 * of their widths.
	 */
	const stepLength = (row: number, d: number): number => {
		const dRow = DIRECTION_ROW[d]!;
		const dCol = DIRECTION_COL[d]!;
		if (dCol === 0) return cellHeight;
		const here = cellWidth[row]!;
		if (dRow === 0) return here;
		const dx = (here + (cellWidth[row + dRow] ?? here)) / 2;
		return Math.hypot(dx, cellHeight);
	};

	const { filled, order: floodOrder, reached } = priorityFlood(input, width, height, wrapX);
	let filledCells = 0;
	for (let i = 0; i < cells; i++) {
		if (filled[i]! > input.height[i]! + 1e-6) filledCells += 1;
	}

	// --- D8 direction ---
	// Plain steepest descent sends every cell of an even slope the same way,
	// so the water runs off in parallel lines, one per row, that never meet -
	// a comb of identical streams across every plain. Real ground has small
	// bumps that make neighbouring flows run together. Jittering each slope a
	// little stands in for them: near-equal ways down are taken at random, so
	// paths wander, and two that step into the same cell merge for good. Only
	// strictly lower neighbours are ever chosen, so water still always drains.
	const wander = Math.min(2, Math.max(0, params.wander ?? 0));
	const seed = (input.seed ?? 0) | 0;
	const direction = new Float32Array(cells);
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			if (input.landMask[i]! < 0.5) continue;
			let best = 0;
			let bestSlope = 0;
			for (let d = 1; d <= 8; d++) {
				const nr = row + DIRECTION_ROW[d]!;
				const nc = wrapColumn(col + DIRECTION_COL[d]!, width, wrapX);
				if (nr < 0 || nc < 0 || nr >= height) continue;
				const j = nr * width + nc;
				let slope = (filled[i]! - filled[j]!) / stepLength(row, d);
				if (wander > 0 && slope > 0) slope *= 1 + wander * (cellNoise(i, d, seed) - 0.5);
				if (slope > bestSlope) {
					bestSlope = slope;
					best = d;
				}
			}
			direction[i] = best;
		}
	}

	// --- accumulation ---
	const accumulation = new Float32Array(cells);
	for (let i = 0; i < cells; i++) {
		if (input.landMask[i]! >= 0.5) accumulation[i] = 1;
	}
	// Every cell drains to a neighbour whose filled elevation is strictly lower,
	// and the flood pops cells in non-decreasing order of exactly that value, so
	// a cell's downstream neighbour always left the heap before it did. Walking
	// the flood's order backwards therefore hands every total downstream before
	// that downstream cell passes its own on - the topological order the sort
	// used to produce, at no cost. (That sort was a quarter of this stage.)
	const handOn = (i: number): void => {
		const d = direction[i]!;
		if (d === 0) return;
		const row = (i / width) | 0;
		const col = i % width;
		const nr = row + DIRECTION_ROW[d]!;
		const nc = wrapColumn(col + DIRECTION_COL[d]!, width, wrapX);
		if (nr < 0 || nc < 0 || nr >= height) return;
		accumulation[nr * width + nc] = accumulation[nr * width + nc]! + accumulation[i]!;
	};
	for (let k = reached - 1; k >= 0; k--) handOn(floodOrder[k]!);
	// Cells the flood never reached - possible only with no ocean and no
	// draining edge - form basins with no reached neighbour, since the flood
	// visits every neighbour of everything it pops. They exchange water only
	// among themselves, so they are ordered on their own, which is rare enough
	// that a sort is fine.
	if (reached < cells) {
		const stranded: number[] = [];
		const seen = new Uint8Array(cells);
		for (let k = 0; k < reached; k++) seen[floodOrder[k]!] = 1;
		for (let i = 0; i < cells; i++) if (!seen[i]) stranded.push(i);
		stranded.sort((a, b) => filled[b]! - filled[a]!);
		for (const i of stranded) handOn(i);
	}
	let maxAccumulation = 0;
	for (let i = 0; i < cells; i++) {
		if (input.landMask[i]! >= 0.5 && accumulation[i]! > maxAccumulation) {
			maxAccumulation = accumulation[i]!;
		}
	}

	void params;
	return {
		direction,
		accumulation,
		filled,
		width,
		height,
		filledCells,
		maxAccumulation,
		computeMs: Date.now() - started
	};
}

/**
 * Priority-flood depression filling (Barnes et al.).
 *
 * Ocean cells - and optionally the world border - are outlets. Everything else
 * is raised to the lowest elevation at which it can still reach one, plus an
 * epsilon per step so filled basins retain a drainable gradient.
 */
function priorityFlood(
	input: FlowInput,
	width: number,
	height: number,
	wrapX: boolean
): { filled: Float32Array; order: Int32Array; reached: number } {
	const cells = width * height;
	const filled = new Float32Array(cells);
	// The order cells leave the heap in, which is non-decreasing filled
	// elevation and so doubles as the accumulation order.
	const order = new Int32Array(cells);
	let reached = 0;
	const visited = new Uint8Array(cells);
	const heap = new MinHeap(cells);
	const epsilon = Math.max(input.params.fillEpsilon, 0);

	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const isOcean = input.landMask[i]! < 0.5;
			// With a wrapped grid the left and right columns are interior, so only
			// the poles can act as an edge outlet.
			const atEdge = wrapX
				? row === 0 || row === height - 1
				: row === 0 || col === 0 || row === height - 1 || col === width - 1;
			const isBorder = input.params.drainAtBorder && atEdge;
			if (isOcean || isBorder) {
				filled[i] = input.height[i]!;
				visited[i] = 1;
				heap.push(i, filled[i]!);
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
			filled[j] = Math.max(input.height[j]!, level + epsilon);
			heap.push(j, filled[j]!);
		}
	}

	// Any cell the flood could not reach keeps its original elevation.
	for (let i = 0; i < cells; i++) {
		if (!Number.isFinite(filled[i]!)) filled[i] = input.height[i]!;
	}
	return { filled, order, reached };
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
