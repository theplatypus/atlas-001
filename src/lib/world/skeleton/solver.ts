import { hashInts } from './hash.js';
import type { PointGraph } from './graph.js';
import type { PointFields } from './fields.js';
import type { LatticePoints } from './points.js';

/** Implicit stream-power iterations, and how often the drainage is re-routed among them. */
export const ITERATIONS = 24;
export const REROUTE_EVERY = 4;
/** The stream-power area exponent is 0.5 (a square root below); the slope exponent is 1, so each update is exact. */
/** Time step: large, since the implicit update cannot overshoot. */
const TIME_STEP = 10;
/** Uplift everywhere in the domain, as a share of the strongest, so low ground drains too. */
const UPLIFT_FLOOR = 0.05;
/** Most strike alignment can multiply an along-strike edge's erodibility by, less one. */
export const MAX_ANISOTROPY = 3;
/** Height of the starting surface, in the solver's units, where uplift is strongest. */
const INITIAL_RELIEF = 30;
/** How much folds raise and lower the uplift at full strike alignment. */
const FOLD_AMPLITUDE = 0.6;
/** The grain starts to steer water drained from 2^GRAIN_FROM of the finest points, fully from 2^GRAIN_TO. */
const GRAIN_FROM = 3;
const GRAIN_TO = 7;

/**
 * Drainage on the point graph: heights in the solver's own units, where each
 * point sends its water, and the order to visit them in.
 *
 * `order` lists the points reached, every receiver before the points that
 * drain to it; `receiver` is -1 at an outlet.
 */
export interface Drainage {
	h: Float64Array;
	receiver: Int32Array;
	/** The slot in the graph's adjacency of the edge to the receiver. */
	receiverSlot: Int32Array;
	order: Int32Array;
	area: Float64Array;
	/** Outlets, including points that could reach no other. */
	outlet: Uint8Array;
}

export interface SolverOptions {
	/** Strike alignment, 0 to 1. */
	strikeAlignment: number;
	seedWord: number;
	iterations?: number;
	rerouteEvery?: number;
	/**
	 * How much water each point sheds, against the mean: its area counts as
	 * that much more in the power to erode. Absent, every point sheds alike.
	 */
	wetness?: Float64Array;
}

/**
 * Lets uplift raise the points and running water wear them down (Braun &
 * Willett 2013, implicit, with slope exponent 1), on the point graph.
 *
 * Uplift is in proportion to what mountains add at each point. An edge's
 * erodibility grows with how closely it runs along the belt, by
 * `1 + a·coherence·cos²`, the more so the more water it carries, so trunks settle along the range and tributaries
 * cut across it. Every few iterations the drainage is routed again: a
 * priority flood from the outlets fills hollows, and each point drains to
 * the neighbour down which water would cut fastest.
 */
