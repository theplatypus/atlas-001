/**
 * The mountain-lab experiment, ported exactly.
 *
 * `docs/mountain-lab/mountain-lab.html` generates one 360 x 360 heightmap
 * for a whole mountain range: two ridge curves set the high ground, a
 * connected tree of valley curves the low ground, and nine passes of
 * drainage and stream-power erosion cut finer features. This port keeps its
 * arithmetic exactly - the same noise, curve sampling, bins, Float32 jitter,
 * heap order and update order - so its output hashes to the experiment's
 * (see `tests/unit/mountainLab.test.ts`). It is the reference the world's
 * relief skeleton is calibrated against; it is not used by generation.
 *
 * Coordinates are in the unit square, x rightwards and y downwards.
 */

export type LabPoint = [number, number];

/** Samples per side of the heightmap. */
export const LAB_N = 360;
const N = LAB_N;
const COUNT = N * N;
const SAMPLES_PER_SPAN = 64;

/** The experiment's default curves: valleys 0-5 from mouth upstream, then the two ridges. */
export const LAB_DEFAULTS: readonly LabPoint[][] = [
	[
		[0, 0.55],
		[0.22, 0.63],
		[0.47, 0.6],
		[0.74, 0.47],
		[1, 0.3]
	],
	[
		[0.22, 0.64],
		[0.18, 0.49],
		[0.26, 0.33],
		[0.22, 0.13]
	],
	[
		[0.47, 0.56],
		[0.46, 0.69],
		[0.36, 0.79],
		[0.32, 0.93]
	],
	[
		[0.74, 0.47],
		[0.65, 0.38],
		[0.67, 0.24],
		[0.61, 0.07]
	],
	[
		[0.18, 0.49],
		[0.1, 0.42],
		[0.05, 0.29]
	],
	[
		[0.46, 0.69],
		[0.62, 0.76],
		[0.74, 0.86],
		[0.92, 0.91]
	],
	[
		[0.02, 0.36],
		[0.24, 0.24],
		[0.51, 0.35],
		[0.75, 0.21],
		[0.98, 0.09]
	],
	[
		[0.02, 0.86],
		[0.27, 0.91],
		[0.53, 0.81],
		[0.77, 0.76],
		[0.99, 0.63]
	]
];

/** Each valley's `[parent valley, parent anchor]`; the trunk has none. */
export const LAB_JOINS: readonly ([number, number] | null)[] = [
	null,
	[0, 1],
	[0, 2],
	[0, 3],
	[1, 1],
	[2, 1]
];

/** Index of the first ridge curve. */
export const LAB_RIDGE_START = LAB_JOINS.length;

/** The default curves, copied and connected. */
export function labDefaultCurves(): LabPoint[][] {
	return connectLab(LAB_DEFAULTS.map((curve) => curve.map((p) => [p[0], p[1]] as LabPoint)));
}

/** Sets every tributary's first point to the parent anchor it joins, in place. */
export function connectLab(controls: LabPoint[][]): LabPoint[][] {
	for (let k = 1; k < LAB_JOINS.length; k++) {
		const [parent, node] = LAB_JOINS[k]!;
		controls[k]![0] = controls[parent]![node]!;
	}
	return controls;
}

/** Whether curve `k` takes part with `branches` side valleys. */
export function labActive(k: number, branches: number): boolean {
	return k <= branches || k >= LAB_RIDGE_START;
}

/** Uniform Catmull-Rom through the points: 64 samples per span, then the last point. */
export function labSpline(points: readonly LabPoint[]): LabPoint[] {
	const out: LabPoint[] = [];
	for (let i = 0; i < points.length - 1; i++) {
		const a = points[Math.max(0, i - 1)]!;
		const b = points[i]!;
		const c = points[i + 1]!;
		const d = points[Math.min(i + 2, points.length - 1)]!;
		for (let k = 0; k < SAMPLES_PER_SPAN; k++) {
			const t = k / SAMPLES_PER_SPAN;
			const at = (j: 0 | 1) => {
				const v = b[j];
				return (
					v +
					0.5 *
						t *
						(c[j] -
							a[j] +
							t * (2 * a[j] - 5 * v + 4 * c[j] - d[j] + t * (-a[j] + 3 * v - 3 * c[j] + d[j])))
				);
			};
			out.push([at(0), at(1)]);
		}
	}
	const last = points[points.length - 1]!;
	out.push([last[0], last[1]]);
	return out;
}

