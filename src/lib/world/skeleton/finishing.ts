/**
 * Finishing erosion: the mountain lab's nine passes of drainage and
 * stream-power wear, run on the skeleton's elevation at close zoom.
 *
 * It runs on a lattice fixed to the world, about 150 m a cell, in blocks
 * of EROSION_CORE² cells, each grown by EROSION_MARGIN cells on every side.
 * A block is a pure function of the skeleton and its place, so every tile
 * and thread gets the same answer. Where blocks overlap, a sample is their
 * mean, each weighed down linearly to nothing at its own edge, which hides
 * the fixed borders and the drainage they cut short. Valley floors and
 * block borders are held. Erosion only ever lowers the ground: what is
 * kept is how much it wore away.
 *
 * On a planet's cube-sphere each block lies on a plane of its own, touching
 * the ground at its middle, so its cells are as square and as wide at the
 * poles as anywhere. Blocks stand in rows of latitude, as many round each
 * as leave no gap: their mean asks for no more than that.
 */
import { finishingSource } from './evaluate.js';
import type { FinishingCell, PreparedSkeleton } from './evaluate.js';
import { hashInts } from './hash.js';
import { onMap, placeOf, planeAt, RADIUS_KM, underPlane } from './space.js';
import type { Place, Plane } from './space.js';

/** Off, finishing erosion adds nothing. */
export const FINISHING_EROSION = true;
/** The lattice's cell, km. */
export const EROSION_CELL_KM = 0.15;
/** A block's own cells along each side, and the margin it is grown by on every side. */
export const EROSION_CORE = 192;
export const EROSION_MARGIN = 32;
/** A block's cells along each side, margins included. */
export const EROSION_BLOCK = EROSION_CORE + 2 * EROSION_MARGIN;
const SIZE = EROSION_BLOCK;
const COUNT = SIZE * SIZE;
const PASSES = 9;
/**
 * Threshold hillslope angle, degrees: ground the passes leave steeper than
 * this towards its receiver fails down to it, as real hillslopes do past
 * their threshold (Burbank et al. 1996; Montgomery & Brandon 2002). Without
 * it the channels cut cliffs a cell wide: a third of a high range's ground
 * read steeper than 45° at 90 m. See docs/relief-skeleton/calibration.md.
 */
const FAILURE_ANGLE = 45;
/** The most a cell stands above its receiver a cell away, m. */
const FAILURE_RISE = Math.tan((FAILURE_ANGLE * Math.PI) / 180) * EROSION_CELL_KM * 1000;
/** Blocks kept per thread: about 16 MB. */
const CACHE_BLOCKS = 64;
const KM_PER_DEGREE = 111.32;
const CELL_LAT = EROSION_CELL_KM / KM_PER_DEGREE;
/** Longitudes never stretch by more than this, near the poles. */
const MIN_COS = 0.05;

/** One block: how much erosion wore away at each of its cells, m (0 or less). */
interface Block {
	delta: Float32Array;
}

/** Each prepared skeleton's blocks, most recently used last. */
const caches = new WeakMap<PreparedSkeleton, Map<number, Block>>();

/** A block row's longitude step and how many blocks go round the globe (0: not a globe). */
function rowFrame(prepared: PreparedSkeleton, row: number): { step: number; around: number } {
	const centre = (row + 0.5) * EROSION_CORE * CELL_LAT;
	const cos = Math.max(MIN_COS, Math.cos((Math.min(89.9, Math.abs(centre)) * Math.PI) / 180));
	let step = CELL_LAT / cos;
	if (!prepared.globe) return { step, around: 0 };
	// A whole number of blocks round the globe, so the lattice meets itself.
	const around = Math.max(1, Math.round(360 / (EROSION_CORE * step)));
	step = 360 / (around * EROSION_CORE);
	return { step, around };
}

