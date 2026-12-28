import type { Position } from '../geometry/geometry.js';
import { hypot } from '../geometry/hypot.js';
import type { WorldExtent } from '../model/types.js';
import { extentHeight, extentWidth, lonScale, spansGlobe } from '../model/types.js';
import { DIRECTION_COL, DIRECTION_ROW } from './directions.js';
import type { EdgeRule, FieldGrid, Located, Panel } from './grid.js';

export const KM_PER_DEGREE = 111.32;

/** A raster of longitude and latitude, as plain data. */
export interface LonLatSpec {
	kind: 'lonlat';
	width: number;
	height: number;
	extent: WorldExtent;
}

/** A panel of the raster, and the stretch of the world it covers. */
export interface LonLatPanel extends Panel {
	wrapX: boolean;
	cellWidth: Float64Array;
	extent: WorldExtent;
}

/**
 * The regular raster of longitude and latitude: row 0 at `extent.minY`, cells
 * sampled at their centres. A planet's columns run on across the antimeridian;
 * nothing lies past its first and last rows.
 *
 * Several members do nearly the same sum in another order, and differ in the
 * last bit. Each serves the code that always summed that way: worlds must
 * come back the same to the bit, so the copies stand here side by side
 * instead of being made one.
 */
export class LonLatGrid implements FieldGrid {
	readonly spec: LonLatSpec;
	readonly columns: number;
	readonly rows: number;
	readonly cellCount: number;
	readonly cellSize: number;
	/** As if a degree of longitude were as long everywhere. */
	readonly squareDegrees: number;
	readonly offsets: Int32Array;
	readonly steps: Float64Array;

	readonly extent: WorldExtent;
	/** Whether the first and last columns are neighbours: on a planet. */
	readonly wrapX: boolean;
	/**
	 * Ground width of a cell in each row, in degrees of arc. A degree of
	 * longitude covers less ground towards the poles, so it is worked out at
	 * each row's centre.
	 */
	readonly cellWidth: Float64Array;
	/** Height of a cell, in degrees: the same everywhere. */
	readonly cellHeight: number;
	/** Width of a cell in degrees of longitude, whatever ground they cover. */
	readonly columnDegrees: number;

	readonly #spanX: number;
	readonly #spanY: number;
	/** 1 for the cells of the first and last row and column. */
	readonly #edge: Uint8Array;
	readonly #rowAreaKm2: Float64Array;
	readonly #rowSedimentAreaKm2: Float64Array;

	constructor(extent: WorldExtent, width: number, height: number) {
		// Its own copy: a grid is shared by every field like it, and kept.
		const { minX, minY, maxX, maxY } = extent;
		this.extent = { minX, minY, maxX, maxY };
		this.spec = { kind: 'lonlat', width, height, extent: this.extent };
		this.columns = width;
		this.rows = height;
		this.cellCount = width * height;
		this.wrapX = spansGlobe(extent);
		this.#spanX = extentWidth(extent);
		this.#spanY = extentHeight(extent);
		this.squareDegrees = this.#spanX * this.#spanY;
		this.columnDegrees = this.#spanX / width;
		this.cellHeight = this.#spanY / height;
		this.cellSize = Math.max(this.columnDegrees, this.cellHeight);
		this.offsets = Int32Array.from(DIRECTION_ROW, (row, d) => row * width + DIRECTION_COL[d]!);

		this.cellWidth = new Float64Array(height);
		this.#rowAreaKm2 = new Float64Array(height);
		this.#rowSedimentAreaKm2 = new Float64Array(height);
		for (let row = 0; row < height; row++) {
			const across = this.columnDegrees * lonScale(this.latitude(row));
			this.cellWidth[row] = across;
			this.#rowAreaKm2[row] = across * this.cellHeight * KM_PER_DEGREE * KM_PER_DEGREE;
			this.#rowSedimentAreaKm2[row] = across * this.cellHeight * KM_PER_DEGREE ** 2;
		}

		this.steps = new Float64Array(9 * height);
		for (let row = 0; row < height; row++) {
			for (let d = 0; d <= 8; d++) this.steps[9 * row + d] = this.#stepFrom(row, d);
		}

		this.#edge = new Uint8Array(this.cellCount);
		this.#edge.fill(1, 0, width).fill(1, this.cellCount - width);
		for (let i = 0; i < this.cellCount; i += width) this.#edge[i] = this.#edge[i + width - 1] = 1;
	}

