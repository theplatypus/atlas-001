import type { WorldDetail } from '$world/detail/index.js';
import { spansGlobe } from '$world/model/types.js';
import { ELEVATION_RAMP, METRES_PER_DEGREE, sampleRamp, shadeRelief } from '../fieldImage.js';
import { latticeLat, latticeLon } from './tileGrid.js';
import type { TileLattice } from './tileGrid.js';

/** Pixels across a relief tile. */
export const RELIEF_TILE_SIZE = 256;

/**
 * Pixels of the relief map at a zoom, as RGBA rows, starting at global pixel
 * (`left`, `top`) of the zoom level's lattice of 256-pixel tiles.
 *
 * Elevation is sampled at pixel centres with a one-pixel margin, and each
 * pixel's shade is taken from its neighbours across that margin, so a pixel
 * comes out the same whichever tile it is drawn in: tiles meet without a seam.
 * The map shows these tiles one zoom step finer than 512-pixel vector tiles,
 * so the level of detail is taken one zoom lower and both show the same
 * detail. Outside a bounded world pixels are transparent.
 */
export function renderRelief(
	detail: WorldDetail,
	z: number,
	left: number,
	top: number,
	width: number,
	height: number,
	shade: boolean
): Uint8ClampedArray {
	const lattice: TileLattice = { z, x: 0, y: 0, size: RELIEF_TILE_SIZE };
	const level = detail.levelForZoom(Math.max(0, z - 1));
	const world = detail.extent;
	const planet = spansGlobe(world);
	const w = width + 2;
	const h = height + 2;
	const lons = new Float64Array(w);
	const lats = new Float64Array(h);
	for (let i = 0; i < w; i++) lons[i] = latticeLon(lattice, left + i - 0.5);
	for (let j = 0; j < h; j++) lats[j] = latticeLat(lattice, top + j - 0.5);
	// The rivers that can reach this area are gathered once for all its samples.
	const area = detail.within({
		minX: lons[0]!,
		maxX: lons[w - 1]!,
		minY: lats[h - 1]!,
		maxY: lats[0]!
	});
	const elevation = new Float32Array(w * h);
	for (let j = 0; j < h; j++) {
		for (let i = 0; i < w; i++) elevation[j * w + i] = area.elevation(lons[i]!, lats[j]!, level);
	}
	const pixels = new Uint8ClampedArray(width * height * 4);
	for (let j = 1; j <= height; j++) {
		const lat = lats[j]!;
		for (let i = 1; i <= width; i++) {
			const lon = lons[i]!;
			const k = ((j - 1) * width + (i - 1)) * 4;
			if (
				!planet &&
				(lon < world.minX || lon > world.maxX || lat < world.minY || lat > world.maxY)
			) {
				continue;
			}
			const e = elevation[j * w + i]!;
			let [r, g, b] = sampleRamp(ELEVATION_RAMP, e);
			if (shade && e > 0) {
				// Slope in metres per metre: a degree of longitude shrinks with latitude.
				const east =
					(lons[i + 1]! - lons[i - 1]!) * METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
				const north = (lats[j - 1]! - lats[j + 1]!) * METRES_PER_DEGREE;
				const dzdx = (elevation[j * w + i + 1]! - elevation[j * w + i - 1]!) / east;
				const dzdy = (elevation[(j - 1) * w + i]! - elevation[(j + 1) * w + i]!) / north;
				const s = shadeRelief(dzdx, dzdy, z);
				r *= s;
				g *= s;
				b *= s;
			}
			pixels[k] = r;
			pixels[k + 1] = g;
			pixels[k + 2] = b;
			pixels[k + 3] = 255;
		}
	}
	return pixels;
}

/** One relief tile's pixels. */
export function buildReliefPixels(
	detail: WorldDetail,
	z: number,
	x: number,
	y: number,
	shade: boolean
): Uint8ClampedArray {
	const size = RELIEF_TILE_SIZE;
	return renderRelief(detail, z, x * size, y * size, size, size, shade);
}
