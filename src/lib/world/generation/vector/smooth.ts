/**
 * Separable Gaussian blur of a grid, wrapping east-west on a planet.
 *
 * Kept with the vector kernels because that is what it serves: turning a
 * field of categories into smooth scores that marching squares can trace.
 *
 * @param sigma standard deviation, in cells; 0 returns a copy
 */
export function gaussianBlur(
	values: Float32Array,
	width: number,
	height: number,
	sigma: number,
	wrapX: boolean
): Float32Array {
	if (!(sigma > 0)) return values.slice();
	const radius = Math.max(1, Math.ceil(sigma * 2.5));
	const kernel = new Float64Array(radius * 2 + 1);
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
	for (let row = 0; row < height; row++) {
		const base = row * width;
		for (let col = 0; col < width; col++) {
			let sum = 0;
			if (col >= radius && col < width - radius) {
				for (let k = -radius; k <= radius; k++)
					sum += values[base + col + k]! * kernel[k + radius]!;
			} else {
				for (let k = -radius; k <= radius; k++)
					sum += values[base + edge(col + k)]! * kernel[k + radius]!;
			}
			across[base + col] = sum;
		}
	}
	const out = new Float32Array(values.length);
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			let sum = 0;
			for (let k = -radius; k <= radius; k++) {
				const r = Math.min(Math.max(row + k, 0), height - 1);
				sum += across[r * width + col]! * kernel[k + radius]!;
			}
			out[row * width + col] = sum;
		}
	}
	return out;
}
