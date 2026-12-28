import { rasterSpec } from '../fields/grid.js';
import type { DetailField } from '../detail/snapshot.js';
import { sampleBilinear } from '../detail/bicubic.js';
import type { SkeletonCurves } from './curves.js';
import { KM_PER_DEGREE } from '../fields/lonLatGrid.js';
import type { PreparedSkeleton } from './evaluate.js';
import { valleyWidths } from './evaluate.js';

/**
 * Measures of a generated mountain range against real ones: the
 * calibration of the relief skeleton (see `docs/relief-skeleton/calibration.md`).
 *
 * Pure functions on plain data and elevation functions, in metres and km as
 * generated, never stretched. The calibration script and the unit tests
 * import the same code.
 */

/** Anchors as plain arrays: valley anchors carry the area they drain. */
export interface AnchorSet {
	count: number;
	x: ArrayLike<number>;
	y: ArrayLike<number>;
	z: ArrayLike<number>;
	area?: ArrayLike<number>;
}

/** A calibration window: a circle in the high mountains. */
export interface CalibrationWindow {
	x: number;
	y: number;
	/** Bed elevation of the anchor it is centred on, m. */
	z: number;
	area: number;
	radiusKm: number;
}

/** Windows are centred on anchors draining this much, km². */
export const WINDOW_AREA: readonly [number, number] = [1000, 4000];
/** With a crest above this (m)... */
export const WINDOW_CREST = 3500;
/** ...within this many km. */
export const WINDOW_CREST_KM = 20;
/** Each this far from the ones taken before, km: the lab's square. */
export const WINDOW_APART_KM = 47;
export const WINDOW_RADIUS_KM = 5;
export const MAX_WINDOWS = 8;

/** Distance between two places, km, on the local plane of their middle latitude. */
export function distanceKm(ax: number, ay: number, bx: number, by: number): number {
	let dx = bx - ax;
	dx -= 360 * Math.round(dx / 360);
	const kx = KM_PER_DEGREE * Math.cos((((ay + by) / 2) * Math.PI) / 180);
	return Math.hypot(dx * kx, (by - ay) * KM_PER_DEGREE);
}

/**
 * The calibration windows of a world: circles of `WINDOW_RADIUS_KM` around
 * stored valley anchors draining `WINDOW_AREA` with a ridge crest above
 * `WINDOW_CREST` within `WINDOW_CREST_KM`, where the skeleton alone shapes
 * the ground. Highest bed first, each `WINDOW_APART_KM` from the ones
 * already taken, up to `MAX_WINDOWS`; ties keep the anchors' order.
 */
export function calibrationWindows(
	valleys: AnchorSet,
	ridges: AnchorSet,
	share: DetailField
): CalibrationWindow[] {
	const high: number[] = [];
	for (let r = 0; r < ridges.count; r++) if (ridges.z[r]! > WINDOW_CREST) high.push(r);
	const candidates: number[] = [];
	for (let a = 0; a < valleys.count; a++) {
		const area = valleys.area![a]!;
		if (area < WINDOW_AREA[0] || area > WINDOW_AREA[1]) continue;
		if (!fullShare(share, valleys.x[a]!, valleys.y[a]!)) continue;
		const x = valleys.x[a]!;
		const y = valleys.y[a]!;
		if (!high.some((r) => distanceKm(x, y, ridges.x[r]!, ridges.y[r]!) <= WINDOW_CREST_KM))
			continue;
		candidates.push(a);
	}
	candidates.sort((a, b) => valleys.z[b]! - valleys.z[a]! || a - b);
	const windows: CalibrationWindow[] = [];
	for (const a of candidates) {
		if (windows.length === MAX_WINDOWS) break;
		const x = valleys.x[a]!;
		const y = valleys.y[a]!;
		if (windows.every((w) => distanceKm(w.x, w.y, x, y) >= WINDOW_APART_KM)) {
			windows.push({
				x,
				y,
				z: valleys.z[a]!,
				area: valleys.area![a]!,
				radiusKm: WINDOW_RADIUS_KM
			});
		}
	}
	return windows;
}