function hash(i: number, j: number, seed: number): number {
	let h = seed ^ Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}

/** 2D value noise in [-1, 1), the experiment's. */
export function labNoise(x: number, y: number, seed: number): number {
	const i = Math.floor(x);
	const j = Math.floor(y);
	let u = x - i;
	let v = y - j;
	u = u * u * (3 - 2 * u);
	v = v * v * (3 - 2 * v);
	const a = hash(i, j, seed) * (1 - u) + hash(i + 1, j, seed) * u;
	const b = hash(i, j + 1, seed) * (1 - u) + hash(i + 1, j + 1, seed) * u;
	return a * (1 - v) + b * v;
}

/**
 * A curve as drawn: the spline through its anchors, bent between them along
 * the normal by seeded noise that tapers to nothing at every anchor.
 */
export function labLine(
	points: readonly LabPoint[],
	index: number,
	seed: number,
	strength: number
): LabPoint[] {
	const line = labSpline(points);
	if (!strength) return line;
	const salt = seed ^ Math.imul(index + 1, 17431);
	let distance = 0;
	return line.map(([x, y], j) => {
		if (j) distance += Math.hypot(x - line[j - 1]![0], y - line[j - 1]![1]);
		const step = j % SAMPLES_PER_SPAN;
		if (step === 0) return [x, y] as LabPoint;
		const span = Math.floor(j / SAMPLES_PER_SPAN);
		const a = points[span]!;
		const b = points[span + 1]!;
		const scale = Math.min(0.23, Math.hypot(b[0] - a[0], b[1] - a[1]));
		const dx = line[j + 1]![0] - line[j - 1]![0];
		const dy = line[j + 1]![1] - line[j - 1]![1];
		const tangent = Math.hypot(dx, dy);
		if (tangent < 1e-8) return [x, y] as LabPoint;
		const taper = Math.sin((Math.PI * step) / SAMPLES_PER_SPAN) ** 2;
		const bends =
			0.13 * labNoise(distance * 13, 1.3, salt) +
			0.04 * labNoise(distance * 33, 3.8, salt) +
			0.012 * labNoise(distance * 69, 6.1, salt);
		const offset = (strength * taper * scale * bends) / tangent;
		return [x - dy * offset, y + dx * offset] as LabPoint;
	});
}

interface ValleySample {
	x: number;
	y: number;
	z: number;
	width: number;
	shoulder: number;
	k: number;
	along: number;
	tx: number;
	ty: number;
	head: number;
	basin: number;
}

/** What the generator builds before eroding: useful to inspect each stage. */
export interface LabStages {
	/** The surface before erosion. */
	carved: Float64Array;
	/** The surface after the nine erosion passes. */
	eroded: Float64Array;
}

/** Generates the heightmap: 360 x 360 elevations, row-major. */
export function generateLab(
	seed: number,
	controls: readonly (readonly LabPoint[])[],
	branches = 5,
	strength = 0.75
): Float64Array {
	return generateLabStages(seed, controls, branches, strength).eroded;
}

