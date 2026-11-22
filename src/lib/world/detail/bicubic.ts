import type { DetailField } from './snapshot.js';
import { spansGlobe } from '../model/types.js';

/**
 * Catmull-Rom bicubic sampling of a cell-centre field.
 *
 * Passes exactly through every sample, so at a cell centre it returns the
 * stored value, and is continuous with a continuous slope in between - what
 * lets close-zoom detail start from the stored world without a visible step.
 * Columns wrap on a planet; elsewhere edges are clamped.
 */
export function sampleBicubic(field: DetailField, x: number, y: number): number {
	return sample4x4(field, x, y, catmullRom);
}

/** Bilinear sampling of a cell-centre field, for slowly varying helper fields. */
export function sampleBilinear(field: DetailField, x: number, y: number): number {
	const { width, height, extent, data } = field;
	const u = ((x - extent.minX) / (extent.maxX - extent.minX)) * width - 0.5;
	const v = ((y - extent.minY) / (extent.maxY - extent.minY)) * height - 0.5;
	const i0 = Math.floor(u);
	const j0 = Math.floor(v);
	const tx = u - i0;
	const ty = v - j0;
	const wrap = spansGlobe(extent);
	const col = (i: number) =>
		wrap ? ((i % width) + width) % width : Math.min(width - 1, Math.max(0, i));
	const row = (j: number) => Math.min(height - 1, Math.max(0, j));
	const a = data[row(j0) * width + col(i0)]!;
	const b = data[row(j0) * width + col(i0 + 1)]!;
	const c = data[row(j0 + 1) * width + col(i0)]!;
	const d = data[row(j0 + 1) * width + col(i0 + 1)]!;
	return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/**
 * Uniform cubic B-spline sampling of a cell-centre field, for helper fields
 * whose creases would show: smooth to the second derivative everywhere, and a
 * convex combination of the samples, so never outside their range - but it
 * does not pass through them.
 */
export function sampleBSpline(field: DetailField, x: number, y: number): number {
	return sample4x4(field, x, y, bSpline);
}

/**
 * `sampleBSpline` of several fields on the same grid at once, into `out`:
 * the weights and cells are found once. Each value is exactly what
 * `sampleBSpline` gives for its field.
 */
export function sampleBSplines(
	fields: readonly DetailField[],
	x: number,
	y: number,
	out: Float64Array
): void {
	const { width, height, extent } = fields[0]!;
	const u = ((x - extent.minX) / (extent.maxX - extent.minX)) * width - 0.5;
	const v = ((y - extent.minY) / (extent.maxY - extent.minY)) * height - 0.5;
	const i0 = Math.floor(u);
	const j0 = Math.floor(v);
	bSpline(u - i0, wx);
	bSpline(v - j0, wy);
	const wrap = spansGlobe(extent);
	for (let a = 0; a < 4; a++) {
		const i = i0 - 1 + a;
		columns[a] = wrap ? ((i % width) + width) % width : Math.min(width - 1, Math.max(0, i));
		rows[a] = Math.min(height - 1, Math.max(0, j0 - 1 + a)) * width;
	}
	for (let f = 0; f < fields.length; f++) {
		const data = fields[f]!.data;
		let sum = 0;
		for (let b = 0; b < 4; b++) {
			const r = rows[b]!;
			let line = 0;
			for (let a = 0; a < 4; a++) line += wx[a]! * data[r + columns[a]!]!;
			sum += wy[b]! * line;
		}
		out[f] = sum;
	}
}

/** Writes the weights of the four samples around a point a fraction t past the second. */
type Weights = (t: number, out: Float64Array) => void;

/** Catmull-Rom: passes through the samples. */
const catmullRom: Weights = (t, out) => {
	const t2 = t * t;
	const t3 = t2 * t;
	out[0] = 0.5 * (-t3 + 2 * t2 - t);
	out[1] = 0.5 * (3 * t3 - 5 * t2 + 2);
	out[2] = 0.5 * (-3 * t3 + 4 * t2 + t);
	out[3] = 0.5 * (t3 - t2);
};

/** Uniform cubic B-spline: smooth to the second derivative, within the samples' range. */
const bSpline: Weights = (t, out) => {
	const t2 = t * t;
	const t3 = t2 * t;
	const s = 1 - t;
	out[0] = (s * s * s) / 6;
	out[1] = (3 * t3 - 6 * t2 + 4) / 6;
	out[2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6;
	out[3] = t3 / 6;
};

// Reused across calls: sampling runs for every pixel of a tile, so nothing is allocated.
const wx = new Float64Array(4);
const wy = new Float64Array(4);
const columns = new Int32Array(4);
const rows = new Int32Array(4);

/** A weighted 4x4 neighbourhood of cell-centre samples; columns wrap on a planet. */
function sample4x4(field: DetailField, x: number, y: number, weights: Weights): number {
	const { width, height, extent, data } = field;
	const u = ((x - extent.minX) / (extent.maxX - extent.minX)) * width - 0.5;
	const v = ((y - extent.minY) / (extent.maxY - extent.minY)) * height - 0.5;
	const i0 = Math.floor(u);
	const j0 = Math.floor(v);
	weights(u - i0, wx);
	weights(v - j0, wy);
	const wrap = spansGlobe(extent);
	for (let a = 0; a < 4; a++) {
		const i = i0 - 1 + a;
		columns[a] = wrap ? ((i % width) + width) % width : Math.min(width - 1, Math.max(0, i));
		rows[a] = Math.min(height - 1, Math.max(0, j0 - 1 + a)) * width;
	}
	let sum = 0;
	for (let b = 0; b < 4; b++) {
		const r = rows[b]!;
		let line = 0;
		for (let a = 0; a < 4; a++) line += wx[a]! * data[r + columns[a]!]!;
		sum += wy[b]! * line;
	}
	return sum;
}
