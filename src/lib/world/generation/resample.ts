/** Nearest-neighbour resample of a field onto another grid over the same extent. */
export function resampleNearest(
	data: Float32Array,
	fromWidth: number,
	fromHeight: number,
	toWidth: number,
	toHeight: number
): Float32Array {
	if (fromWidth === toWidth && fromHeight === toHeight) return data;
	const out = new Float32Array(toWidth * toHeight);
	for (let row = 0; row < toHeight; row++) {
		const sourceRow = Math.min(fromHeight - 1, Math.floor(((row + 0.5) / toHeight) * fromHeight));
		for (let col = 0; col < toWidth; col++) {
			const sourceCol = Math.min(fromWidth - 1, Math.floor(((col + 0.5) / toWidth) * fromWidth));
			out[row * toWidth + col] = data[sourceRow * fromWidth + sourceCol]!;
		}
	}
	return out;
}

/**
 * Bilinear resample onto another grid over the same extent: for smooth fields,
 * where nearest-neighbour would put steps into whatever is built from them.
 */
export function resampleBilinear(
	data: Float32Array,
	fromWidth: number,
	fromHeight: number,
	toWidth: number,
	toHeight: number
): Float32Array {
	if (fromWidth === toWidth && fromHeight === toHeight) return data;
	const out = new Float32Array(toWidth * toHeight);
	for (let row = 0; row < toHeight; row++) {
		const fy = Math.min(Math.max(((row + 0.5) / toHeight) * fromHeight - 0.5, 0), fromHeight - 1);
		const r0 = Math.floor(fy);
		const r1 = Math.min(r0 + 1, fromHeight - 1);
		const ty = fy - r0;
		for (let col = 0; col < toWidth; col++) {
			const fx = Math.min(Math.max(((col + 0.5) / toWidth) * fromWidth - 0.5, 0), fromWidth - 1);
			const c0 = Math.floor(fx);
			const c1 = Math.min(c0 + 1, fromWidth - 1);
			const tx = fx - c0;
			const top = data[r0 * fromWidth + c0]! * (1 - tx) + data[r0 * fromWidth + c1]! * tx;
			const bottom = data[r1 * fromWidth + c0]! * (1 - tx) + data[r1 * fromWidth + c1]! * tx;
			out[row * toWidth + col] = top * (1 - ty) + bottom * ty;
		}
	}
	return out;
}
