import { DIRECTION_COL, DIRECTION_ROW } from './types.js';
import type { FlowInput, FlowOutput } from './types.js';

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
 *      unfairly favoured.
 *   3. Accumulation: cells processed from high to low, each handing its total
 *      to its downstream neighbour. On a filled surface elevation order is a
 *      valid topological order, which is why no cycle detection is needed here.
 *
 * No hydraulic erosion: this only routes water over the terrain as given.
 */
export function computeFlow(input: FlowInput): FlowOutput {
	const started = Date.now();
	const width = input.width;
	const height = input.height_;
	const cells = width * height;
	const { extent, params } = input;

	const cellWidth = (extent.maxX - extent.minX) / width;
	const cellHeight = (extent.maxY - extent.minY) / height;
	const diagonal = Math.hypot(cellWidth, cellHeight);
	const stepLength = [
		0,
		diagonal,
		cellHeight,
		diagonal,
		cellWidth,
		cellWidth,
		diagonal,
		cellHeight,
		diagonal
	];

	const filled = priorityFlood(input, width, height);
	let filledCells = 0;
	for (let i = 0; i < cells; i++) {
		if (filled[i]! > input.height[i]! + 1e-6) filledCells += 1;
	}

	// --- D8 direction ---
	const direction = new Float32Array(cells);
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			if (input.landMask[i]! < 0.5) continue;
			let best = 0;
			let bestSlope = 0;
			for (let d = 1; d <= 8; d++) {
				const nr = row + DIRECTION_ROW[d]!;
				const nc = col + DIRECTION_COL[d]!;
				if (nr < 0 || nc < 0 || nr >= height || nc >= width) continue;
				const j = nr * width + nc;
				const slope = (filled[i]! - filled[j]!) / stepLength[d]!;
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
	const order = new Int32Array(cells);
	for (let i = 0; i < cells; i++) order[i] = i;
	// Descending filled elevation is a topological order for D8 on a filled
	// surface: every cell drains strictly downhill.
	const sorted = Array.from(order).sort((a, b) => filled[b]! - filled[a]!);
	let maxAccumulation = 0;
	for (const i of sorted) {
		const d = direction[i]!;
		if (d === 0) continue;
		const row = (i / width) | 0;
		const col = i % width;
		const nr = row + DIRECTION_ROW[d]!;
		const nc = col + DIRECTION_COL[d]!;
		if (nr < 0 || nc < 0 || nr >= height || nc >= width) continue;
		accumulation[nr * width + nc] = accumulation[nr * width + nc]! + accumulation[i]!;
	}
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
function priorityFlood(input: FlowInput, width: number, height: number): Float32Array {
	const cells = width * height;
	const filled = new Float32Array(cells);
	const visited = new Uint8Array(cells);
	const heap = new MinHeap(cells);
	const epsilon = Math.max(input.params.fillEpsilon, 0);

	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const isOcean = input.landMask[i]! < 0.5;
			const isBorder =
				input.params.drainAtBorder &&
				(row === 0 || col === 0 || row === height - 1 || col === width - 1);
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
		const row = (i / width) | 0;
		const col = i % width;
		const level = filled[i]!;
		for (let d = 1; d <= 8; d++) {
			const nr = row + DIRECTION_ROW[d]!;
			const nc = col + DIRECTION_COL[d]!;
			if (nr < 0 || nc < 0 || nr >= height || nc >= width) continue;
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
	return filled;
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