export function solveStreamPower(
	graph: PointGraph,
	points: LatticePoints,
	fields: PointFields,
	options: SolverOptions
): Drainage {
	const n = graph.count;
	const iterations = options.iterations ?? ITERATIONS;
	const rerouteEvery = Math.max(1, options.rerouteEvery ?? REROUTE_EVERY);
	const alignment = Math.min(1, Math.max(0, options.strikeAlignment));
	const anisotropy = MAX_ANISOTROPY * alignment;
	const { offsets, neighbors, lengthKm, dirX, dirY } = graph;
	const outlet = Uint8Array.from(fields.outlet);

	// Uplift, from what mountains add; jittered a little so nothing ties.
	let strongest = 0;
	for (let i = 0; i < n; i++) {
		strongest = Math.max(strongest, fields.target[i]! - fields.base[i]!);
	}
	const uplift = new Float64Array(n);
	const h = new Float64Array(n);
	for (let i = 0; i < n; i++) {
		if (outlet[i]) continue;
		const jitter = hashInts(
			options.seedWord,
			points.cell[3 * i]!,
			points.cell[3 * i + 1]!,
			points.cell[3 * i + 2]!
		);
		const share = strongest > 0 ? (fields.target[i]! - fields.base[i]!) / strongest : 0;
		const folded = 1 + FOLD_AMPLITUDE * alignment * fields.coherence[i]! * fields.fold[i]!;
		uplift[i] =
			(UPLIFT_FLOOR + (1 - UPLIFT_FLOOR) * Math.max(0, share)) * folded * (0.9 + 0.2 * jitter);
		// The uplifted surface itself, so the first drainage follows the range's shape.
		h[i] = INITIAL_RELIEF * uplift[i]! + 1e-3 * jitter;
	}

	// How closely each directed slot runs along the belt, where there is one.
	const along = new Float32Array(neighbors.length);
	let finest = Infinity;
	for (let i = 0; i < n; i++) {
		const sx = fields.strikeX[i]!;
		const sy = fields.strikeY[i]!;
		const c = fields.coherence[i]!;
		for (let s = offsets[i]!; s < offsets[i + 1]!; s++) {
			const cos = dirX[s]! * sx + dirY[s]! * sy;
			along[s] = c * cos * cos;
		}
		finest = Math.min(finest, points.areaKm2[i]!);
	}
	// How much the grain steers each point's water: big rivers follow the
	// weak bands along a range, small streams fall straight down its flanks.
	// From the area drained at the last routing; nothing before the first.
	const grain = new Float32Array(n);
	const erodibility = (i: number, s: number): number => 1 + anisotropy * grain[i]! * along[s]!;

	const receiver = new Int32Array(n).fill(-1);
	const receiverSlot = new Int32Array(n).fill(-1);
	const order = new Int32Array(n);
	const area = new Float64Array(n);
	const { wetness } = options;
	/** Area weighted by the water it sheds: the area itself when all shed alike. */
	const water = wetness ? new Float64Array(n) : area;
	const filled = new Float64Array(n);
	const factor = new Float64Array(n);
	const heap = new IndexHeap(n);
	const visited = new Uint8Array(n);

	const childStart = new Int32Array(n + 1);
	const childList = new Int32Array(n);
	/**
	 * Steepest descent straight on the heights, ordered outlets first by a
	 * walk up the receivers. The implicit update keeps every point above the
	 * receiver it was given, so once the drainage has been flooded there are
	 * no hollows left to fill; false if one turned up all the same.
	 */
	const descend = (): boolean => {
		for (let i = 0; i < n; i++) filled[i] = h[i]!;
		if (!chooseReceivers()) return false;
		childStart.fill(0);
		for (let i = 0; i < n; i++) if (receiver[i]! >= 0) childStart[receiver[i]! + 1]!++;
		for (let i = 0; i < n; i++) childStart[i + 1] = childStart[i + 1]! + childStart[i]!;
		const cursor = childStart.slice(0, n);
		for (let i = 0; i < n; i++) {
			const r = receiver[i]!;
			if (r >= 0) childList[cursor[r]!++] = i;
		}
		let reached = 0;
		for (let i = 0; i < n; i++) if (outlet[i]) order[reached++] = i;
		for (let k = 0; k < reached; k++) {
			const c = order[k]!;
			for (let s = childStart[c]!; s < childStart[c + 1]!; s++) order[reached++] = childList[s]!;
		}
		return reached === n;
	};

	const chooseReceivers = (): boolean => {
		for (let i = 0; i < n; i++) {
			receiver[i] = -1;
			receiverSlot[i] = -1;
			if (outlet[i]) continue;
			let best = -1;
			let bestSlot = -1;
			let bestPower = -Infinity;
			const fi = filled[i]!;
			for (let s = offsets[i]!; s < offsets[i + 1]!; s++) {
				const nb = neighbors[s]!;
				const drop = fi - filled[nb]!;
				if (!(drop > 0)) continue;
				const power = (erodibility(i, s) * drop) / lengthKm[s]!;
				if (power > bestPower) {
					bestPower = power;
					best = nb;
					bestSlot = s;
				}
			}
			if (best < 0) return false;
			receiver[i] = best;
			receiverSlot[i] = bestSlot;
		}
		return true;
	};

	const route = (flood: boolean): void => {
		if (flood || !descend()) floodRoute();
		for (let i = 0; i < n; i++) area[i] = points.areaKm2[i]!;
		for (let k = n - 1; k >= 0; k--) {
			const i = order[k]!;
			const r = receiver[i]!;
			if (r >= 0) area[r] = area[r]! + area[i]!;
		}
		if (wetness) {
			for (let i = 0; i < n; i++) water[i] = points.areaKm2[i]! * wetness[i]!;
			for (let k = n - 1; k >= 0; k--) {
				const i = order[k]!;
				const r = receiver[i]!;
				if (r >= 0) water[r] = water[r]! + water[i]!;
			}
		}
		// The stream-power factor of each point's edge to its receiver.
		for (let i = 0; i < n; i++) {
			const s = receiverSlot[i]!;
			factor[i] = s < 0 ? 0 : (erodibility(i, s) * TIME_STEP * Math.sqrt(water[i]!)) / lengthKm[s]!;
		}
		for (let i = 0; i < n; i++) {
			const t = (Math.log2(area[i]! / finest) - GRAIN_FROM) / (GRAIN_TO - GRAIN_FROM);
			grain[i] = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
		}
	};

	const floodRoute = (): void => {
		// Priority flood from the outlets: `filled` has no hollows, and the
		// order of visits puts every point after any lower neighbour.
		visited.fill(0);
		let reached = 0;
		for (let i = 0; i < n; i++) {
			if (outlet[i]) {
				filled[i] = h[i]!;
				visited[i] = 1;
				heap.push(i, filled[i]!);
			}
		}
		let scan = 0;
		for (;;) {
			while (heap.size > 0) {
				const c = heap.pop();
				order[reached++] = c;
				const fc = filled[c]!;
				for (let s = offsets[c]!; s < offsets[c + 1]!; s++) {
					const nb = neighbors[s]!;
					if (visited[nb]) continue;
					visited[nb] = 1;
					filled[nb] = Math.max(h[nb]!, fc + 1e-9 * (1 + lengthKm[s]!));
					heap.push(nb, filled[nb]!);
				}
			}
			// Points no outlet reaches drain where they are.
			while (scan < n && visited[scan]) scan++;
			if (scan >= n) break;
			outlet[scan] = 1;
			h[scan] = 0;
			filled[scan] = 0;
			visited[scan] = 1;
			heap.push(scan, 0);
		}
		chooseReceivers();
	};

	for (let iteration = 0; iteration < iterations; iteration++) {
		if (iteration % rerouteEvery === 0) route(iteration === 0);
		for (let k = 0; k < n; k++) {
			const i = order[k]!;
			if (outlet[i]) continue;
			const f = factor[i]!;
			h[i] = (h[i]! + uplift[i]! * TIME_STEP + f * h[receiver[i]!]!) / (1 + f);
		}
	}
	route(false);
	return { h, receiver, receiverSlot, order, area, outlet };
}

/** A binary min-heap of indices by key; ties go to the smaller index. */
export class IndexHeap {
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

	#less(a: number, b: number): boolean {
		const ka = this.#keys[a]!;
		const kb = this.#keys[b]!;
		return ka < kb || (ka === kb && this.#values[a]! < this.#values[b]!);
	}

	push(value: number, key: number): void {
		let index = ++this.#size;
		this.#keys[index] = key;
		this.#values[index] = value;
		while (index > 1) {
			const parent = index >> 1;
			if (!this.#less(index, parent)) break;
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
			if (left <= this.#size && this.#less(left, smallest)) smallest = left;
			if (right <= this.#size && this.#less(right, smallest)) smallest = right;
			if (smallest === index) break;
			this.#swap(smallest, index);
			index = smallest;
		}
		return top;
	}

	#swap(a: number, b: number): void {
		const key = this.#keys[a]!;
		this.#keys[a] = this.#keys[b]!;
		this.#keys[b] = key;
		const value = this.#values[a]!;
		this.#values[a] = this.#values[b]!;
		this.#values[b] = value;
	}
}
