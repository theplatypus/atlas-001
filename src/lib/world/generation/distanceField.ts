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
	/** World size of one cell, so distances come out in world units. */
	cellWidth: number;
	cellHeight: number;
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
	const { width, height, cellWidth, cellHeight } = options;
	const dx = cellWidth;
	const dy = cellHeight;
	const dd = Math.hypot(cellWidth, cellHeight);
	const dist = new Float32Array(width * height);

	for (let i = 0; i < dist.length; i++) dist[i] = isSeed(i) ? 0 : INF;

	// Forward pass: up-left neighbourhood.
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			let best = dist[i]!;
			if (best === 0) continue;
			if (col > 0) best = Math.min(best, dist[i - 1]! + dx);
			if (row > 0) {
				best = Math.min(best, dist[i - width]! + dy);
				if (col > 0) best = Math.min(best, dist[i - width - 1]! + dd);
				if (col < width - 1) best = Math.min(best, dist[i - width + 1]! + dd);
			}
			dist[i] = best;
		}
	}

	// Backward pass: down-right neighbourhood.
	for (let row = height - 1; row >= 0; row--) {
		for (let col = width - 1; col >= 0; col--) {
			const i = row * width + col;
			let best = dist[i]!;
			if (best === 0) continue;
			if (col < width - 1) best = Math.min(best, dist[i + 1]! + dx);
			if (row < height - 1) {
				best = Math.min(best, dist[i + width]! + dy);
				if (col > 0) best = Math.min(best, dist[i + width - 1]! + dd);
				if (col < width - 1) best = Math.min(best, dist[i + width + 1]! + dd);
			}
			dist[i] = best;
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
