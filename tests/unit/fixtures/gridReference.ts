import { DIRECTION_COL, DIRECTION_ROW } from '../../../src/lib/world/fields/directions.js';
import type { WorldExtent } from '../../../src/lib/world/model/types.js';
import { lonScale, spansGlobe } from '../../../src/lib/world/model/types.js';

/**
 * How each module measured and read a field before they shared a grid, as they
 * stood in v0.20.0. The grid must give the same to the bit.
 */
export interface OldGeometry {
	wrapX: boolean;
	cellWidth: Float64Array;
	cellHeight: number;
}

export function gridGeometry(extent: WorldExtent, width: number, height: number): OldGeometry {
	const spanX = extent.maxX - extent.minX;
	const spanY = extent.maxY - extent.minY;
	const cellWidth = new Float64Array(height);
	for (let row = 0; row < height; row++) {
		const latitude = extent.minY + ((row + 0.5) / height) * spanY;
		cellWidth[row] = (spanX / width) * lonScale(latitude);
	}
	return { wrapX: spansGlobe(extent), cellWidth, cellHeight: spanY / height };
}

export function wrapColumn(col: number, width: number, wrapX: boolean): number {
	if (col >= 0 && col < width) return col;
	if (!wrapX) return -1;
	return (col + width) % width;
}

export function stepLength(grid: OldGeometry, row: number, d: number): number {
	const dRow = DIRECTION_ROW[d]!;
	const dCol = DIRECTION_COL[d]!;
	if (dCol === 0) return grid.cellHeight;
	const here = grid.cellWidth[row]!;
	if (dRow === 0) return here;
	const dx = (here + (grid.cellWidth[row + dRow] ?? here)) / 2;
	return Math.hypot(dx, grid.cellHeight);
}

export function receiverOf(
	grid: OldGeometry & { width: number; height: number },
	i: number,
	d: number
): number {
	if (d === 0) return -1;
	const row = (i / grid.width) | 0;
	const nr = row + DIRECTION_ROW[d]!;
	const nc = wrapColumn((i % grid.width) + DIRECTION_COL[d]!, grid.width, grid.wrapX);
	if (nr < 0 || nc < 0 || nr >= grid.height) return -1;
	return nr * grid.width + nc;
}

interface OldRaster {
	width: number;
	height: number;
	extent: WorldExtent;
	wrapX: boolean;
}

/** `cellAt` of the skeleton's domain. */
export function cellAt(domain: OldRaster, x: number, y: number): number {
	const { extent, width, height } = domain;
	let col = Math.floor(((x - extent.minX) / (extent.maxX - extent.minX)) * width);
	const row = Math.floor(((y - extent.minY) / (extent.maxY - extent.minY)) * height);
	if (row < 0 || row >= height) return -1;
	if (col < 0 || col >= width) {
		if (!domain.wrapX) return -1;
		col = ((col % width) + width) % width;
	}
	return row * width + col;
}

/** `cellAt` of the volcanoes' lattice. */
export function latticeCellAt(raster: OldRaster, lon: number, lat: number): number {
	const { extent, width, height, wrapX } = raster;
	const spanX = extent.maxX - extent.minX;
	const spanY = extent.maxY - extent.minY;
	let x = lon;
	if (wrapX) x = ((((lon - extent.minX) % spanX) + spanX) % spanX) + extent.minX;
	const col = Math.floor(((x - extent.minX) / spanX) * width);
	const row = Math.floor(((lat - extent.minY) / spanY) * height);
	if (col < 0 || col >= width || row < 0 || row >= height) return -1;
	return row * width + col;
}

export function sampleGrid(data: Float32Array, raster: OldRaster, x: number, y: number): number {
	const { width, height, extent, wrapX } = raster;
	const fx = ((x - extent.minX) / (extent.maxX - extent.minX)) * width - 0.5;
	const fy = Math.min(
		Math.max(((y - extent.minY) / (extent.maxY - extent.minY)) * height - 0.5, 0),
		height - 1
	);
	const r0 = Math.floor(fy);
	const r1 = Math.min(r0 + 1, height - 1);
	const ty = fy - r0;
	let c0 = Math.floor(fx);
	let tx = fx - c0;
	let c1 = c0 + 1;
	if (wrapX) {
		c0 = ((c0 % width) + width) % width;
		c1 = ((c1 % width) + width) % width;
	} else {
		if (c0 < 0) {
			c0 = 0;
			c1 = 0;
			tx = 0;
		} else if (c1 >= width) {
			c0 = width - 1;
			c1 = width - 1;
			tx = 0;
		}
	}
	const top = data[r0 * width + c0]! * (1 - tx) + data[r0 * width + c1]! * tx;
	const bottom = data[r1 * width + c0]! * (1 - tx) + data[r1 * width + c1]! * tx;
	return top * (1 - ty) + bottom * ty;
}

/** `ScalarField.sample`. */
export function scalarSample(data: Float32Array, raster: OldRaster, x: number, y: number): number {
	const { width, height, extent } = raster;
	const get = (row: number, col: number): number =>
		data[Math.min(Math.max(row, 0), height - 1) * width + Math.min(Math.max(col, 0), width - 1)]!;
	const u = (x - extent.minX) / (extent.maxX - extent.minX || 1);
	const v = (y - extent.minY) / (extent.maxY - extent.minY || 1);
	const fx = Math.min(Math.max(u * width - 0.5, 0), width - 1);
	const fy = Math.min(Math.max(v * height - 0.5, 0), height - 1);
	const x0 = Math.floor(fx);
	const y0 = Math.floor(fy);
	const tx = fx - x0;
	const ty = fy - y0;
	const a = get(y0, x0);
	const b = get(y0, x0 + 1);
	const c = get(y0 + 1, x0);
	const d = get(y0 + 1, x0 + 1);
	return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
}

/** The preliminary climate's reader. */
export function preclimateSample(
	data: Float32Array,
	raster: OldRaster,
	x: number,
	y: number
): number {
	const { width, height, extent, wrapX } = raster;
	const perX = width / (extent.maxX - extent.minX);
	const perY = height / (extent.maxY - extent.minY);
	const fy = Math.min(Math.max((y - extent.minY) * perY - 0.5, 0), height - 1);
	const r0 = Math.floor(fy);
	const r1 = Math.min(r0 + 1, height - 1);
	const ty = fy - r0;
	let fx = (x - extent.minX) * perX - 0.5;
	if (!wrapX) fx = Math.min(Math.max(fx, 0), width - 1);
	let c0 = Math.floor(fx);
	const tx = fx - c0;
	let c1 = c0 + 1;
	if (wrapX) {
		c0 = ((c0 % width) + width) % width;
		c1 = ((c1 % width) + width) % width;
	} else c1 = Math.min(c1, width - 1);
	const w00 = (1 - tx) * (1 - ty);
	const w01 = tx * (1 - ty);
	const w10 = (1 - tx) * ty;
	const w11 = tx * ty;
	return (
		data[r0 * width + c0]! * w00 +
		data[r0 * width + c1]! * w01 +
		data[r1 * width + c0]! * w10 +
		data[r1 * width + c1]! * w11
	);
}