const RADIANS = Math.PI / 180;
/** A cube-sphere's rows of blocks: this many from the equator to each pole, no farther apart than a core. */
const SPHERE_ROWS = Math.ceil((90 * KM_PER_DEGREE) / (EROSION_CORE * EROSION_CELL_KM));
/** The height of a row, radians. */
const SPHERE_ROW = Math.PI / 2 / SPHERE_ROWS;
/** How far from its middle a block's corners lie, radians. */
const SPHERE_CORNER = ((SIZE / 2) * Math.SQRT2 * EROSION_CELL_KM) / RADIUS_KM;

/** The middle of a cube-sphere's row of blocks, radians, and how many stand round it. */
function sphereRow(row: number): { latitude: number; around: number } {
	// At its edge nearer the equator, where the row is longest.
	const edge = (row >= 0 ? row : -row - 1) * SPHERE_ROW;
	return {
		latitude: (row + 0.5) * SPHERE_ROW,
		around: Math.ceil((2 * Math.PI * Math.cos(edge)) / SPHERE_ROW)
	};
}

/** The plane block (column, row) of a cube-sphere lies on. */
function blockPlane(column: number, row: number): Plane {
	const { latitude, around } = sphereRow(row);
	const [x, y, z] = placeOf(((column + 0.5) / around) * 360, latitude / RADIANS, [0, 0, 0]);
	return planeAt({ x: Float64Array.of(x), y: Float64Array.of(y), z: Float64Array.of(z) }, 0);
}

/** The key of block (column, row). */
const keyOf = (column: number, row: number) => (row + 32768) * 65536 + (column + 32768);

/**
 * The block at (column, row), built on first use. Its cell (i, j) lies at
 * lattice node (column · CORE − MARGIN + i, row · CORE − MARGIN + j). On a
 * cube-sphere, cell (SIZE / 2, SIZE / 2) is the block's middle.
 */
function blockAt(prepared: PreparedSkeleton, column: number, row: number): Block {
	let cache = caches.get(prepared);
	if (!cache) {
		cache = new Map();
		caches.set(prepared, cache);
	}
	const key = keyOf(column, row);
	const hit = cache.get(key);
	if (hit) {
		cache.delete(key);
		cache.set(key, hit);
		return hit;
	}
	const block = buildBlock(prepared, column, row);
	if (cache.size >= CACHE_BLOCKS) cache.delete(cache.keys().next().value!);
	cache.set(key, block);
	return block;
}

/** Builds block (column, row): the skeleton's ground, then the lab's passes over it. */
export function buildBlock(prepared: PreparedSkeleton, column: number, row: number): Block {
	const plane = prepared.valleys.space && blockPlane(column, row);
	const { step } = rowFrame(prepared, row);
	const { extent } = prepared;
	const place: Place = [0, 0, 0];
	const terrain = prepared.terrain!;
	const land = new Float64Array(2);
	const cell: FinishingCell = { elevation: 0, blend: 1, uplift: 0 };
	const h = new Float64Array(COUNT);
	const source = new Float64Array(COUNT);
	const uplift = new Float64Array(COUNT);
	const fixed = new Uint8Array(COUNT);
	const x0 = extent.minX + (column * EROSION_CORE - EROSION_MARGIN) * step;
	const y0 = (row * EROSION_CORE - EROSION_MARGIN) * CELL_LAT;
	for (let j = 0; j < SIZE; j++) {
		let y = y0 + j * CELL_LAT;
		for (let i = 0; i < SIZE; i++) {
			let x = x0 + i * step;
			if (plane) {
				const east = (i - SIZE / 2) * CELL_LAT;
				[x, y] = onMap(...underPlane(plane, east, (j - SIZE / 2) * CELL_LAT, place));
			} else if (prepared.globe) x = extent.minX + ((((x - extent.minX) % 360) + 360) % 360);
			terrain(x, y, land);
			const target = land[0]!;
			const base = land[1]!;
			finishingSource(prepared, x, y, target, base, cell);
			const k = j * SIZE + i;
			h[k] = cell.elevation;
			source[k] = cell.elevation;
			uplift[k] = cell.uplift;
			fixed[k] = cell.blend === 0 || i === 0 || j === 0 || i === SIZE - 1 || j === SIZE - 1 ? 1 : 0;
		}
	}
	finishingPasses(h, uplift, fixed, hashInts(prepared.seedWord, column, row, 0x0e70));
	const delta = new Float32Array(COUNT);
	for (let k = 0; k < COUNT; k++) delta[k] = Math.min(0, h[k]! - source[k]!);
	return { delta };
}

