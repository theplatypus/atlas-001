import { boxBlur } from './blur.js';
import { smoothstep } from '../generation/noise.js';
import type { TerrainGrid } from '../generation/height/landTerrain.js';
import { newLocated, onePanel, readBetween } from '../fields/grid.js';
import type { FieldGrid } from '../fields/grid.js';
import type { LonLatGrid } from '../fields/lonLatGrid.js';
import type { WorldExtent } from '../model/types.js';

/** Ground mountains could raise by more than this many metres is mountainous: the domain's core. */
export const DOMAIN_THRESHOLD = 400;
/** Ground mountains could raise by this much is fully mountainous: the finest points. */
export const DOMAIN_FULL = 1800;
/** Height cells around the core that are still in the domain. */
export const MARGIN_CELLS = 2;
/** Height cells beyond the margin whose points are outlets, holding the domain's edge. */
export const RING_CELLS = 2;

export const KM_PER_DEGREE = 111.32;

/** Classes of a height cell. */
export const OUTSIDE = 0;
export const RING = 1;
export const INSIDE = 2;

/**
 * The skeleton domain on the height grid: the mountainous land, where
 * mountains could raise the ground by more than `DOMAIN_THRESHOLD`, plus a
 * margin, plus a ring of outlets around it.
 */
export interface SkeletonDomain {
	width: number;
	height: number;
	extent: WorldExtent;
	grid: LonLatGrid;
	wrapX: boolean;
	/** What mountains could add at most, metres. */
	bound: Float32Array;
	/** How mountainous, 0 to 1: the density of points follows it. */
	weight: Float32Array;
	/** `OUTSIDE`, `RING` or `INSIDE` per cell. */
	cls: Uint8Array;
	/** Area of a cell in each row, km². */
	rowAreaKm2: Float64Array;
	/** Cells in the core. */
	coreCells: number;
}

export function computeDomain(prepared: TerrainGrid, extent: WorldExtent): SkeletonDomain {
	const { width, height, grid, mask, terrain } = prepared;
	const cells = width * height;
	const bound = new Float32Array(cells);
	const weight = new Float32Array(cells);
	let coreCells = 0;
	for (let i = 0; i < cells; i++) {
		if (mask[i]! < 0.5) continue;
		const value = terrain.mountainBound(
			prepared.tectonics ? prepared.tectonics[i]! : 0,
			prepared.hotspot ? prepared.hotspot[i]! : 0,
			prepared.suture ? prepared.suture[i]! : 0
		);
		bound[i] = value;
		weight[i] = smoothstep(DOMAIN_THRESHOLD, DOMAIN_FULL, value);
		if (value > DOMAIN_THRESHOLD) coreCells++;
	}
	// The margin and ring, as squares of cells round the core: a box filter
	// over the core's indicator is non-zero within its radius of the core.
	const cls = new Uint8Array(cells);
	if (coreCells > 0) {
		const core = new Float32Array(cells);
		const panel = onePanel(grid);
		for (let i = 0; i < cells; i++) if (bound[i]! > DOMAIN_THRESHOLD) core[i] = 1;
		const inside = boxBlur(core, panel, MARGIN_CELLS);
		const ring = boxBlur(core, panel, MARGIN_CELLS + RING_CELLS);
		for (let i = 0; i < cells; i++) {
			cls[i] = inside[i]! > 1e-6 ? INSIDE : ring[i]! > 1e-6 ? RING : OUTSIDE;
		}
	}
	const rowAreaKm2 = new Float64Array(height);
	for (let row = 0; row < height; row++) {
		rowAreaKm2[row] = grid.cellWidth[row]! * grid.cellHeight * KM_PER_DEGREE * KM_PER_DEGREE;
	}
	const { wrapX } = grid;
	return { width, height, extent, grid, wrapX, bound, weight, cls, rowAreaKm2, coreCells };
}

/** The height cell holding a point, or -1 outside the grid. */
export function cellAt(domain: SkeletonDomain, x: number, y: number): number {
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

const at = newLocated();

/** Bilinear sample of a field on the height grid, on its cell-centre lattice. */
export function sampleGrid(data: Float32Array, grid: FieldGrid, x: number, y: number): number {
	return readBetween(data, grid.locate(x, y, 'wrap', at));
}