/**
 * Whether the skeleton alone shapes the ground at (x, y): the share is 1 in
 * the stored cell there and in its eight neighbours, so the whole window is
 * the skeleton's whatever way the share is interpolated.
 */
export function fullShare(share: DetailField, x: number, y: number): boolean {
	const { data } = share;
	const { width, height, extent } = rasterSpec(share.grid);
	const col = Math.floor(((x - extent.minX) / (extent.maxX - extent.minX)) * width);
	// Rows count up from the south, as the samplers read them.
	const row = Math.floor(((y - extent.minY) / (extent.maxY - extent.minY)) * height);
	for (let dr = -1; dr <= 1; dr++) {
		for (let dc = -1; dc <= 1; dc++) {
			const r = row + dr;
			const c = (((col + dc) % width) + width) % width;
			if (r < 0 || r >= height) return false;
			if (!(data[r * width + c]! >= 1 - 1e-6)) return false;
		}
	}
	return true;
}

// --- Drainage ----------------------------------------------------------------

/** A power law fitted by least squares on logarithms: y = coefficient * x^exponent. */
export interface PowerFit {
	exponent: number;
	coefficient: number;
	/** Points fitted. */
	count: number;
}

export function fitPowerLaw(xs: ArrayLike<number>, ys: ArrayLike<number>): PowerFit {
	let n = 0;
	let sx = 0;
	let sy = 0;
	let sxx = 0;
	let sxy = 0;
	for (let i = 0; i < xs.length; i++) {
		const x = xs[i]!;
		const y = ys[i]!;
		if (!(x > 0 && y > 0)) continue;
		const lx = Math.log(x);
		const ly = Math.log(y);
		n++;
		sx += lx;
		sy += ly;
		sxx += lx * lx;
		sxy += lx * ly;
	}
	if (n < 2) return { exponent: NaN, coefficient: NaN, count: n };
	const exponent = (n * sxy - sx * sy) / (n * sxx - sx * sx);
	return { exponent, coefficient: Math.exp((sy - exponent * sx) / n), count: n };
}

/** Hack's law is fitted on anchors draining this much, km². */
export const HACK_AREA: readonly [number, number] = [1000, 100_000];
/**
 * ... and at least this many of the smallest areas stored: a basin of a few
 * points has a length that grows with its area almost one for one, whatever
 * the relief, as a DEM's would a few pixels across.
 */
export const HACK_POINTS = 25;

/** The range Hack's law is fitted on for a tree: `HACK_AREA`, from `HACK_POINTS` points up. */
export function hackRange(curves: SkeletonCurves): [number, number] {
	let least = Infinity;
	for (const area of curves.valleys.area) if (area > 0) least = Math.min(least, area);
	return [Math.max(HACK_AREA[0], HACK_POINTS * least), HACK_AREA[1]];
}

/**
 * Hack's law on the stored valley tree: for every anchor draining `range`
 * km², the length of the longest valley path upstream of it, measured along
 * the prepared curves so their bends count, fitted against the area drained.
 *
 * A tributary's first anchor is its parent's anchor at the confluence, at
 * the very same position: that is how the tree is put back together.
 */
