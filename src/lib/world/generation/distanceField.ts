/**
 * Chamfer distance transform.
 *
 * Two sequential passes over the grid, which is fast, deterministic and easy to
 * reason about. Exact Euclidean distance would need a more elaborate algorithm;
 * the chamfer approximation is well within what coastline weighting needs.
 */

const INF = 1e20;

export interface DistanceOptions {
	width: number;
	height: number;
	/**
	 * Width of one cell per row, so distances come out in world units.
	 *
	 * Per row rather than a single number because a degree of longitude covers
	 * less ground the further it is from the equator: at 60 degrees a cell is
	 * half as wide as one on the equator. Passing a scalar keeps the old
	 * behaviour for anything that is genuinely a flat grid.
	 */
	cellWidth: number | Float64Array;
	cellHeight: number;
	/** Treat column 0 and the last column as neighbours. */
	wrapX?: boolean;
}

/**
 * Distance from every cell to the nearest seed cell.
 *
 * `isSeed` marks the cells the distance is measured from; seeds get 0.
 */
export function chamferDistance(
	isSeed: (index: number) => boolean,
	options: DistanceOptions
): Float32Array {
	const { width, height, cellHeight, wrapX = false } = options;
	const widthAt = (row: number): number =>
		typeof options.cellWidth === 'number' ? options.cellWidth : options.cellWidth[row]!;
	const dy = cellHeight;
	const dist = new Float32Array(width * height);

	for (let i = 0; i < dist.length; i++) dist[i] = isSeed(i) ? 0 : INF;

	// Column of a horizontal neighbour, or -1 when there is none.
	const shift = (col: number, by: number): number => {
		const next = col + by;
		if (next >= 0 && next < width) return next;
		if (!wrapX) return -1;
		return (next + width) % width;
	};

	const relax = (row: number, col: number, forward: boolean): void => {
		const i = row * width + col;
		let best = dist[i]!;
		if (best === 0) return;
		const dx = widthAt(row);
		const side = forward ? -1 : 1;
		const near = shift(col, side);
		if (near >= 0) best = Math.min(best, dist[row * width + near]! + dx);

		const otherRow = forward ? row - 1 : row + 1;
		if (otherRow >= 0 && otherRow < height) {
			// The diagonal step spans two rows, so it uses the mean of their widths.
			const dxDiag = (dx + widthAt(otherRow)) / 2;
			const dd = Math.hypot(dxDiag, dy);
			const base = otherRow * width;
			best = Math.min(best, dist[base + col]! + dy);
			const left = shift(col, -1);
			const right = shift(col, 1);
			if (left >= 0) best = Math.min(best, dist[base + left]! + dd);
			if (right >= 0) best = Math.min(best, dist[base + right]! + dd);
		}
		dist[i] = best;
	};

	// Two passes are exact on an open grid, where information only ever flows
	// one way. A wrapped grid lets a distance travel round the world, so the
	// pair is repeated to carry values across the seam.
	const rounds = wrapX ? 2 : 1;
	for (let round = 0; round < rounds; round++) {
		// Forward pass: up-left neighbourhood.
		for (let row = 0; row < height; row++) {
			for (let col = 0; col < width; col++) relax(row, col, true);
		}
		// Backward pass: down-right neighbourhood.
		for (let row = height - 1; row >= 0; row--) {
			for (let col = width - 1; col >= 0; col--) relax(row, col, false);
		}
	}

	return dist;
}

/**
 * Signed distance to the coastline, in world units.
 *
 * Positive inland, negative at sea, zero right on the shore. A single array is
 * more convenient downstream than two one-sided distances.
 */
export function signedCoastDistance(
	landMask: Float32Array,
	options: DistanceOptions
): Float32Array {
	const toOcean = chamferDistance((i) => landMask[i]! < 0.5, options);
	const toLand = chamferDistance((i) => landMask[i]! >= 0.5, options);
	const signed = new Float32Array(landMask.length);
	for (let i = 0; i < signed.length; i++) {
		signed[i] = landMask[i]! >= 0.5 ? toOcean[i]! : -toLand[i]!;
	}
	return signed;
}

/**
 * Distance to the nearest seed cell, and which seed that is.
 *
 * The same two-pass chamfer as `chamferDistance`, carrying the index of the
 * seed each distance was measured from. That is what lets something spread
 * outwards from a line keep the properties of the point on the line it came
 * from - a mountain belt knows which boundary it belongs to and how fast that
 * boundary is closing. `source` is -1 where no seed was reachable.
 */
export function chamferNearest(
	isSeed: (index: number) => boolean,
	options: DistanceOptions
): { distance: Float32Array; source: Int32Array } {
	const { width, height, cellHeight, wrapX = false } = options;
	const widthAt = (row: number): number =>
		typeof options.cellWidth === 'number' ? options.cellWidth : options.cellWidth[row]!;
	const dy = cellHeight;
	const dist = new Float32Array(width * height);
	const source = new Int32Array(width * height).fill(-1);
	for (let i = 0; i < dist.length; i++) {
		if (isSeed(i)) {
			dist[i] = 0;
			source[i] = i;
		} else {
			dist[i] = INF;
		}
	}
	const shift = (col: number, by: number): number => {
		const next = col + by;
		if (next >= 0 && next < width) return next;
		if (!wrapX) return -1;
		return (next + width) % width;
	};
	const relax = (row: number, col: number, forward: boolean): void => {
		const i = row * width + col;
		if (dist[i] === 0) return;
		let best = dist[i]!;
		let from = source[i]!;
		const consider = (j: number, step: number): void => {
			const candidate = dist[j]! + step;
			if (candidate < best) {
				best = candidate;
				from = source[j]!;
			}
		};
		const dx = widthAt(row);
		const near = shift(col, forward ? -1 : 1);
		if (near >= 0) consider(row * width + near, dx);
		const otherRow = forward ? row - 1 : row + 1;
		if (otherRow >= 0 && otherRow < height) {
			const dd = Math.hypot((dx + widthAt(otherRow)) / 2, dy);
			const base = otherRow * width;
			consider(base + col, dy);
			const left = shift(col, -1);
			const right = shift(col, 1);
			if (left >= 0) consider(base + left, dd);
			if (right >= 0) consider(base + right, dd);
		}
		dist[i] = best;
		source[i] = from;
	};
	const rounds = wrapX ? 2 : 1;
	for (let round = 0; round < rounds; round++) {
		for (let row = 0; row < height; row++) {
			for (let col = 0; col < width; col++) relax(row, col, true);
		}
		for (let row = height - 1; row >= 0; row--) {
			for (let col = width - 1; col >= 0; col--) relax(row, col, false);
		}
	}
	return { distance: dist, source };
}
