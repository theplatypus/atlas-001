import { CubeSphereGrid } from '../../fields/cubeSphere.js';
import { asLonLat } from '../../fields/grid.js';
import type { FieldGrid } from '../../fields/grid.js';
import type { Position } from '../../geometry/geometry.js';
import { traceAreaLevels, traceAreas, traceLines } from './contour.js';
import type { TracedPolygon } from './contour.js';
import { traceAreaLevelsOnSphere, traceAreasOnSphere, traceLinesOnSphere } from './meshContour.js';

/** The areas of a field above a level, whatever its grid. */
export function traceAreasOn(
	grid: FieldGrid,
	values: Float32Array,
	level: number,
	tolerance: number
): TracedPolygon[] {
	if (grid instanceof CubeSphereGrid) return traceAreasOnSphere(grid, values, level, tolerance);
	return traceAreas({ ...asLonLat(grid).panels()[0], values }, level, tolerance);
}

/** The same for many levels at once. */
export function traceAreaLevelsOn(
	grid: FieldGrid,
	values: Float32Array,
	levels: readonly number[],
	tolerance: number
): Map<number, TracedPolygon[]> {
	if (grid instanceof CubeSphereGrid)
		return traceAreaLevelsOnSphere(grid, values, levels, tolerance);
	return traceAreaLevels({ ...asLonLat(grid).panels()[0], values }, levels, tolerance);
}

/** The lines where a field crosses each of many levels. */
export function traceLinesOn(
	grid: FieldGrid,
	values: Float32Array,
	levels: readonly number[],
	tolerance: number
): Map<number, Position[][]> {
	if (grid instanceof CubeSphereGrid) return traceLinesOnSphere(grid, values, levels, tolerance);
	return traceLines({ ...asLonLat(grid).panels()[0], values }, levels, tolerance);
}