/** Generates the heightmap, keeping the surface before erosion too. */
export function generateLabStages(
	seed: number,
	controls: readonly (readonly LabPoint[])[],
	branches = 5,
	strength = 0.75
): LabStages {
	const lines = controls.map((points, k) => labLine(points, k, seed, strength));
	// A longitudinal profile from outlet to headwaters. Every branch inherits
	// its parent's elevation exactly at the shared control point.
	const valleyBins: ValleySample[][] = Array.from({ length: 256 }, () => []);
	const profiles: number[][] = [];
	for (let k = 0; k <= branches; k++) {
		const join = LAB_JOINS[k];
		let z = join ? profiles[join[0]]![join[1] * SAMPLES_PER_SPAN]! : 0.018;
		const trunk = k === 0;
		const basin = 0.5 + 0.5 * labNoise(k * 5.7, 2.1, seed + 906);
		const grade = trunk ? 0.028 : 0.085 + 0.095 * basin;
		const width = trunk ? 0.022 : (k <= 3 ? 0.012 : 0.006) * (0.5 + basin);
		const shoulder = trunk ? 0.19 : (k <= 3 ? 0.13 : 0.075) * (0.8 + 0.4 * basin);
		const line = lines[k]!;
		let station = 0;
		const stations = line.map(([x, y], j) => {
			if (j) station += Math.hypot(x - line[j - 1]![0], y - line[j - 1]![1]);
			return station;
		});
		const profile: number[] = [];
		profiles[k] = profile;
		line.forEach(([x, y], j) => {
			const along = stations[j]!;
			const head = along / (station || 1);
			if (j) z += grade * (stations[j]! - stations[j - 1]!) * (trunk ? 1 : 0.4 + 2 * head * head);
			profile.push(z);
			const channelWidth =
				width *
				(trunk ? 1 - 0.4 * head : 1 - 0.93 * head) *
				(1 + strength * 0.7 * labNoise(x * 8, y * 8, seed + 57));
			const wallWidth = shoulder * (1 + strength * 0.32 * labNoise(x * 7, y * 7, seed + 83));
			const before = line[Math.max(0, j - 1)]!;
			const after = line[Math.min(j + 1, line.length - 1)]!;
			const tx = after[0] - before[0];
			const ty = after[1] - before[1];
			const p: ValleySample = {
				x,
				y,
				z,
				width: channelWidth,
				shoulder: wallWidth,
				k,
				along,
				tx,
				ty,
				head,
				basin
			};
			const r = channelWidth * 1.22 + wallWidth * 1.25;
			for (
				let by = Math.max(0, Math.floor((y - r) * 16));
				by <= Math.min(15, Math.floor((y + r) * 16));
				by++
			) {
				for (
					let bx = Math.max(0, Math.floor((x - r) * 16));
					bx <= Math.min(15, Math.floor((x + r) * 16));
					bx++
				)
					valleyBins[16 * by + bx]!.push(p);
			}
		});
	}
	const ridges = lines.slice(LAB_RIDGE_START).flat();
	const h = new Float64Array(COUNT);
	const uplift = new Float64Array(COUNT);
	const fixed = new Uint8Array(COUNT);
	const closest: (ValleySample | undefined)[] = new Array(branches + 1);
	const squared = new Float64Array(branches + 1);
	for (let i = 0; i < COUNT; i++) {
		const x = (i % N) / (N - 1);
		const y = Math.floor(i / N) / (N - 1);
		let nearest = 0.27 * 0.27;
		for (const p of ridges) {
			const dx = x - p[0];
			const dy = y - p[1];
			nearest = Math.min(nearest, dx * dx + dy * dy);
		}
		const crest = 1 + strength * 0.48 * labNoise(x * 8, y * 8, seed + 179);
		const breadth = 1 + strength * 0.42 * labNoise(x * 5, y * 5, seed + 311);
		const relief = 0.095 + 0.19 * crest * Math.exp(-nearest / (0.012 * breadth));
		const texture =
			0.034 * labNoise(x * 7, y * 7, seed) +
			0.015 * labNoise(x * 19, y * 19, seed) +
			0.005 * labNoise(x * 56, y * 56, seed);
		const high = 0.018 + 0.035 * x + relief + texture;
		const bin = 16 * Math.min(15, Math.floor(16 * y)) + Math.min(15, Math.floor(16 * x));
		const roughness = 1 + 0.22 * labNoise(x * 15, y * 15, seed);
		h[i] = high;
		let blend = 1;
		// One projection per valley, so its two flanks can carry different gullies.
		closest.fill(undefined);
		squared.fill(Infinity);
		for (const p of valleyBins[bin]!) {
			const dx = x - p.x;
			const dy = y - p.y;
			const d2 = dx * dx + dy * dy;
			if (d2 < squared[p.k]!) {
				squared[p.k] = d2;
				closest[p.k] = p;
			}
		}
		for (const p of closest) {
			if (!p) continue;
			const d = Math.sqrt(squared[p.k]!);
			const side = p.tx * (y - p.y) - p.ty * (x - p.x) > 0 ? 1 : -1;
			const w = p.width * roughness;
			const wall = p.shoulder * (1 + side * 0.21 * labNoise(x * 5, y * 5, seed + 101));
			const t = Math.max(0, (d - w) / wall);
			if (t >= 1) continue;
			// Gullies offset and warped uphill, for sweeping, unequal interfluves.
			const salt = seed + 157 * p.k + 431 * side;
			const phase = p.along * 18 + side * d * 6 + 1.4 * labNoise(x * 7, y * 7, salt);
			const wave = Math.abs(Math.sin(Math.PI * phase));
			const tributary = Math.abs(
				Math.sin(Math.PI * (phase * 1.83 + 0.8 * labNoise(x * 12, y * 12, salt + 81)))
			);
			const spur = 0.48 + 0.4 * wave ** 0.75 + 0.12 * tributary;
			const exponent = p.k === 0 ? 0.7 : 0.63 + 0.65 * p.basin + 0.18 * p.head;
			const flank = (1 - (1 - t) ** 2) ** exponent;
			const f = flank * (1 - (1 - spur) * (1 - t) ** 0.7);
			const floorEdge = Math.min(1, d / w);
			const innerOffset = 0.38 * w * labNoise(p.along * 26, 2, seed + 51 * p.k);
			const channel = (side * d - innerOffset) / (0.0015 + 0.11 * w);
			const bed =
				p.z +
				0.0024 * floorEdge +
				0.0027 * labNoise(x * 42, y * 42, seed + 763) * floorEdge -
				0.0026 * Math.exp(-channel * channel) * (1 - floorEdge);
			h[i] = Math.min(h[i]!, bed + f * (high - bed));
			blend = Math.min(blend, f);
		}
		uplift[i] =
			blend *
			(0.001 + 0.0035 * Math.exp(-nearest / 0.008)) *
			(0.83 + 0.17 * labNoise(x * 6, y * 6, seed + 416));
		fixed[i] = blend === 0 || i < N || i >= COUNT - N || i % N === 0 || i % N === N - 1 ? 1 : 0;
	}
	const carved = h.slice();
	erodeLab(h, uplift, fixed, seed);
	return { carved, eroded: h };
}

