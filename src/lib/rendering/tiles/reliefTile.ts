import type { WorldDetail } from '$world/detail/index.js';
import { spansGlobe } from '$world/model/types.js';
import { METRES_PER_DEGREE, reliefColour, shadeRelief } from '../fieldImage.js';
import { latticeLat, latticeLon } from './tileGrid.js';
import type { TileLattice } from './tileGrid.js';

/** Pixels across a relief tile. */
export const RELIEF_TILE_SIZE = 256;

/**
 * Detailed elevation over an area of the relief map, at the centres of its
 * pixels plus a one-pixel margin: what a relief tile is coloured and shaded
 * from, and what a 3D relief (DEM) tile at the same position is raised by.
 */
export interface ElevationGrid {
	z: number;
	/** Global pixel of the first pixel inside the margin, on the zoom's 256-pixel lattice. */
	left: number;
	top: number;
	/** Pixels inside the margin. */
	width: number;
	height: number;
	/** Longitude of each column and latitude of each row, margin included. */
	lons: Float64Array;
	lats: Float64Array;
	/** (width + 2) by (height + 2) samples, rows from the north. */
	elevation: Float32Array;
	/** The water level of the lake at each sample, NaN outside lakes; absent when none is near. */
	lake?: Float32Array;
}

/**
 * Detailed elevation at pixel centres of an area, starting at global pixel
 * (`left`, `top`) of the zoom level's lattice of 256-pixel tiles, with a
 * one-pixel margin. The map shows these tiles one zoom step finer than
 * 512-pixel vector tiles, so the level of detail is taken one zoom lower and
 * both show the same detail.
 *
 * With a `density` over 1 the lattice has so many times the pixels each way,
 * of the same ground at the same level of detail: for screens and images with
 * more pixels, as the vector tiles are drawn sharper there.
 */
export function reliefElevation(
	detail: WorldDetail,
	z: number,
	left: number,
	top: number,
	width: number,
	height: number,
	density = 1
): ElevationGrid {
	const lattice: TileLattice = { z, x: 0, y: 0, size: RELIEF_TILE_SIZE * density };
	const level = detail.levelForZoom(Math.max(0, z - 1));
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
	let lake: Float32Array | undefined;
	for (let j = 0; j < h; j++) {
		for (let i = 0; i < w; i++) {
			const lon = lons[i]!;
			const lat = lats[j]!;
			elevation[j * w + i] = area.elevation(lon, lat, level);
			const water = detail.nearLake(lon, lat) ? detail.lakeAt(lon, lat, level) : undefined;
			if (water) (lake ??= new Float32Array(w * h).fill(NaN))[j * w + i] = water.level;
		}
	}
	return { z, left, top, width, height, lons, lats, elevation, ...(lake ? { lake } : {}) };
}

/** One relief tile's elevation grid. */
export function tileElevation(
	detail: WorldDetail,
	z: number,
	x: number,
	y: number,
	density = 1
): ElevationGrid {
	const size = RELIEF_TILE_SIZE * density;
	return reliefElevation(detail, z, x * size, y * size, size, size, density);
}

/**
 * Pixels of the relief map from an elevation grid, as RGBA rows.
 *
 * Each pixel's slope is taken from its neighbours across the grid's margin,
 * so a pixel comes out the same whichever tile it is drawn in: tiles meet
 * without a seam. Its colour follows its elevation and, high up, the warmest
 * month there and its true slope (snow and rock); its shade follows the
 * slope, exaggerated for the zoom. Lakes keep the plain colour of their beds,
 * as the sea keeps its depth's. Outside a bounded world pixels are
 * transparent.
 */
export function colourRelief(
	detail: WorldDetail,
	grid: ElevationGrid,
	shade: boolean
): Uint8ClampedArray {
	const { z, width, height, lons, lats, elevation, lake } = grid;
	const world = detail.extent;
	const planet = spansGlobe(world);
	const w = width + 2;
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
			const underwater = lake !== undefined && !Number.isNaN(lake[j * w + i]!);
			// Slope in metres per metre: a degree of longitude shrinks with latitude.
			let dzdx = 0;
			let dzdy = 0;
			if (e > 0) {
				const east =
					(lons[i + 1]! - lons[i - 1]!) * METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
				const north = (lats[j - 1]! - lats[j + 1]!) * METRES_PER_DEGREE;
				dzdx = (elevation[j * w + i + 1]! - elevation[j * w + i - 1]!) / east;
				dzdy = (elevation[(j - 1) * w + i]! - elevation[(j + 1) * w + i]!) / north;
			}
			paintGround(detail, lon, lat, e, dzdx, dzdy, shade && !underwater, z, pixels, k);
		}
	}
	return pixels;
}

/**
 * Writes the relief map's colour for the ground at a place, as RGBA into
 * `pixels` from `k`: `e` metres high, on a slope of so many metres per metre
 * east and north, shaded for the zoom `z` of the relief tiles.
 */
export function paintGround(
	detail: WorldDetail,
	lon: number,
	lat: number,
	e: number,
	dzdx: number,
	dzdy: number,
	shade: boolean,
	z: number,
	pixels: Uint8ClampedArray,
	k: number
): void {
	// The warmest month only matters high up, where snow and rock begin.
	const warmest = e > 1200 ? detail.warmestMonth(lon, lat, e) : 0;
	let [r, g, b] = reliefColour(e, warmest, Math.hypot(dzdx, dzdy));
	if (shade && e > 0) {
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

/** Pixels of the relief map over an area: its elevation grid, coloured. */
export function renderRelief(
	detail: WorldDetail,
	z: number,
	left: number,
	top: number,
	width: number,
	height: number,
	shade: boolean
): Uint8ClampedArray {
	return colourRelief(detail, reliefElevation(detail, z, left, top, width, height), shade);
}

/** One relief tile's pixels. */
export function buildReliefPixels(
	detail: WorldDetail,
	z: number,
	x: number,
	y: number,
	shade: boolean
): Uint8ClampedArray {
	return colourRelief(detail, tileElevation(detail, z, x, y), shade);
}
