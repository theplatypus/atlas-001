import type { DetailLake, WorldDetail } from '$world/detail/index.js';
import { spansGlobe } from '$world/model/types.js';
import type { ElevationGrid } from './reliefTile.js';

/** Terrarium encoding's offset: the height that encodes as zero. */
const TERRARIUM_OFFSET = 32768;

/**
 * A 3D relief (DEM) tile's pixels from the elevation grid a relief tile at
 * the same position is coloured from, as terrarium-encoded RGBA rows:
 * height + 32768 = R·256 + G + B/256.
 *
 * Water lies flat: the sea at sea level, each lake at its water level inside
 * its outline (even-odd over all its rings, so its islands stay ground).
 * Outside a bounded world, the ground is at sea level too. Only the grid's
 * pixels are encoded, not its margin: the map fills a DEM tile's border from
 * its neighbours itself.
 */
export function buildDemPixels(
	detail: WorldDetail,
	grid: ElevationGrid,
	lakes: readonly DetailLake[]
): Uint8ClampedArray {
	const { width, height, lons, lats, elevation } = grid;
	const world = detail.extent;
	const planet = spansGlobe(world);
	const turn = world.maxX - world.minX;
	const w = width + 2;
	const heights = new Float32Array(width * height);
	for (let j = 1; j <= height; j++) {
		const lat = lats[j]!;
		for (let i = 1; i <= width; i++) {
			const lon = lons[i]!;
			const outside =
				!planet && (lon < world.minX || lon > world.maxX || lat < world.minY || lat > world.maxY);
			heights[(j - 1) * width + (i - 1)] = outside ? 0 : Math.max(0, elevation[j * w + i]!);
		}
	}
	flattenLakes(heights, grid, lakes, planet ? turn : 0);
	const pixels = new Uint8ClampedArray(width * height * 4);
	for (let k = 0; k < heights.length; k++) encodeTerrarium(heights[k]!, pixels, k * 4);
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

/**
 * Sets every pixel whose centre lies inside a lake to the lake's level, by
 * scanline: for each row, where the lake's edges cross it, filled between
 * alternate crossings. On a planet (`turn` > 0) a lake is tried a turn
 * either side too, so one drawn across the antimeridian is found.
 */
function flattenLakes(
	heights: Float32Array,
	grid: ElevationGrid,
	lakes: readonly DetailLake[],
	turn: number
): void {
	const { width, height, lons, lats } = grid;
	const west = lons[1]!;
	const east = lons[width]!;
	const north = lats[1]!;
	const south = lats[height]!;
	const shifts = turn > 0 ? [0, -turn, turn] : [0];
	const crossings: number[] = [];
	for (const lake of lakes) {
		const [minX, minY, maxX, maxY] = lake.bbox;
		if (minY > north || maxY < south) continue;
		for (const shift of shifts) {
			if (minX + shift > east || maxX + shift < west) continue;
			for (let j = 1; j <= height; j++) {
				const lat = lats[j]!;
				if (lat < minY || lat > maxY) continue;
				crossings.length = 0;
				for (const ring of lake.rings) {
					for (let k = 0; k < ring.length - 1; k++) {
						const [x0, y0] = ring[k]!;
						const [x1, y1] = ring[k + 1]!;
						// Half-open, so a vertex on the row counts once.
						if (y0! > lat === y1! > lat) continue;
						crossings.push(x0! + ((lat - y0!) / (y1! - y0!)) * (x1! - x0!) + shift);
					}
				}
				if (crossings.length < 2) continue;
				crossings.sort((a, b) => a - b);
				const row = (j - 1) * width;
				for (let c = 0; c + 1 < crossings.length; c += 2) {
					const from = crossings[c]!;
					const to = crossings[c + 1]!;
					if (from > east || to < west) continue;
					for (let i = 1; i <= width; i++) {
						const lon = lons[i]!;
						if (lon >= from && lon < to) heights[row + i - 1] = lake.level;
					}
				}
			}
		}
	}
}
