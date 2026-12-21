import type { ReadonlyWorld, WorldExtent } from '../model/types.js';
import { extentHeight, extentWidth, lonScale, spansGlobe } from '../model/types.js';

/** The height stage's default resolution: cells along the longer axis. */
export const DEFAULT_GRID_RESOLUTION = 256;

/**
 * The resolution of the grid the land mask and the elevation share: the
 * height stage's "Resolution". Read from the world rather than from the height
 * stage, which the land mask's row kernels must not import.
 */
export function gridResolution(world: ReadonlyWorld): number {
	const resolution = Number(world.pipeline.stepParams.height?.resolution);
	return Number.isFinite(resolution) && resolution > 0 ? resolution : DEFAULT_GRID_RESOLUTION;
}

/**
 * Grid dimensions for a field over a given extent.
 *
 * `resolution` counts cells along the longer axis; the shorter one is derived
 * from the aspect ratio so cells come out roughly square. A square grid over a
 * 360x170 world would spend as many rows on 170 degrees of latitude as columns
 * on 360 of longitude, starving the axis that needs them most.
 */
export function fieldDimensions(
	extent: WorldExtent,
	resolution: number
): { width: number; height: number } {
	const spanX = extentWidth(extent);
	const spanY = extentHeight(extent);
	const longest = Math.max(8, Math.floor(resolution));
	if (spanX >= spanY) {
		return { width: longest, height: Math.max(8, Math.round((longest * spanY) / spanX)) };
	}
	return { width: Math.max(8, Math.round((longest * spanX) / spanY)), height: longest };
}

/**
 * Largest number of octaves that the grid can actually represent.
 *
 * Each octave halves the feature size; once a feature is smaller than two cells
 * the grid cannot sample it, so it contributes aliasing noise rather than
 * detail - while still costing a noise evaluation per cell. Clamping to the
 * Nyquist limit makes the output cleaner and the work smaller at the same time.
 */
export function usableOctaves(
	requested: number,
	noiseScale: number,
	lacunarity: number,
	cellSize: number
): number {
	const smallestUseful = 2 * cellSize;
	if (!(noiseScale > smallestUseful) || lacunarity <= 1) return 1;
	const limit = Math.floor(Math.log(noiseScale / smallestUseful) / Math.log(lacunarity)) + 1;
	return Math.max(1, Math.min(Math.floor(requested), limit));
}

/** Grid geometry shared by every stage that walks a field cell by cell. */
export interface GridGeometry {
	wrapX: boolean;
	/** Cell width per row, corrected for latitude. */
	cellWidth: Float64Array;
	cellHeight: number;
}

/**
 * Measures a raster laid over the world.
 *
 * Cell height is constant - a degree of latitude is a degree of latitude - but
 * cell width shrinks towards the poles, so it is computed per row at that row's
 * centre latitude. Anything measuring distance over a field has to use these
 * rather than assume a uniform grid.
 */
export function gridGeometry(extent: WorldExtent, width: number, height: number): GridGeometry {
	const spanX = extentWidth(extent);
	const spanY = extentHeight(extent);
	const cellWidth = new Float64Array(height);
	for (let row = 0; row < height; row++) {
		const latitude = extent.minY + ((row + 0.5) / height) * spanY;
		cellWidth[row] = (spanX / width) * lonScale(latitude);
	}
	return { wrapX: spansGlobe(extent), cellWidth, cellHeight: spanY / height };
}