	/**
	 * A diagonal step spans two rows, so it uses the mean of their widths.
	 * Past the last row there is nothing to step to, and the row's own stands in.
	 */
	#stepFrom(row: number, d: number): number {
		if (DIRECTION_COL[d] === 0) return this.cellHeight;
		const here = this.cellWidth[row]!;
		if (DIRECTION_ROW[d] === 0) return here;
		const dx = (here + (this.cellWidth[row + DIRECTION_ROW[d]!] ?? here)) / 2;
		return hypot(dx, this.cellHeight);
	}

	// --- places ---

	/** Latitude of a row's centre. */
	latitude(row: number): number {
		return this.extent.minY + ((row + 0.5) / this.rows) * this.#spanY;
	}

	/** Longitude of a column's centre. */
	longitude(col: number): number {
		return this.extent.minX + ((col + 0.5) / this.columns) * this.#spanX;
	}

	lonLatOf(i: number, out: Position): Position {
		const row = (i / this.columns) | 0;
		out[0] = this.longitude(i - row * this.columns);
		out[1] = this.latitude(row);
		return out;
	}

	/** `lonLatOf` counted in cells from the corner, as lakes and volcanoes are placed. */
	lonLatByCells(i: number, out: Position): Position {
		const row = (i / this.columns) | 0;
		out[0] = this.extent.minX + (i - row * this.columns + 0.5) * this.columnDegrees;
		out[1] = this.extent.minY + (row + 0.5) * this.cellHeight;
		return out;
	}

	areaKm2(i: number): number {
		return this.#rowAreaKm2[(i / this.columns) | 0]!;
	}

	/** `areaKm2` as the sediment sums it. */
	sedimentAreaKm2(i: number): number {
		return this.#rowSedimentAreaKm2[(i / this.columns) | 0]!;
	}

	// --- neighbours ---

	onEdge(i: number): boolean {
		return this.#edge[i] === 1;
	}

	edgeNeighbour(i: number, d: number): number {
		const row = (i / this.columns) | 0;
		const r = row + DIRECTION_ROW[d]!;
		if (r < 0 || r >= this.rows) return -1;
		const c = this.column(i - row * this.columns + DIRECTION_COL[d]!);
		return c < 0 ? -1 : r * this.columns + c;
	}

	neighbour(i: number, d: number): number {
		if (d === 0) return -1;
		return this.#edge[i] === 1 ? this.edgeNeighbour(i, d) : i + this.offsets[d]!;
	}

	stepClass(i: number): number {
		return (i / this.columns) | 0;
	}

	step(i: number, d: number): number {
		return this.steps[9 * this.stepClass(i) + d]!;
	}

	cellsApart(i: number, j: number): number {
		const rows = ((i / this.columns) | 0) - ((j / this.columns) | 0);
		let across = Math.abs((i % this.columns) - (j % this.columns));
		if (this.wrapX) across = Math.min(across, this.columns - across);
		return hypot(rows, across);
	}

	/** The column a count of columns leads to: wrapped on a planet, -1 past the edge elsewhere. */
	column(col: number): number {
		return wrapColumn(col, this.columns, this.wrapX);
	}

	/** How many columns and rows a place lies from the grid's corner, in part cells. */
	columnsAndRows(lon: number, lat: number, out: Position): Position {
		out[0] = ((lon - this.extent.minX) / this.#spanX) * this.columns;
		out[1] = ((lat - this.extent.minY) / this.#spanY) * this.rows;
		return out;
	}

	/** The cell at a column and row: the nearest one past an edge, turned round on a planet. */
	cellHeld(col: number, row: number): number {
		const c = this.wrapX ? this.column(col) : held(col, this.columns);
		return held(row, this.rows) * this.columns + c;
	}

	/** The cell under a place and those round it, also for a place just past the edge. */
	cellsRound(lon: number, lat: number): number[] {
		const [u, v] = this.columnsAndRows(lon, lat, [0, 0]);
		const row = Math.floor(v);
		const col = Math.floor(u);
		const cells: number[] = [];
		for (let r = Math.max(0, row - 1); r <= Math.min(this.rows - 1, row + 1); r++) {
			for (let c = col - 1; c <= col + 1; c++) {
				const column = this.column(c);
				if (column >= 0) cells.push(r * this.columns + column);
			}
		}
		return cells;
	}

	// --- from a place to cells ---

	cellAt(lon: number, lat: number): number {
		const { minX, minY } = this.extent;
		const row = Math.floor(((lat - minY) / this.#spanY) * this.rows);
		if (row < 0 || row >= this.rows) return -1;
		const col = this.column(Math.floor(((lon - minX) / this.#spanX) * this.columns));
		return col < 0 ? -1 : row * this.columns + col;
	}

	/** `cellAt`, the longitude brought into the world first, as volcanoes are placed. */
	cellAtTurned(lon: number, lat: number): number {
		const { minX, minY } = this.extent;
		const span = this.#spanX;
		const x = this.wrapX ? ((((lon - minX) % span) + span) % span) + minX : lon;
		const col = Math.floor(((x - minX) / span) * this.columns);
		const row = Math.floor(((lat - minY) / this.#spanY) * this.rows);
		if (col < 0 || col >= this.columns || row < 0 || row >= this.rows) return -1;
		return row * this.columns + col;
	}

	/** `cellAt` counted in cells from the corner, as valleys are burned. */
	cellAtByCells(lon: number, lat: number): number {
		const row = Math.floor((lat - this.extent.minY) / this.cellHeight);
		if (row < 0 || row >= this.rows) return -1;
		const col = this.column(Math.floor((lon - this.extent.minX) / this.columnDegrees));
		return col < 0 ? -1 : row * this.columns + col;
	}

	cellAtShare(u: number, v: number): number {
		const col = Math.min(Math.max(Math.floor(u * this.columns), 0), this.columns - 1);
		const row = Math.min(Math.max(Math.floor(v * this.rows), 0), this.rows - 1);
		return row * this.columns + col;
	}

	locate(lon: number, lat: number, edge: EdgeRule, out: Located): Located {
		const { minX, minY } = this.extent;
		const u = (lon - minX) / this.#spanX;
		const v = (lat - minY) / this.#spanY;
		if (edge === 'clamp') return this.locateShare(u, v, out);
		const { columns, rows } = this;
		const x = u * columns - 0.5;
		const y = Math.min(Math.max(v * rows - 0.5, 0), rows - 1);
		let west = Math.floor(x);
		let east = west + 1;
		out.tx = x - west;
		if (this.wrapX) {
			west = ((west % columns) + columns) % columns;
			east = ((east % columns) + columns) % columns;
		} else if (west < 0 || east >= columns) {
			// Past the last centres, the last cell alone.
			west = east = west < 0 ? 0 : columns - 1;
			out.tx = 0;
		}
		return this.#between(west, east, y, out);
	}

	/** `locate` with 'clamp', of a place given as shares of the world's width and height. */
	locateShare(u: number, v: number, out: Located): Located {
		const { columns, rows } = this;
		const x = Math.min(Math.max(u * columns - 0.5, 0), columns - 1);
		const y = Math.min(Math.max(v * rows - 0.5, 0), rows - 1);
		const west = Math.floor(x);
		out.tx = x - west;
		return this.#between(west, Math.min(west + 1, columns - 1), y, out);
	}

	/**
	 * `locate` with 'wrap', scaled by cells a degree instead of divided by the
	 * width: how the preliminary climate is read.
	 */
	locateScaled(lon: number, lat: number, out: Located): Located {
		const { columns, rows } = this;
		const { minX, minY } = this.extent;
		const y = Math.min(Math.max((lat - minY) * (rows / this.#spanY) - 0.5, 0), rows - 1);
		let x = (lon - minX) * (columns / this.#spanX) - 0.5;
		if (!this.wrapX) x = Math.min(Math.max(x, 0), columns - 1);
		const west = Math.floor(x);
		out.tx = x - west;
		if (!this.wrapX) return this.#between(west, Math.min(west + 1, columns - 1), y, out);
		return this.#between(
			((west % columns) + columns) % columns,
			(((west + 1) % columns) + columns) % columns,
			y,
			out
		);
	}

	/**
	 * Where a cell of this grid is read on the grid of half its resolution,
	 * rounded up, whose points lie at the middle of each 2 x 2 block of cells:
	 * the centre of cell 2k lies a quarter of a block before that of block k.
	 */
	locateInHalf(i: number, out: Located): Located {
		const row = (i / this.columns) | 0;
		const x = (i - row * this.columns - 0.5) / 2;
		const columns = Math.ceil(this.columns / 2);
		const rows = Math.ceil(this.rows / 2);
		const y = Math.max(0, Math.min(rows - 1, (row - 0.5) / 2));
		const below = Math.floor(y);
		const above = Math.min(rows - 1, below + 1);
		const held = this.wrapX ? x : Math.max(0, Math.min(columns - 1, x));
		let west = Math.floor(held);
		let east = west + 1;
		out.tx = held - west;
		out.ty = y - below;
		if (this.wrapX) {
			west = (west + columns) % columns;
			east = east % columns;
		} else east = Math.min(columns - 1, east);
		out.a = below * columns + west;
		out.b = below * columns + east;
		out.c = above * columns + west;
		out.d = above * columns + east;
		return out;
	}

	#between(west: number, east: number, y: number, out: Located): Located {
		const below = Math.floor(y);
		const above = Math.min(below + 1, this.rows - 1);
		out.ty = y - below;
		out.a = below * this.columns + west;
		out.b = below * this.columns + east;
		out.c = above * this.columns + west;
		out.d = above * this.columns + east;
		return out;
	}

	// --- rectangles ---

	/** The whole raster: one panel, with no neighbours to take a margin from. */
	panels(): [LonLatPanel] {
		return [
			{
				width: this.columns,
				height: this.rows,
				wrapX: this.wrapX,
				cellWidth: this.cellWidth,
				cellHeight: this.cellHeight,
				extent: this.extent
			}
		];
	}

	/** The panel of rows `r0` to `r1` and columns `c0` to `c1`, both included. */
	window(r0: number, r1: number, c0: number, c1: number): LonLatPanel {
		const { minX, minY } = this.extent;
		return {
			width: c1 - c0 + 1,
			height: r1 - r0 + 1,
			wrapX: this.wrapX && c0 === 0 && c1 === this.columns - 1,
			cellWidth: this.cellWidth.subarray(r0, r1 + 1),
			cellHeight: this.cellHeight,
			extent: {
				minX: minX + c0 * this.columnDegrees,
				maxX: minX + (c1 + 1) * this.columnDegrees,
				minY: minY + r0 * this.cellHeight,
				maxY: minY + (r1 + 1) * this.cellHeight
			}
		};
	}
}

/** Column of a horizontal neighbour: wrapped, or -1 when off the grid. */
export function wrapColumn(col: number, width: number, wrapX: boolean): number {
	if (col >= 0 && col < width) return col;
	if (!wrapX) return -1;
	return ((col % width) + width) % width;
}

/** What places are read on: `LonLatSpec` without its name. */
type Raster = Omit<LonLatSpec, 'kind'>;

/** The four columns and rows round a place, and how far it lies past the second of each. */
export interface Stencil {
	columns: Int32Array;
	/** The first cell of each row. */
	rows: Int32Array;
	tx: number;
	ty: number;
}

export const newStencil = (): Stencil => ({
	columns: new Int32Array(4),
	rows: new Int32Array(4),
	tx: 0,
	ty: 0
});

// Close-zoom detail reads several fields for every pixel. These take the plain
// raster, so nothing is looked up on the way.

/**
 * `locate` with 'wrap', but past the edge of a world the place keeps its
 * fraction between two cells that are the same one: how close-zoom detail reads.
 */
export function locateHeld(raster: Raster, lon: number, lat: number, out: Located): Located {
	const { width, height, extent } = raster;
	const x = ((lon - extent.minX) / (extent.maxX - extent.minX)) * width - 0.5;
	const y = ((lat - extent.minY) / (extent.maxY - extent.minY)) * height - 0.5;
	const west = Math.floor(x);
	const below = Math.floor(y);
	const wrap = spansGlobe(extent);
	const c0 = wrap ? ((west % width) + width) % width : held(west, width);
	const c1 = wrap ? (((west + 1) % width) + width) % width : held(west + 1, width);
	const r0 = held(below, height) * width;
	const r1 = held(below + 1, height) * width;
	out.a = r0 + c0;
	out.b = r0 + c1;
	out.c = r1 + c0;
	out.d = r1 + c1;
	out.tx = x - west;
	out.ty = y - below;
	return out;
}

/** The 4 x 4 cells round a place. Columns run on across a planet's antimeridian. */
export function stencilAt(raster: Raster, lon: number, lat: number, out: Stencil): Stencil {
	const { width, height, extent } = raster;
	const x = ((lon - extent.minX) / (extent.maxX - extent.minX)) * width - 0.5;
	const y = ((lat - extent.minY) / (extent.maxY - extent.minY)) * height - 0.5;
	const west = Math.floor(x);
	const below = Math.floor(y);
	const wrap = spansGlobe(extent);
	for (let a = 0; a < 4; a++) {
		const col = west - 1 + a;
		out.columns[a] = wrap ? ((col % width) + width) % width : held(col, width);
		out.rows[a] = held(below - 1 + a, height) * width;
	}
	out.tx = x - west;
	out.ty = y - below;
	return out;
}

const held = (index: number, count: number): number => Math.min(count - 1, Math.max(0, index));