const OFFSETS = [-N - 1, -N, -N + 1, -1, 1, N - 1, N, N + 1];

/** The experiment's nine passes of drainage and stream-power erosion, in place. */
function erodeLab(h: Float64Array, uplift: Float64Array, fixed: Uint8Array, seed: number): void {
	const order = new Int32Array(COUNT);
	const parent = new Int32Array(COUNT);
	const length = new Float64Array(COUNT);
	const area = new Float64Array(COUNT);
	// Jittered routing positions soften the compass bias of an eight-neighbour grid.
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
	for (let i = N + 1; i < COUNT - N - 1; i++) {
		for (let k = 0; k < 8; k++) {
			const j = i + OFFSETS[k]!;
			distances[i * 8 + k] = Math.hypot(
				(j % N) - (i % N) + jitterX[j]! - jitterX[i]!,
				Math.floor(j / N) - Math.floor(i / N) + jitterY[j]! - jitterY[i]!
			);
		}
	}
	// A priority flood gives every pit and flat an outlet; heap ties break by cell index.
	const heap = new Int32Array(COUNT);
	const seen = new Uint8Array(COUNT);
	const level = new Float64Array(COUNT);
	let size = 0;
	const less = (a: number, b: number) => level[a]! < level[b]! || (level[a] === level[b] && a < b);
	const push = (a: number) => {
		let k = size++;
		while (k) {
			const p = (k - 1) >> 1;
			if (!less(a, heap[p]!)) break;
			heap[k] = heap[p]!;
			k = p;
		}
		heap[k] = a;
	};
	const pop = () => {
		const a = heap[0]!;
		const last = heap[--size]!;
		let k = 0;
		while (2 * k + 1 < size) {
			let c = 2 * k + 1;
			if (c + 1 < size && less(heap[c + 1]!, heap[c]!)) c++;
			if (!less(heap[c]!, last)) break;
			heap[k] = heap[c]!;
			k = c;
		}
		heap[k] = last;
		return a;
	};
	const border = (i: number) => i < N || i >= COUNT - N || i % N === 0 || i % N === N - 1;
	for (let pass = 0; pass < 9; pass++) {
		seen.fill(0);
		area.fill(1);
		parent.fill(-1);
		level.set(h);
		for (let i = 0; i < COUNT; i++) {
			if (border(i)) {
				seen[i] = 1;
				push(i);
			}
		}
		let n = 0;
		while (size) {
			const i = pop();
			order[n++] = i;
			for (const delta of OFFSETS) {
				const j = i + delta;
				if (j < 0 || j >= COUNT || Math.abs((j % N) - (i % N)) > 1 || seen[j]) continue;
				seen[j] = 1;
				level[j] = Math.max(h[j]!, level[i]!);
				parent[j] = i;
				push(j);
			}
		}
		for (let o = 0; o < COUNT; o++) {
			const i = order[o]!;
			if (parent[i]! < 0) continue;
			let best = 0;
			for (let k = 0; k < 8; k++) {
				const j = i + OFFSETS[k]!;
				const slope = (level[i]! - level[j]!) / distances[i * 8 + k]!;
				if (slope > best) {
					best = slope;
					parent[i] = j;
				}
			}
			length[i] = distances[i * 8 + OFFSETS.indexOf(parent[i]! - i)]!;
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
			h[i] = (Math.max(h[i]!, h[p]!) + uplift[i]! + rate * h[p]!) / (1 + rate);
		}
	}
}

