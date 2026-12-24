import type { LonLatGrid } from '../fields/lonLatGrid.js';
import type { WorldExtent } from '../model/types.js';

/**
 * How far from a closed edge land starts to sink, in region spacings. Land
 * regions stop one region short of the frame; what still reaches for it - a
 * headland, an island - stops within one too.
 */
const EDGE_WIDTH = 0.6;

/** How far from a closed edge land starts to sink, in world units, in a world of `regions` regions. */
export function edgeWidth(extent: WorldExtent, regions: number): number {
	const area = (extent.maxX - extent.minX) * (extent.maxY - extent.minY);
	return EDGE_WIDTH * Math.sqrt(area / Math.max(regions, 1));
}

/**
 * How far land is sunk at a cell near a closed edge, as a share of the tallest
 * it can be: 1 on the frame, so none can stand there, down to 0 `reach` world
 * units in, easing in so the sea floor shows no crease there. To be subtracted,
 * not multiplied: a cone less a slope still has a round shore, where a cone
 * scaled down has one along the frame.
 */
export function edgeSink(grid: LonLatGrid, i: number, reach: number): number {
	const { columns, rows, extent } = grid;
	const row = (i / columns) | 0;
	const col = i - row * columns;
	const dx = (Math.min(col, columns - 1 - col) / columns) * (extent.maxX - extent.minX);
	const dy = (Math.min(row, rows - 1 - row) / rows) * (extent.maxY - extent.minY);
	const near = Math.max(0, 1 - Math.min(dx, dy) / reach);
	return near * near;
}
