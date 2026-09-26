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
