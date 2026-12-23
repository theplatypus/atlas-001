import type { WorldDetail } from '$world/detail/index.js';
import { spansGlobe } from '$world/model/types.js';
import type { ElevationGrid } from './reliefTile.js';

/** Terrarium encoding's offset: the height that encodes as zero. */
const TERRARIUM_OFFSET = 32768;

/**
 * A 3D relief (DEM) tile's pixels from the elevation grid a relief tile at
 * the same position is coloured from, as terrarium-encoded RGBA rows:
 * height + 32768 = R·256 + G + B/256.
 *
 * Water lies flat: the sea at sea level, each lake at its water level.
 * Outside a bounded world, the ground is at sea level too. Only the grid's
 * pixels are encoded, not its margin: the map fills a DEM tile's border from
 * its neighbours itself.
 */
export function buildDemPixels(detail: WorldDetail, grid: ElevationGrid): Uint8ClampedArray {
	const { width, height, lons, lats, elevation, lake } = grid;
	const world = detail.extent;
	const planet = spansGlobe(world);
	const w = width + 2;
	const pixels = new Uint8ClampedArray(width * height * 4);
	for (let j = 1; j <= height; j++) {
		const lat = lats[j]!;
		for (let i = 1; i <= width; i++) {
			const lon = lons[i]!;
			const outside =
				!planet && (lon < world.minX || lon > world.maxX || lat < world.minY || lat > world.maxY);
			const k = j * w + i;
			const water = lake ? lake[k]! : NaN;
			const height = Number.isNaN(water) ? Math.max(0, elevation[k]!) : water;
			encodeTerrarium(outside ? 0 : height, pixels, ((j - 1) * width + (i - 1)) * 4);
		}
	}
	return pixels;
}

/** Writes a height in metres as a terrarium pixel. */
export function encodeTerrarium(metres: number, out: Uint8ClampedArray, at: number): void {
	const v = Math.min(65535.99, Math.max(0, metres + TERRARIUM_OFFSET));
	const whole = Math.floor(v);
	out[at] = whole >> 8;
	out[at + 1] = whole & 255;
	out[at + 2] = Math.floor((v - whole) * 256);
	out[at + 3] = 255;
}

/** Reads a height in metres back from a terrarium pixel. */
export function decodeTerrarium(pixels: ArrayLike<number>, at: number): number {
	return pixels[at]! * 256 + pixels[at + 1]! + pixels[at + 2]! / 256 - TERRARIUM_OFFSET;
}
