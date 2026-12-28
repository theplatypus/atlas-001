import { cubeSphereGrid, lonLatGrid } from '../fields/grid.js';
import type { FieldGrid } from '../fields/grid.js';
import { onCubeSphere, PLANET_AREA } from '../model/planetGrid.js';
import type { ReadonlyWorld, WorldExtent } from '../model/types.js';
import { extentHeight, extentWidth, spansGlobe } from '../model/types.js';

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
 * The grid the land mask and the elevation are drawn on. A planet's faces have
 * a quarter of the resolution to a side, which is then what goes round it.
 */
export function worldGrid(world: ReadonlyWorld): FieldGrid {
	return gridFor(world.metadata.extent, gridResolution(world));
}

/** That grid, from the resolution alone. */
export function gridFor(extent: WorldExtent, resolution: number): FieldGrid {
	if (onCubeSphere(extent)) return cubeSphereGrid(Math.max(8, Math.round(resolution / 4)));
	const { width, height } = fieldDimensions(extent, resolution);
	return lonLatGrid(extent, width, height);
}

/**
 * How far apart regions lie, in degrees: the yardstick of belts, volcanoes and
 * bent borders. A planet's is what it was when its map stopped at 85 degrees,
 * so they keep their size.
 */
export function regionSpacing(extent: WorldExtent, regions: number): number {
	const area = spansGlobe(extent) ? PLANET_AREA : extentWidth(extent) * extentHeight(extent);
	return Math.sqrt(area / Math.max(regions, 1));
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