export function hackFit(
	curves: SkeletonCurves,
	prepared: PreparedSkeleton,
	range: readonly [number, number] = hackRange(curves)
): PowerFit {
	const v = curves.valleys;
	const curveCount = v.offsets.length - 1;
	const along = anchorAlong(curves, prepared);
	// Which anchor each position is, for curves whose first anchor is not
	// their own: their parent's at the confluence.
	const owner = new Map<string, number>();
	const key = (a: number) => `${v.x[a]},${v.y[a]}`;
	for (let c = 0; c < curveCount; c++) {
		for (let a = v.offsets[c]! + 1; a < v.offsets[c + 1]!; a++) owner.set(key(a), a);
	}
	// The tributaries joining each anchor.
	const joining = new Map<number, number[]>();
	for (let c = 0; c < curveCount; c++) {
		if (v.offsets[c + 1]! - v.offsets[c]! < 2) continue;
		const at = owner.get(key(v.offsets[c]!));
		if (at === undefined) continue;
		let list = joining.get(at);
		if (!list) joining.set(at, (list = []));
		list.push(c);
	}
	const curveOf = new Int32Array(v.x.length);
	for (let c = 0; c < curveCount; c++) {
		for (let a = v.offsets[c]!; a < v.offsets[c + 1]!; a++) curveOf[a] = c;
	}
	// Longest path upstream of each curve's mouth, tributaries before parents.
	const fromMouth = new Float64Array(curveCount).fill(-1);
	const upstreamOfMouth = (c: number): number => {
		const stack: [number, boolean][] = [[c, false]];
		while (stack.length) {
			const [d, ready] = stack.pop()!;
			if (fromMouth[d]! >= 0) continue;
			const first = v.offsets[d]!;
			const last = v.offsets[d + 1]! - 1;
			if (!ready) {
				stack.push([d, true]);
				for (let a = first + 1; a <= last; a++) {
					for (const t of joining.get(a) ?? []) if (fromMouth[t]! < 0) stack.push([t, false]);
				}
				continue;
			}
			let best = last > first ? along[last]! - along[first]! : 0;
			for (let a = first + 1; a <= last; a++) {
				for (const t of joining.get(a) ?? []) {
					best = Math.max(best, along[a]! - along[first]! + fromMouth[t]!);
				}
			}
			fromMouth[d] = best;
		}
		return fromMouth[c]!;
	};
	const areas: number[] = [];
	const lengths: number[] = [];
	for (let c = 0; c < curveCount; c++) {
		const first = v.offsets[c]!;
		const last = v.offsets[c + 1]! - 1;
		if (last <= first) continue;
		upstreamOfMouth(c);
		// Each anchor once: the mouth belongs to the parent, unless the curve has none.
		const start = owner.has(key(first)) ? first + 1 : first;
		for (let a = start; a <= last; a++) {
			const area = v.area[a]!;
			if (area < range[0] || area > range[1]) continue;
			let best = along[last]! - along[a]!;
			for (let b = a + 1; b <= last; b++) {
				for (const t of joining.get(b) ?? []) {
					best = Math.max(best, along[b]! - along[a]! + fromMouth[t]!);
				}
			}
			// Tributaries joining at the anchor itself.
			for (const t of joining.get(a) ?? []) best = Math.max(best, fromMouth[t]!);
			if (curveOf[a] !== c) continue;
			areas.push(area);
			lengths.push(best);
		}
	}
	return fitPowerLaw(areas, lengths);
}

/**
 * The prepared sample at each stored anchor. A curve's bends taper to
 * nothing at its anchors, so each anchor is a sample at its very position
 * (its longitude unwrapped along the curve): they are found in order along it.
 */
export function anchorSamples(curves: SkeletonCurves, prepared: PreparedSkeleton): Int32Array {
	const v = curves.valleys;
	const lines = prepared.valleys;
	const out = new Int32Array(v.x.length).fill(-1);
	for (let c = 0; c + 1 < v.offsets.length; c++) {
		const first = v.offsets[c]!;
		const n = v.offsets[c + 1]! - first;
		if (n < 2) continue;
		let j = lines.curveFirst[c]!;
		const last = lines.curveFirst[c + 1]! - 1;
		for (let i = 0; i < n; i++) {
			const a = first + i;
			const same = (k: number) => {
				const dx = lines.x[k]! - v.x[a]!;
				return (
					Math.abs(dx - 360 * Math.round(dx / 360)) < 1e-9 && Math.abs(lines.y[k]! - v.y[a]!) < 1e-9
				);
			};
			while (j < last && !same(j)) j++;
			out[a] = i === n - 1 ? last : j;
		}
	}
	return out;
}

/** Distance of every stored anchor from its curve's mouth, km, along the prepared curve. */
export function anchorAlong(curves: SkeletonCurves, prepared: PreparedSkeleton): Float64Array {
	const at = anchorSamples(curves, prepared);
	const out = new Float64Array(at.length);
	for (let a = 0; a < at.length; a++) if (at[a]! >= 0) out[a] = prepared.valleys.along[at[a]!]!;
	return out;
}

/**
 * Horton's stream counts by Strahler order from the stored stems' orders.
 * A stem leaves its parent at its own order and runs up through every lower
 * one, following its biggest inflow, so it holds one stream of each order up
 * to its own: there are as many streams of order k as stems of order k or more.
 * Index 0 is order 1.
 */