/** A block's weight at `u` cells into its core along one axis: 1 inside, 0 at its edge. */
function weightAt(u: number): number {
	return Math.max(
		0,
		Math.min(
			1,
			(u + EROSION_MARGIN) / (2 * EROSION_MARGIN),
			(EROSION_CORE + EROSION_MARGIN - u) / (2 * EROSION_MARGIN)
		)
	);
}

/** Cubic B-spline weights at fraction `t`, into `out`. */
function splineWeights(t: number, out: Float64Array): void {
	const u = 1 - t;
	const t2 = t * t;
	out[0] = (u * u * u) / 6;
	out[1] = (3 * t2 * t - 6 * t2 + 4) / 6;
	out[2] = (-3 * t2 * t + 3 * t2 + 3 * t + 1) / 6;
	out[3] = (t2 * t) / 6;
}

const weightsA = new Float64Array(4);
const weightsB = new Float64Array(4);

/**
 * A block's wear at cell coordinates (a, b), from its first cell, by cubic
 * B-spline: smooth across cell edges, where a bilinear read would crease
 * the shading, and never above the wear around it, so it only lowers.
 */
function readBlock(block: Block, a: number, b: number): number {
	const i = Math.floor(a);
	const j = Math.floor(b);
	splineWeights(a - i, weightsA);
	splineWeights(b - j, weightsB);
	const d = block.delta;
	let sum = 0;
	for (let n = 0; n < 4; n++) {
		const r = Math.min(SIZE - 1, Math.max(0, j - 1 + n)) * SIZE;
		let row = 0;
		for (let m = 0; m < 4; m++) {
			row += weightsA[m]! * d[r + Math.min(SIZE - 1, Math.max(0, i - 1 + m))]!;
		}
		sum += weightsB[n]! * row;
	}
	return sum;
}

/**
 * How much finishing erosion lowers the ground at (x, y), m (0 or less):
 * the weighted mean of the covering blocks. Needs the skeleton's terrain.
 */
export function finishingErosion(prepared: PreparedSkeleton, x: number, y: number): number {
	if (!FINISHING_EROSION || !prepared.terrain) return 0;
	if (prepared.valleys.space) return erosionOnSphere(prepared, x, y);
	const v = y / CELL_LAT;
	const row0 = Math.floor(v / EROSION_CORE);
	let sum = 0;
	let weights = 0;
	for (let row = row0 - 1; row <= row0 + 1; row++) {
		const uRow = v - row * EROSION_CORE;
		const wRow = weightAt(uRow);
		if (wRow <= 0) continue;
		const { step, around } = rowFrame(prepared, row);
		let X = x - prepared.extent.minX;
		if (around) X = ((X % 360) + 360) % 360;
		const w = X / step;
		const column0 = Math.floor(w / EROSION_CORE);
		for (let column = column0 - 1; column <= column0 + 1; column++) {
			const uColumn = w - column * EROSION_CORE;
			const wColumn = weightAt(uColumn);
			if (wColumn <= 0) continue;
			const id = around ? ((column % around) + around) % around : column;
			const block = blockAt(prepared, id, row);
			const weight = wRow * wColumn;
			sum += weight * readBlock(block, uColumn + EROSION_MARGIN, uRow + EROSION_MARGIN);
			weights += weight;
		}
	}
	return weights > 0 ? sum / weights : 0;
}

