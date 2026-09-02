import type { WorldExtent } from '../model/types.js';
import { extentArea, extentHeight, extentWidth } from '../model/types.js';
import type { Rng } from './rng.js';

export interface SampleOptions {
	extent: WorldExtent;
	/** Target number of points. Fewer may be returned when spacing is tight. */
	count: number;
	/** Minimum distance between two points, in world units. 0 = derive it. */
	minSpacing: number;
	/** Rejection attempts per point before giving up on it. */
	attemptsPerPoint: number;
	/** Keep points away from the world border by this margin. */
	margin: number;
}

/**
 * Dart-throwing sampling with a minimum-distance rejection test.
 *
 * This is deliberately the simple option: it is deterministic, easy to reason
 * about and produces a well-spread point set. A proper Poisson-disc (Bridson)
 * sampler can replace it behind the same signature later.
 */
export function sampleSpacedPoints(rng: Rng, options: SampleOptions): [number, number][] {
	const { extent, count, attemptsPerPoint, margin } = options;
	const minX = extent.minX + margin;
	const minY = extent.minY + margin;
	const maxX = extent.maxX - margin;
	const maxY = extent.maxY - margin;
	if (count <= 0 || maxX <= minX || maxY <= minY) return [];

	const spacing = options.minSpacing > 0 ? options.minSpacing : defaultSpacing(extent, count);
	const spacingSq = spacing * spacing;

	// Uniform grid accelerator: one cell is at least `spacing` wide, so only the
	// 3x3 neighbourhood of a candidate can hold a conflicting point.
	const cols = Math.max(1, Math.floor((maxX - minX) / spacing));
	const rows = Math.max(1, Math.floor((maxY - minY) / spacing));
	const cellW = (maxX - minX) / cols;
	const cellH = (maxY - minY) / rows;
	const grid = new Map<number, [number, number][]>();
	const cellKey = (cx: number, cy: number): number => cy * cols + cx;

	const points: [number, number][] = [];
	for (let i = 0; i < count; i++) {
		for (let attempt = 0; attempt < attemptsPerPoint; attempt++) {
			const x = rng.range(minX, maxX);
			const y = rng.range(minY, maxY);
			const cx = Math.min(cols - 1, Math.floor((x - minX) / cellW));
			const cy = Math.min(rows - 1, Math.floor((y - minY) / cellH));
			let ok = true;
			for (let dy = -1; dy <= 1 && ok; dy++) {
				for (let dx = -1; dx <= 1 && ok; dx++) {
					const nx = cx + dx;
					const ny = cy + dy;
					if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
					for (const p of grid.get(cellKey(nx, ny)) ?? []) {
						const ddx = p[0] - x;
						const ddy = p[1] - y;
						if (ddx * ddx + ddy * ddy < spacingSq) {
							ok = false;
							break;
						}
					}
				}
			}
			if (!ok) continue;
			const point: [number, number] = [x, y];
			points.push(point);
			const key = cellKey(cx, cy);
			const bucket = grid.get(key);
			if (bucket) bucket.push(point);
			else grid.set(key, [point]);
			break;
		}
	}
	return points;
}

/**
 * Spacing that a well-spread set of `count` points would naturally have,
 * scaled down so dart throwing can actually place them all.
 */
export function defaultSpacing(extent: WorldExtent, count: number): number {
	if (count <= 0) return 0;
	return 0.65 * Math.sqrt(extentArea(extent) / count);
}

export function extentDiagonal(extent: WorldExtent): number {
	const w = extentWidth(extent);
	const h = extentHeight(extent);
	return Math.sqrt(w * w + h * h);
}