export function hortonCounts(stemOrders: ArrayLike<number>): number[] {
	let top = 0;
	for (let i = 0; i < stemOrders.length; i++) top = Math.max(top, stemOrders[i]!);
	const counts = new Array<number>(top).fill(0);
	for (let i = 0; i < stemOrders.length; i++) {
		for (let k = 0; k < stemOrders[i]!; k++) counts[k]!++;
	}
	return counts;
}

/**
 * Bifurcation ratios from stream counts by order (index 0 is order 1): the
 * ratio of each order's count to the next, for every pair whose higher order
 * has at least `minHigher` streams.
 */
export function bifurcationRatios(counts: ArrayLike<number>, minHigher = 10): number[] {
	const out: number[] = [];
	for (let k = 0; k + 1 < counts.length; k++) {
		if (counts[k + 1]! >= minHigher) out.push(counts[k]! / counts[k + 1]!);
	}
	return out;
}

export function median(values: ArrayLike<number>): number {
	const sorted = Array.from(values)
		.filter((v) => Number.isFinite(v))
		.sort((a, b) => a - b);
	if (sorted.length === 0) return NaN;
	const m = sorted.length >> 1;
	return sorted.length % 2 ? sorted[m]! : (sorted[m - 1]! + sorted[m]!) / 2;
}

/** Valley anchors with what links them downstream: as the skeleton stage builds them. */
export interface ValleyTree {
	count: number;
	x: ArrayLike<number>;
	y: ArrayLike<number>;
	/** The anchor downstream, -1 at a trunk's end. */
	down: ArrayLike<number>;
}

export interface OutletSpacing {
	/** Mean distance between neighbouring outlets along the front, km. */
	spacingKm: number;
	/** Mean distance from the main divide to the outlets, km: the belt's half-width. */
	halfWidthKm: number;
	/** Half-width over spacing: Hovius's ratio. */
	ratio: number;
	outlets: number;
}

/**
 * Hovius's outlet spacing across a straight east-west belt whose main divide
 * runs along latitude `divideY`: the valleys whose heads lie within a
 * quarter of the half-width of the divide are followed down to where they
 * leave the skeleton, its domain's edge being the mountain front. Outlets
 * within one half-width of the world's east or west edge are left out,
 * where valleys may run off the side instead.
 */
export function outletSpacing(
	tree: ValleyTree,
	divideY: number,
	minX: number,
	maxX: number
): OutletSpacing {
	const n = tree.count;
	const hasUpstream = new Uint8Array(n);
	for (let a = 0; a < n; a++) if (tree.down[a]! >= 0) hasUpstream[tree.down[a]!] = 1;
	const end = (a: number): number => {
		let e = a;
		for (let guard = 0; tree.down[e]! >= 0 && guard < n; guard++) e = tree.down[e]!;
		return e;
	};
	const ends = new Set<number>();
	for (let a = 0; a < n; a++) if (!hasUpstream[a] && tree.down[a]! >= 0) ends.add(end(a));
	const dy = (a: number) => Math.abs(tree.y[a]! - divideY) * KM_PER_DEGREE;
	const halfWidth = median([...ends].map(dy));
	const kept = new Set<number>();
	for (let a = 0; a < n; a++) {
		if (hasUpstream[a] || tree.down[a]! < 0) continue;
		if (dy(a) > halfWidth / 4) continue;
		kept.add(end(a));
	}
	const kx = KM_PER_DEGREE * Math.cos((divideY * Math.PI) / 180);
	const margin = halfWidth / kx;
	let gaps = 0;
	let total = 0;
	let widths = 0;
	let count = 0;
	for (const side of [1, -1]) {
		const xs = [...kept]
			.filter((a) => Math.sign(tree.y[a]! - divideY) === side)
			.filter((a) => tree.x[a]! - minX >= margin && maxX - tree.x[a]! >= margin);
		for (const a of xs) widths += dy(a);
		count += xs.length;
		const sorted = xs.map((a) => tree.x[a]!).sort((a, b) => a - b);
		for (let i = 1; i < sorted.length; i++) {
			total += (sorted[i]! - sorted[i - 1]!) * kx;
			gaps++;
		}
	}
	const spacingKm = gaps ? total / gaps : NaN;
	const halfWidthKm = count ? widths / count : NaN;
	return { spacingKm, halfWidthKm, ratio: halfWidthKm / spacingKm, outlets: count };
}