/** The same on a cube-sphere. */
function erosionOnSphere(prepared: PreparedSkeleton, x: number, y: number): number {
	const latitude = y * RADIANS;
	const sinY = Math.sin(latitude);
	const cosY = Math.cos(latitude);
	const perRadian = RADIUS_KM / EROSION_CELL_KM;
	const row0 = Math.floor(latitude / SPHERE_ROW);
	let sum = 0;
	let weights = 0;
	for (
		let row = Math.max(-SPHERE_ROWS, row0 - 1);
		row <= Math.min(SPHERE_ROWS - 1, row0 + 1);
		row++
	) {
		const { latitude: middle, around } = sphereRow(row);
		// The blocks of the row whose corners may lie as far as this.
		const left = Math.sin(SPHERE_CORNER / 2) ** 2 - Math.sin((latitude - middle) / 2) ** 2;
		if (left <= 0) continue;
		const sinRow = Math.sin(middle);
		const cosRow = Math.cos(middle);
		const share = Math.sqrt(left / Math.max(1e-12, cosY * cosRow));
		const at = (x / 360) * around - 0.5;
		const reach = share >= 1 ? around / 2 : (Math.asin(share) / Math.PI) * around;
		const first = Math.ceil(at - reach);
		const last = Math.min(first + around - 1, Math.floor(at + reach));
		for (let column = first; column <= last; column++) {
			const turn = ((at - column) / around) * 2 * Math.PI;
			const across = cosY * Math.cos(turn);
			if (sinY * sinRow + across * cosRow <= 0) continue;
			const a = cosY * Math.sin(turn) * perRadian + SIZE / 2;
			const b = (sinY * cosRow - across * sinRow) * perRadian + SIZE / 2;
			const weight = weightAt(a - EROSION_MARGIN) * weightAt(b - EROSION_MARGIN);
			if (weight <= 0) continue;
			const block = blockAt(prepared, ((column % around) + around) % around, row);
			sum += weight * readBlock(block, a, b);
			weights += weight;
		}
	}
	return weights > 0 ? sum / weights : 0;
}

const OFFSETS = [-SIZE - 1, -SIZE, -SIZE + 1, -1, 1, SIZE - 1, SIZE, SIZE + 1];

/**
 * The lab's nine passes of drainage and stream-power erosion over one
 * block, EROSION_BLOCK cells a side, in place:
 * each pass routes water by a priority flood over jittered positions, adds
 * up the drainage area, then lowers each cell towards its receiver,
 * downstream first, with uplift. Fixed cells keep their height.
 */