/**
 * The experiment's shading, as 8-bit RGBA: one 1-2-1 smoothing of the
 * interior, then light from the north-north-west on the slopes.
 */
export function shadeLab(heights: Float64Array): Uint8ClampedArray {
	const h = heights.slice();
	for (let y = 1; y < N - 1; y++) {
		for (let x = 1; x < N - 1; x++) {
			const i = y * N + x;
			h[i] =
				(4 * heights[i]! +
					2 * (heights[i - 1]! + heights[i + 1]! + heights[i - N]! + heights[i + N]!) +
					heights[i - N - 1]! +
					heights[i - N + 1]! +
					heights[i + N - 1]! +
					heights[i + N + 1]!) /
				16;
		}
	}
	const rgba = new Uint8ClampedArray(COUNT * 4);
	for (let i = 0; i < COUNT; i++) {
		const x = i % N;
		const y = Math.floor(i / N);
		const dx = (h[i + (x < N - 1 ? 1 : 0)]! - h[i - (x > 0 ? 1 : 0)]!) * N * 0.5;
		const dy = (h[i + (y < N - 1 ? N : 0)]! - h[i - (y > 0 ? N : 0)]!) * N * 0.5;
		const light = (0.29 * dx + 0.63 * dy + 0.72) / Math.hypot(dx, dy, 1);
		const value = Math.min(252, Math.max(28, 143 + 135 * light));
		rgba[4 * i] = value;
		rgba[4 * i + 1] = value;
		rgba[4 * i + 2] = value;
		rgba[4 * i + 3] = 255;
	}
	return rgba;
}
