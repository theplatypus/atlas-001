import type { WorldExtent } from '../model/types.js';
import { arcDistance, extentArea, extentHeight, extentWidth, spansGlobe } from '../model/types.js';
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
	const wraps = spansGlobe(extent);
	// A planet has no left or right edge to keep away from.
	const marginX = wraps ? 0 : margin;
	const minX = extent.minX + marginX;
	const minY = extent.minY + margin;
	const maxX = extent.maxX - marginX;
	const maxY = extent.maxY - margin;
	if (count <= 0 || maxX <= minX || maxY <= minY) return [];

	const spacing = options.minSpacing > 0 ? options.minSpacing : defaultSpacing(extent, count);
	const spacingSq = spacing * spacing;

	/**
	 * Latitude drawn so points are spread evenly over the surface.
	 *
	 * Sampling latitude uniformly puts as many points in the narrow band near a
	 * pole as in the wide one at the equator, so a planet ends up with its
	 * generators bunched at the top and bottom. Drawing the sine of the latitude
	 * uniformly instead gives an equal-area spread.
	 */
	const toRad = Math.PI / 180;
	const sinLow = Math.sin(minY * toRad);
	const sinHigh = Math.sin(maxY * toRad);
	const drawLatitude = (): number =>
		wraps ? Math.asin(rng.range(sinLow, sinHigh)) / toRad : rng.range(minY, maxY);

	// On a sphere, separation is measured along the surface, and two points
	// either side of the antimeridian are neighbours.
	const tooClose = (ax: number, ay: number, bx: number, by: number): boolean =>
		wraps
			? arcDistance(ax, ay, bx, by) < spacing
			: (bx - ax) * (bx - ax) + (by - ay) * (by - ay) < spacingSq;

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
			const y = drawLatitude();
			const cx = Math.min(cols - 1, Math.floor((x - minX) / cellW));
			const cy = Math.min(rows - 1, Math.floor((y - minY) / cellH));
			let ok = true;
			// Near the poles a cell is far narrower than `spacing` in longitude,
			// so the 3x3 neighbourhood is widened to cover the same ground.
			const reach = wraps
				? Math.min(cols, Math.ceil(1 / Math.max(Math.cos((y * Math.PI) / 180), 1e-3)))
				: 1;
			for (let dy = -1; dy <= 1 && ok; dy++) {
				for (let dx = -reach; dx <= reach && ok; dx++) {
					const ny = cy + dy;
					if (ny < 0 || ny >= rows) continue;
					let nx = cx + dx;
					if (nx < 0 || nx >= cols) {
						if (!wraps) continue;
						nx = ((nx % cols) + cols) % cols;
					}
					for (const p of grid.get(cellKey(nx, ny)) ?? []) {
						if (tooClose(p[0], p[1], x, y)) {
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
