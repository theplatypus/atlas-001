import type { DetailField } from './snapshot.js';
import { newLocated, readBetween } from '../fields/grid.js';
import { locateHeld, newStencil, stencilAt } from '../fields/lonLatGrid.js';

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
	return readBetween(field.data, locateHeld(field.grid, x, y, at));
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
	const { columns, rows, tx, ty } = stencilAt(fields[0]!.grid, x, y, around);
	bSpline(tx, wx);
	bSpline(ty, wy);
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
const around = newStencil();
const at = newLocated();

/** A weighted 4x4 neighbourhood of cell-centre samples; columns wrap on a planet. */
function sample4x4(field: DetailField, x: number, y: number, weights: Weights): number {
	const { data } = field;
	const { columns, rows, tx, ty } = stencilAt(field.grid, x, y, around);
	weights(tx, wx);
	weights(ty, wy);
	let sum = 0;
	for (let b = 0; b < 4; b++) {
		const r = rows[b]!;
		let line = 0;
		for (let a = 0; a < 4; a++) line += wx[a]! * data[r + columns[a]!]!;
		sum += wy[b]! * line;
	}
	return sum;
}