// --- Relief ------------------------------------------------------------------

/** An elevation function: metres at (x, y). */
export type Elevation = (x: number, y: number) => number;

/** Elevations every `stepKm` inside a circle, on a square lattice. */
export function sampleWindow(
	elevation: Elevation,
	w: CalibrationWindow,
	stepKm: number
): Float64Array {
	const kx = KM_PER_DEGREE * Math.cos((w.y * Math.PI) / 180);
	const n = Math.floor(w.radiusKm / stepKm);
	const out: number[] = [];
	for (let j = -n; j <= n; j++) {
		for (let i = -n; i <= n; i++) {
			if (Math.hypot(i, j) * stepKm > w.radiusKm) continue;
			out.push(elevation(w.x + (i * stepKm) / kx, w.y + (j * stepKm) / KM_PER_DEGREE));
		}
	}
	return Float64Array.from(out);
}

/** Relief of a sample: its highest minus its lowest, m. */
export function windowRelief(sample: ArrayLike<number>): number {
	let lo = Infinity;
	let hi = -Infinity;
	for (let i = 0; i < sample.length; i++) {
		lo = Math.min(lo, sample[i]!);
		hi = Math.max(hi, sample[i]!);
	}
	return hi - lo;
}

/** (mean - lowest) / (highest - lowest): the hypsometric integral, as Pike and Wilson showed. */
export function hypsometry(sample: ArrayLike<number>): number {
	let lo = Infinity;
	let hi = -Infinity;
	let sum = 0;
	for (let i = 0; i < sample.length; i++) {
		lo = Math.min(lo, sample[i]!);
		hi = Math.max(hi, sample[i]!);
		sum += sample[i]!;
	}
	return hi > lo ? (sum / sample.length - lo) / (hi - lo) : NaN;
}

/** A line across a valley: through (x, y), along the unit (dx, dy) in km east and north. */
export interface CrossSection {
	x: number;
	y: number;
	dx: number;
	dy: number;
	/** How far it reaches on each side, km. */
	halfLengthKm: number;
	/** Area the valley drains there, km². */
	area: number;
}

/** Floors are fitted on valleys draining this much, km². */
export const FLOOR_AREA: readonly [number, number] = [10, 10_000];
/** A floor is the ground within this share of the local relief of the bed. */
export const FLOOR_RELIEF_SHARE = 0.05;
/** Samples across a valley this far apart, km. */
export const FLOOR_STEP_KM = 0.02;

/**
 * Lines across the stored valleys draining `range` km², square to the
 * prepared curve at its anchors, each reaching across the floor and walls
 * on both sides. Up to `perBin` anchors per factor-of-two bin of area, taken
 * at even strides through the anchors so the choice does not depend on
 * anything but the skeleton.
 */
export function valleyCrossSections(
	curves: SkeletonCurves,
	prepared: PreparedSkeleton,
	range: readonly [number, number] = FLOOR_AREA,
	perBin = 24
): CrossSection[] {
	const v = curves.valleys;
	const lines = prepared.valleys;
	const samples = anchorSamples(curves, prepared);
	const bins = new Map<number, number[]>();
	const at: { sample: number; area: number }[] = [];
	for (let c = 0; c + 1 < v.offsets.length; c++) {
		const first = v.offsets[c]!;
		const n = v.offsets[c + 1]! - first;
		// Inner anchors only: at a mouth or a head the valley's direction is not its own.
		for (let i = 1; i < n - 1; i++) {
			const area = v.area[first + i]!;
			const sample = samples[first + i]!;
			if (area < range[0] || area > range[1] || sample <= lines.curveFirst[c]!) continue;
			const bin = Math.floor(Math.log2(area));
			let list = bins.get(bin);
			if (!list) bins.set(bin, (list = []));
			list.push(at.length);
			at.push({ sample, area });
		}
	}
	const out: CrossSection[] = [];
	for (const bin of [...bins.keys()].sort((a, b) => a - b)) {
		const list = bins.get(bin)!;
		const stride = Math.max(1, Math.floor(list.length / perBin));
		for (let k = 0; k < list.length; k += stride) {
			const { sample: j, area } = at[list[k]!]!;
			const kx = KM_PER_DEGREE * Math.cos((lines.y[j]! * Math.PI) / 180);
			const tx = (lines.x[j + 1]! - lines.x[j - 1]!) * kx;
			const ty = (lines.y[j + 1]! - lines.y[j - 1]!) * KM_PER_DEGREE;
			const tl = Math.hypot(tx, ty);
			if (!(tl > 0)) continue;
			const { floor, wall } = valleyWidths(area);
			out.push({
				x: lines.x[j]!,
				y: lines.y[j]!,
				dx: -ty / tl,
				dy: tx / tl,
				halfLengthKm: floor + wall,
				area
			});
			if (Math.floor(k / stride) + 1 >= perBin) break;
		}
	}
	return out;
}