export function finishingPasses(
	h: Float64Array,
	uplift: Float64Array,
	fixed: Uint8Array,
	seed: number
): void {
	const order = new Int32Array(COUNT);
	const parent = new Int32Array(COUNT);
	const length = new Float32Array(COUNT);
	const area = new Float64Array(COUNT);
	const distances = new Float32Array(COUNT * 8);
	const jitterX = new Float32Array(COUNT);
	const jitterY = new Float32Array(COUNT);
	let state = seed >>> 0;
	const jitter = () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return 0.58 * (state / 4294967296 - 0.5);
	};
	for (let i = 0; i < COUNT; i++) {
		jitterX[i] = jitter();
		jitterY[i] = jitter();
	}
	for (let i = SIZE + 1; i < COUNT - SIZE - 1; i++) {
		for (let k = 0; k < 8; k++) {
			const j = i + OFFSETS[k]!;
			const dx = (j % SIZE) - (i % SIZE) + jitterX[j]! - jitterX[i]!;
			const dy = Math.floor(j / SIZE) - Math.floor(i / SIZE) + jitterY[j]! - jitterY[i]!;
			distances[i * 8 + k] = Math.sqrt(dx * dx + dy * dy);
		}
	}
	// A priority flood gives every pit and flat an outlet; ties break by cell index.
	const heap = new Int32Array(COUNT);
	// Each heap entry's level beside it, to compare without looking it up.
	const keys = new Float64Array(COUNT);
	const seen = new Uint8Array(COUNT);
	const level = new Float64Array(COUNT);
	const borders: number[] = [];
	for (let i = 0; i < COUNT; i++) {
		if (i < SIZE || i >= COUNT - SIZE || i % SIZE === 0 || i % SIZE === SIZE - 1) borders.push(i);
	}
	for (let pass = 0; pass < PASSES; pass++) {
		seen.fill(0);
		area.fill(1);
		parent.fill(-1);
		level.set(h);
		let size = 0;
		const push = (a: number, la: number) => {
			let k = size++;
			while (k) {
				const p = (k - 1) >> 1;
				const lb = keys[p]!;
				if (la > lb || (la === lb && a > heap[p]!)) break;
				heap[k] = heap[p]!;
				keys[k] = lb;
				k = p;
			}
			heap[k] = a;
			keys[k] = la;
		};
		for (const i of borders) {
			seen[i] = 1;
			push(i, level[i]!);
		}
		let n = 0;
		while (size) {
			// Pop the lowest.
			const i = heap[0]!;
			const li = keys[0]!;
			size--;
			const last = heap[size]!;
			const ll = keys[size]!;
			let k = 0;
			for (;;) {
				let c = 2 * k + 1;
				if (c >= size) break;
				let lc = keys[c]!;
				if (c + 1 < size) {
					const l2 = keys[c + 1]!;
					if (l2 < lc || (l2 === lc && heap[c + 1]! < heap[c]!)) {
						c++;
						lc = l2;
					}
				}
				if (lc > ll || (lc === ll && heap[c]! > last)) break;
				heap[k] = heap[c]!;
				keys[k] = lc;
				k = c;
			}
			heap[k] = last;
			keys[k] = ll;
			order[n++] = i;
			// Only border cells have neighbours off the block, and the cells
			// across a side are borders already seen.
			for (let o = 0; o < 8; o++) {
				const j = i + OFFSETS[o]!;
				if (j < 0 || j >= COUNT || seen[j]) continue;
				seen[j] = 1;
				const hj = h[j]!;
				const lj = hj > li ? hj : li;
				level[j] = lj;
				parent[j] = i;
				push(j, lj);
			}
		}
		// Each cell drains down its steepest slope, or as the flood reached it.
		for (let r = 1; r < SIZE - 1; r++) {
			for (let i = r * SIZE + 1; i < (r + 1) * SIZE - 1; i++) {
				const li = level[i]!;
				let best = 0;
				let bestK = -1;
				const base = i * 8;
				for (let k = 0; k < 8; k++) {
					const slope = (li - level[i + OFFSETS[k]!]!) / distances[base + k]!;
					if (slope > best) {
						best = slope;
						bestK = k;
					}
				}
				if (bestK < 0) bestK = OFFSETS.indexOf(parent[i]! - i);
				parent[i] = i + OFFSETS[bestK]!;
				length[i] = distances[base + bestK]!;
			}
		}
		for (let k = COUNT - 1; k >= 0; k--) {
			const i = order[k]!;
			if (parent[i]! >= 0) area[parent[i]!] = area[parent[i]!]! + area[i]!;
		}
		// Implicit stream-power step for slope exponent 1, downstream first.
		for (let o = 0; o < COUNT; o++) {
			const i = order[o]!;
			if (fixed[i]) continue;
			const p = parent[i]!;
			const rate = (0.26 * Math.sqrt(area[i]!)) / length[i]!;
			const worn = (Math.max(h[i]!, h[p]!) + uplift[i]! + rate * h[p]!) / (1 + rate);
			// Ground steeper than the threshold slope fails down to it.
			h[i] = Math.min(worn, h[p]! + FAILURE_RISE * length[i]!);
		}
	}
}
