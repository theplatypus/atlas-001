import type { WorldExtent } from '../model/types.js';
import { extentHeight, extentWidth, lonScale, spansGlobe } from '../model/types.js';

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
