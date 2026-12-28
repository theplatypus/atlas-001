import type { Position } from '../geometry/geometry.js';
import { onCubeSphere } from '../model/planetGrid.js';
import type { WorldExtent } from '../model/types.js';
import { CubeSphereGrid } from './cubeSphere.js';
import type { CubeSpec } from './cubeSphere.js';
import { LonLatGrid } from './lonLatGrid.js';
import type { LonLatSpec } from './lonLatGrid.js';

/**
 * The grid a field lies on, as plain data: what crosses to other threads and
 * into files. `gridOf` gives the grid itself.
 */
export type GridSpec = LonLatSpec | CubeSpec;

/** What a grid does past the antimeridian of a planet: carry on round, or stop at the last column. */
export type EdgeRule = 'wrap' | 'clamp';

/** The four cells a place is read from, and how far it lies between them. */
export interface Located {
	/** The cells before and after the place along a row, on the row before it... */
	a: number;
	b: number;
	/** ...and on the row after it. */
	c: number;
	d: number;
	/** How far the place lies towards the cell after, along the row and across rows. */
	tx: number;
	ty: number;
}

export const newLocated = (): Located => ({ a: 0, b: 0, c: 0, d: 0, tx: 0, ty: 0 });

/**
 * A rectangle of rows, which blurs and distance sweeps run over. They depend
 * on rows for their speed, so they are handed rectangles whatever the grid.
 */
export interface Panel {
	width: number;
	height: number;
	/** Whether the first and last columns are neighbours. */
	wrapX?: boolean;
	/**
	 * Ground width of a cell in each row, in degrees of arc: a degree of
	 * longitude covers less ground the further it is from the equator. One
	 * number where every row is alike.
	 */
	cellWidth: number | Float64Array;
	cellHeight: number;
}

/** What of a panel a kernel needs that counts in cells. */
export type PanelShape = Pick<Panel, 'width' | 'height' | 'wrapX'>;

/**
 * How the cells of a field lie on the world: where they are, how much ground
 * they cover, which are neighbours and how far apart, and how to read between
 * them. Everything that walks or measures a field asks its grid.
 *
 * Cells are numbered in row-major order, as fields store them. Distances are
 * in degrees of arc, areas in km².
 */
export interface FieldGrid {
	readonly spec: GridSpec;
	readonly columns: number;
	readonly rows: number;
	readonly cellCount: number;
	/** The nominal size of a cell, in degrees of arc. */
	readonly cellSize: number;
	/** The whole grid's area, as parameters given in square degrees count it. */
	readonly squareDegrees: number;

	/** Longitude and latitude of a cell's centre. */
	lonLatOf(i: number, out: Position): Position;
	/** Ground area of a cell, km². */
	areaKm2(i: number): number;

	/**
	 * Where each direction code leads from a cell off every edge, as an offset
	 * to its number. A kernel asks `onEdge` once per cell, and adds the offset
	 * or calls `edgeNeighbour`: nothing is called per neighbour.
	 */
	readonly offsets: Int32Array;
	/** Whether a neighbour of the cell may not be at its offset. */
	onEdge(i: number): boolean;
	/** The cell a direction code leads to from any cell, or -1 off the grid. */
	edgeNeighbour(i: number, d: number): number;
	/** The same, or -1 for code 0: for one-off questions. */
	neighbour(i: number, d: number): number;
	/** Distances to the neighbours, by `9 * stepClass(i) + d`. */
	readonly steps: Float64Array;
	/** Which row of `steps` a cell takes. */
	stepClass(i: number): number;
	/** The distance to the neighbour a direction code leads to. */
	step(i: number, d: number): number;
	/** How far apart two cells are, counted in cells. */
	cellsApart(i: number, j: number): number;

	/** The cell holding a place, or -1 outside the grid. */
	cellAt(lon: number, lat: number): number;
	/** The cell holding a place given as shares of the world's width and height, held inside it. */
	cellAtShare(u: number, v: number): number;
	/** The cells to read a place from, and how far it lies between them. */
	locate(lon: number, lat: number, edge: EdgeRule, out: Located): Located;

	/**
	 * The four cells to read a cell's centre from on a field of half the
	 * resolution, one value to each 2 x 2 block of cells.
	 */
	locateInHalf(i: number, out: Located): Located;

	/** The rectangles a row kernel runs over, each with `margin` cells of its neighbours round it. */
	panels(margin: number): Panel[];
}