/**
 * The floor's width across a valley, km: sampled every `FLOOR_STEP_KM`
 * along the line, the floor is the stretch round the lowest sample near
 * the middle where the ground lies within `FLOOR_RELIEF_SHARE` of the local
 * relief (the highest sample on the line, less the bed) above the bed.
 * NaN where the line finds no valley: its lowest ground at an end.
 */
export function floorWidth(elevation: Elevation, line: CrossSection): number {
	const kx = KM_PER_DEGREE * Math.cos((line.y * Math.PI) / 180);
	const n = Math.max(2, Math.round(line.halfLengthKm / FLOOR_STEP_KM));
	const h = new Float64Array(2 * n + 1);
	for (let k = -n; k <= n; k++) {
		const d = k * FLOOR_STEP_KM;
		h[k + n] = elevation(line.x + (line.dx * d) / kx, line.y + (line.dy * d) / KM_PER_DEGREE);
	}
	// The bed: the lowest sample within the middle half.
	let bedAt = n;
	for (let k = Math.ceil(n / 2); k <= Math.floor((3 * n) / 2); k++)
		if (h[k]! < h[bedAt]!) bedAt = k;
	const bed = h[bedAt]!;
	let top = -Infinity;
	for (let k = 0; k < h.length; k++) top = Math.max(top, h[k]!);
	const limit = bed + FLOOR_RELIEF_SHARE * (top - bed);
	let lo = bedAt;
	let hi = bedAt;
	while (lo > 0 && h[lo - 1]! <= limit) lo--;
	while (hi < h.length - 1 && h[hi + 1]! <= limit) hi++;
	if (lo === 0 || hi === h.length - 1) return NaN;
	return (hi - lo) * FLOOR_STEP_KM;
}

export interface FloorFit extends PowerFit {
	/** Floor width of a valley draining 1,000 km², from the fit, km. */
	at1000: number;
}

/** Floor widths fitted against the area drained. */
export function floorWidths(elevation: Elevation, lines: CrossSection[]): FloorFit {
	const areas: number[] = [];
	const widths: number[] = [];
	for (const line of lines) {
		const w = floorWidth(elevation, line);
		if (!(w > 0)) continue;
		areas.push(line.area);
		widths.push(w);
	}
	const fit = fitPowerLaw(areas, widths);
	return { ...fit, at1000: fit.coefficient * Math.pow(1000, fit.exponent) };
}

// --- Close zoom ----------------------------------------------------------------

/** MapLibre's world is this many pixels across at zoom 0. */
const WORLD_PX = 512;

/** Ground km a screen pixel covers at a zoom and latitude. */
export function pixelKm(zoom: number, latitude: number): number {
	return (360 / (WORLD_PX * 2 ** zoom)) * KM_PER_DEGREE * Math.cos((latitude * Math.PI) / 180);
}

