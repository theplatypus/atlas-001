import type { WorldDetail } from '$world/detail/index.js';
import type { WorldExtent } from '$world/model/types.js';

/** A heightmap's pixels: the world's extent edge to edge, north up. */
export interface HeightmapGrid {
	width: number;
	height: number;
}

/** Some rows of a heightmap, from `top` down. */
export interface HeightBandRequest extends HeightmapGrid {
	top: number;
	rows: number;
}

export interface HeightBand {
	/** Metres at the pixels' centres, row by row. */
	metres: Float32Array;
	min: number;
	max: number;
}

/**
 * Pixels sampled together: what can reach them, such as the valleys, is
 * gathered once for each block, and a block as wide as the world gathers most
 * of it.
 */
const BLOCK = 128;

/** The pixels of a heightmap with `longer` of them along the longer side: square, to the nearest whole one. */
export function heightmapGrid(extent: WorldExtent, longer: number): HeightmapGrid {
	const across = extent.maxX - extent.minX;
	const up = extent.maxY - extent.minY;
	const degrees = Math.max(across, up) / longer;
	return {
		width: Math.max(1, Math.round(across / degrees)),
		height: Math.max(1, Math.round(up / degrees))
	};
}

/**
 * The level of detail whose cells match a heightmap's pixels: the one the map
 * draws its relief at when a pixel of the screen covers as much.
 */
export function heightmapLevel(detail: WorldDetail, { width }: HeightmapGrid): number {
	const { minX, maxX } = detail.extent;
	// MapLibre draws the globe 512 pixels round at zoom 0, and takes the
	// relief tiles of the nearest whole zoom.
	const zoom = Math.log2((360 * width) / ((maxX - minX) * 512));
	return detail.levelForZoom(Math.max(0, Math.round(zoom)));
}

/** The elevation the map draws at some rows of a heightmap, each lake level at its water. */
export function sampleHeightBand(
	detail: WorldDetail,
	{ width, height, top, rows }: HeightBandRequest
): HeightBand {
	const { minX, maxX, minY, maxY } = detail.extent;
	const level = heightmapLevel(detail, { width, height });
	const lonAt = (x: number) => minX + ((x + 0.5) / width) * (maxX - minX);
	const latAt = (y: number) => maxY - ((y + 0.5) / height) * (maxY - minY);
	const metres = new Float32Array(width * rows);
	let min = Infinity;
	let max = -Infinity;
	for (let left = 0; left < width; left += BLOCK) {
		const right = Math.min(width, left + BLOCK);
		const area = detail.within({
			minX: lonAt(left),
			maxX: lonAt(right - 1),
			minY: latAt(top + rows - 1),
			maxY: latAt(top)
		});
		for (let r = 0; r < rows; r++) {
			const lat = latAt(top + r);
			for (let x = left; x < right; x++) {
				const lon = lonAt(x);
				const lake = detail.nearLake(lon, lat) ? detail.lakeAt(lon, lat, level) : undefined;
				const e = lake ? lake.level : area.elevation(lon, lat, level);
				metres[r * width + x] = e;
				if (e < min) min = e;
				if (e > max) max = e;
			}
		}
	}
	return { metres, min, max };
}