const bySpec = new WeakMap<GridSpec, FieldGrid>();
/** The last grids asked for, whatever object described them. Every zoomed window has its own. */
const byContent = new Map<string, FieldGrid>();
const GRIDS_KEPT = 32;

/** The grid `spec` describes, built once on each thread as long as it is in use. */
export function gridOf(spec: GridSpec): FieldGrid {
	let grid = bySpec.get(spec);
	if (grid) return grid;
	const key = contentOf(spec);
	grid = byContent.get(key);
	grid ??=
		spec.kind === 'cube'
			? new CubeSphereGrid(spec.size)
			: new LonLatGrid(spec.extent, spec.width, spec.height);
	// Asked for again, it moves to the end: the first is the one longest unused.
	byContent.delete(key);
	byContent.set(key, grid);
	if (byContent.size > GRIDS_KEPT) byContent.delete(byContent.keys().next().value!);
	bySpec.set(spec, grid);
	return grid;
}

/** What tells one grid from another, or an error naming a kind this build does not know. */
function contentOf(spec: GridSpec): string {
	if (spec.kind === 'cube') return `cube ${spec.size}`;
	if (spec.kind === 'lonlat') {
		const { width, height, extent } = spec;
		return `${width}x${height}/${extent.minX},${extent.minY},${extent.maxX},${extent.maxY}`;
	}
	throw new Error(`Unsupported grid "${String((spec as { kind: unknown }).kind)}"`);
}

/** The cube-sphere of a planet, with `size` cells along the side of each face. */
export function cubeSphereGrid(size: number): CubeSphereGrid {
	return gridOf({ kind: 'cube', size }) as CubeSphereGrid;
}

/** The longitude-latitude raster of a size over a world. */
export function lonLatGrid(extent: WorldExtent, width: number, height: number): LonLatGrid {
	return gridOf({ kind: 'lonlat', width, height, extent }) as LonLatGrid;
}

/** The grid of a field `width` by `height` over a world: such a shape only fits one. */
export function gridOfShape(extent: WorldExtent, width: number, height: number): FieldGrid {
	return height === 6 * width && onCubeSphere(extent)
		? cubeSphereGrid(width)
		: lonLatGrid(extent, width, height);
}

/** The raster of a kernel that walks parallels or draws rectangles of longitude and latitude. */
export function asLonLat(grid: FieldGrid): LonLatGrid {
	if (grid instanceof LonLatGrid) return grid;
	throw new Error(`Needs a longitude-latitude grid, not "${String(grid.spec.kind)}"`);
}

/** A raster's spec, for code that counts its columns and rows. */
export function rasterSpec(spec: GridSpec): LonLatSpec {
	if (spec.kind === 'lonlat') return spec;
	throw new Error(`Needs a longitude-latitude grid, not "${spec.kind}"`);
}

/** The panel of a grid that is a single one. A grid of several has its kernels run on each. */
export function onePanel(grid: FieldGrid): Panel {
	const panels = grid.panels(0);
	if (panels.length !== 1) throw new Error(`A grid of ${panels.length} panels, not one`);
	return panels[0]!;
}

/** Whether a neighbour of the cell is missing: the world ends there. */
export function atWorldEdge(grid: FieldGrid, i: number): boolean {
	if (grid instanceof CubeSphereGrid || !grid.onEdge(i)) return false;
	for (let d = 1; d <= 8; d++) if (grid.edgeNeighbour(i, d) < 0) return true;
	return false;
}

/** A cell's row and column, as ids name it. */
export function cellName(grid: FieldGrid, i: number): string {
	return `r${(i / grid.columns) | 0}c${i % grid.columns}`;
}

// Two ways to weigh the four cells, equal but for the last bit. Each reader
// keeps the one it always had, as worlds saved with it must come back the same.

/** Between the four cells: along each row first, then between the rows. */
export function readBetween(data: ArrayLike<number>, at: Located): number {
	const { tx, ty } = at;
	const top = data[at.a]! * (1 - tx) + data[at.b]! * tx;
	const bottom = data[at.c]! * (1 - tx) + data[at.d]! * tx;
	return top * (1 - ty) + bottom * ty;
}

/** The same as a sum of the four cells, each by its share. */
export function readWeighted(data: ArrayLike<number>, at: Located): number {
	const { tx, ty } = at;
	return (
		data[at.a]! * (1 - tx) * (1 - ty) +
		data[at.b]! * tx * (1 - ty) +
		data[at.c]! * (1 - tx) * ty +
		data[at.d]! * tx * ty
	);
}