/** Low points along a line at least `depth` m below the ground on both sides before any lower point. */
export function valleysCrossed(line: ArrayLike<number>, depth: number): number {
	let count = 0;
	for (let t = 1; t < line.length - 1; t++) {
		const v = line[t]!;
		if (!(v < line[t - 1]! && v <= line[t + 1]!)) continue;
		const side = (step: number) => {
			let top = v;
			for (let s = t + step; s >= 0 && s < line.length; s += step) {
				if (line[s]! < v) break;
				top = Math.max(top, line[s]!);
			}
			return top - v;
		};
		if (side(-1) >= depth && side(1) >= depth) count++;
	}
	return count;
}

/** A valley is a low point this deep, m. */
export const VALLEY_DEPTH_M = 10;
/** Lines are sampled every this many screen pixels. */
export const VALLEY_STEP_PX = 4;
/** Chords across a window per direction, and the share of its radius they span. */
const CHORDS = 5;
const CHORD_SPREAD = 0.8;

/**
 * Valley density in a window, km per km²: low points at least
 * `VALLEY_DEPTH_M` deep crossed by chords in four directions, sampled every
 * `VALLEY_STEP_PX` screen pixels at `zoom`, times π/2 per km of chord - the
 * line-intercept estimate of a line density.
 */
export function valleyDensity(elevation: Elevation, w: CalibrationWindow, zoom: number): number {
	const kx = KM_PER_DEGREE * Math.cos((w.y * Math.PI) / 180);
	const step = VALLEY_STEP_PX * pixelKm(zoom, w.y);
	let crossings = 0;
	let length = 0;
	for (let d = 0; d < 4; d++) {
		const angle = (d * Math.PI) / 4;
		const ux = Math.cos(angle);
		const uy = Math.sin(angle);
		for (let c = 0; c < CHORDS; c++) {
			const offset = ((c / (CHORDS - 1)) * 2 - 1) * CHORD_SPREAD * w.radiusKm;
			const half = Math.sqrt(w.radiusKm * w.radiusKm - offset * offset);
			const n = Math.max(2, Math.floor((2 * half) / step));
			const line = new Float64Array(n + 1);
			for (let k = 0; k <= n; k++) {
				const along = -half + k * step;
				const ex = offset * -uy + along * ux;
				const ey = offset * ux + along * uy;
				line[k] = elevation(w.x + ex / kx, w.y + ey / KM_PER_DEGREE);
			}
			crossings += valleysCrossed(line, VALLEY_DEPTH_M);
			length += n * step;
		}
	}
	return ((Math.PI / 2) * crossings) / length;
}

export interface SlopeStats {
	/** Mean slope, degrees. */
	mean: number;
	/** Shares of samples steeper than 45° and flatter than 5°. */
	steep: number;
	flat: number;
}

/**
 * Slopes over a square `sizeKm` across centred on (x, y), from elevations
 * every `stepKm`: each inner sample's slope from its four neighbours.
 */
export function slopeStats(
	elevation: Elevation,
	x: number,
	y: number,
	sizeKm: number,
	stepKm: number
): SlopeStats {
	const kx = KM_PER_DEGREE * Math.cos((y * Math.PI) / 180);
	const n = Math.floor(sizeKm / stepKm) + 1;
	const h = new Float64Array(n * n);
	for (let r = 0; r < n; r++) {
		for (let c = 0; c < n; c++) {
			const ex = (c - (n - 1) / 2) * stepKm;
			const ey = ((n - 1) / 2 - r) * stepKm;
			h[r * n + c] = elevation(x + ex / kx, y + ey / KM_PER_DEGREE);
		}
	}
	const metres = stepKm * 1000;
	let sum = 0;
	let steep = 0;
	let flat = 0;
	let count = 0;
	for (let r = 1; r < n - 1; r++) {
		for (let c = 1; c < n - 1; c++) {
			const i = r * n + c;
			const gx = (h[i + 1]! - h[i - 1]!) / (2 * metres);
			const gy = (h[i - n]! - h[i + n]!) / (2 * metres);
			const deg = (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
			sum += deg;
			if (deg > 45) steep++;
			if (deg < 5) flat++;
			count++;
		}
	}
	return { mean: sum / count, steep: steep / count, flat: flat / count };
}

/** The stored skeleton share at (x, y), 0 off its domain. */
export function shareAt(share: DetailField, x: number, y: number): number {
	return sampleBilinear(share, x, y);
}
