import type { PanelShape } from '../fields/grid.js';

/** A separable box blur of the given radius in cells, wrapping columns on a planet. */
export function boxBlur(data: Float32Array, panel: PanelShape, radius: number): Float32Array {
	const { width, height, wrapX = false } = panel;
	const across = new Float32Array(data.length);
	const r = Math.min(radius, wrapX ? Math.floor((width - 1) / 2) : width - 1);
	for (let row = 0; row < height; row++) {
		const offset = row * width;
		let sum = 0;
		let count = 0;
		// The window for column 0, then slid along the row.
		for (let d = -r; d <= r; d++) {
			let c = d;
			if (c < 0 || c >= width) {
				if (!wrapX) continue;
				c = (c + width) % width;
			}
			sum += data[offset + c]!;
			count++;
		}
		for (let col = 0; col < width; col++) {
			across[offset + col] = sum / count;
			let leaving = col - r;
			let entering = col + r + 1;
			if (wrapX) {
				leaving = (leaving + width) % width;
				entering = entering % width;
				sum += data[offset + entering]! - data[offset + leaving]!;
			} else {
				if (leaving >= 0) {
					sum -= data[offset + leaving]!;
					count--;
				}
				if (entering < width) {
					sum += data[offset + entering]!;
					count++;
				}
			}
		}
	}
	const out = new Float32Array(data.length);
	const rr = Math.min(radius, height - 1);
	const sums = new Float64Array(width);
	let count = 0;
	for (let d = 0; d <= rr; d++) {
		for (let col = 0; col < width; col++) sums[col] = sums[col]! + across[d * width + col]!;
		count++;
	}
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) out[row * width + col] = sums[col]! / count;
		const leaving = row - rr;
		const entering = row + rr + 1;
		if (leaving >= 0) {
			for (let col = 0; col < width; col++) sums[col] = sums[col]! - across[leaving * width + col]!;
			count--;
		}
		if (entering < height) {
			for (let col = 0; col < width; col++)
				sums[col] = sums[col]! + across[entering * width + col]!;
			count++;
		}
	}
	return out;
}
