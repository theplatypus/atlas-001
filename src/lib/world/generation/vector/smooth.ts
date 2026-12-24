import type { PanelShape } from '../../fields/grid.js';

/**
 * Separable Gaussian blur of a grid, wrapping east-west on a planet.
 *
 * Kept with the vector kernels because that is what it serves: turning a
 * field of categories into smooth scores that marching squares can trace.
 *
 * Every cell's sum adds its taps in the same order, nearest the start of the
 * row (or the top of the column) first, however the pass is organised, so
 * the result is the same to the last bit whichever way a row is computed.
 *
 * @param sigma standard deviation, in cells; 0 returns a copy
 * @param at when given, only these cells of the result are computed; the
 *   others are left at 0. For callers that read the blur at a few cells.
 */
export function gaussianBlur(
	values: Float32Array,
	panel: PanelShape,
	sigma: number,
	at?: ArrayLike<number>
): Float32Array {
	const { width, height, wrapX = false } = panel;
	if (!(sigma > 0)) return values.slice();
	const radius = Math.max(1, Math.ceil(sigma * 2.5));
	const taps = radius * 2 + 1;
	const kernel = new Float64Array(taps);
	let total = 0;
	for (let k = -radius; k <= radius; k++) {
		kernel[k + radius] = Math.exp(-(k * k) / (2 * sigma * sigma));
		total += kernel[k + radius]!;
	}
	for (let k = 0; k < kernel.length; k++) kernel[k] = kernel[k]! / total;

	const across = new Float32Array(values.length);
	// Only the columns within reach of an edge need wrapping or clamping; the
	// rest read straight across, which is most of the grid and most of the time.
	const edge = (col: number): number =>
		wrapX ? ((col % width) + width) % width : Math.min(Math.max(col, 0), width - 1);
	const gather = (base: number, col: number): number => {
		let sum = 0;
		for (let k = -radius; k <= radius; k++)
			sum += values[base + edge(col + k)]! * kernel[k + radius]!;
		return sum;
	};
	// The interior columns, which read no edge.
	const first = radius;
	const last = width - radius; // exclusive
	const row64 = new Float64Array(width);
	for (let row = 0; row < height; row++) {
		const base = row * width;
		let nonZero = 0;
		for (let col = 0; col < width; col++) if (values[base + col] !== 0) nonZero++;
		if (nonZero === 0) continue;
		if (last > first && nonZero * 4 < width) {
			// A sparse row - a boundary or a coast crossing it - is spread
			// from its few non-zero cells. Each interior cell still receives
			// its taps left to right, and a zero tap adds nothing to a sum.
			row64.fill(0);
			for (let src = 0; src < width; src++) {
				const v = values[base + src]!;
				if (v === 0) continue;
				const from = Math.max(src - radius, first);
				const to = Math.min(src + radius, last - 1);
				for (let col = from; col <= to; col++)
					row64[col] = row64[col]! + v * kernel[src - col + radius]!;
			}
			for (let col = first; col < last; col++) across[base + col] = row64[col]!;
		} else {
			for (let col = first; col < last; col++) {
				let sum = 0;
				for (let k = -radius; k <= radius; k++)
					sum += values[base + col + k]! * kernel[k + radius]!;
				across[base + col] = sum;
			}
		}
		for (let col = 0; col < Math.min(first, width); col++) across[base + col] = gather(base, col);
		for (let col = Math.max(last, first); col < width; col++)
			across[base + col] = gather(base, col);
	}

	const out = new Float32Array(values.length);
	if (at) {
		for (let n = 0; n < at.length; n++) {
			const i = at[n]!;
			const row = Math.floor(i / width);
			const col = i - row * width;
			let sum = 0;
			for (let k = -radius; k <= radius; k++) {
				const r = Math.min(Math.max(row + k, 0), height - 1);
				sum += across[r * width + col]! * kernel[k + radius]!;
			}
			out[i] = sum;
		}
		return out;
	}
	// Down the columns a row at a time, so every tap reads a whole row in
	// order instead of striding down the grid.
	for (let row = 0; row < height; row++) {
		row64.fill(0);
		for (let k = -radius; k <= radius; k++) {
			const from = Math.min(Math.max(row + k, 0), height - 1) * width;
			const weight = kernel[k + radius]!;
			for (let col = 0; col < width; col++) row64[col] = row64[col]! + across[from + col]! * weight;
		}
		out.set(row64, row * width);
	}
	return out;
}
