import type { WorldExtent } from '../model/types.js';
import { CubeSphereGrid } from '../fields/cubeSphere.js';
import { asLonLat, gridOf } from '../fields/grid.js';
import { LonLatGrid } from '../fields/lonLatGrid.js';
import type { Position } from '../geometry/geometry.js';
import { createSurfaceNoise } from '../generation/surfaceNoise.js';
import { rngFromString } from '../generation/rng.js';
import { sampleBicubic } from './bicubic.js';
import { cellOn, spotOn } from './onCube.js';
import type { DetailLake, DetailLakes } from './snapshot.js';

/**
 * The shore's own detail: octaves from a base wavelength of so many stored
 * cells, each half as long and half as strong as the one before. All of them
 * together stay under the lake indicator's 1, so no stored cell's centre ever
 * changes sides.
 */
const SHORE_WAVELENGTH_CELLS = 1.5;
const SHORE_AMPLITUDE = 0.3;
/** Share of its weight an octave has at the first level that adds it. */
const NEW_OCTAVE_SHARE = 0.5;
/**
 * The steepest the lake potential can rise, per stored cell: the interpolated
 * indicator, and each octave of the shore. A potential of p is then at least
 * `p` over this many cells from the shore, whatever its slope there.
 */
const INDICATOR_SLOPE = 4;
const OCTAVE_SLOPE = 1;
/** How far the ground beside a lake is held above its water, metres, and how fast it may then fall. */
const BANK_METRES = 200;
const BANK_GRADE = 0.05;
/** The shore lies within this many cells of the stored lake cells' edges. */
const SHORE_OVERHANG = 0.5;
/** Cells from a lake within which its banks are held up. */
const REACH = 2;
const METRES_PER_DEGREE = 111_195;

export interface Lakes {
	/**
	 * The lakes' potential: positive in a lake, negative outside, 0 along the
	 * shore. The stored lake cells smoothly interpolated, plus the shore's own
	 * detail up to a level.
	 */
	potential(x: number, y: number, level: number): number;
	/** The lake of the nearest stored lake cell, when one lies next to the place. */
	nearest(x: number, y: number): DetailLake | undefined;
	/** The lake a place on land is in at a level. */
	at(x: number, y: number, level: number): DetailLake | undefined;
	/**
	 * Ground on land made to agree with the lakes at a level: at least 1 m
	 * under water inside one, at least 1 m above it for 200 m around, and no
	 * lower beyond than a gentle fall from there.
	 */
	hold(x: number, y: number, level: number, elevation: number): number;
	/** Whether a place is within a couple of cells of a lake: everywhere else, none of the above applies. */
	close(x: number, y: number): boolean;
}

/** The lakes at every level of detail, from the stored lake cells. */
export function createLakes(
	lakes: DetailLakes | undefined,
	seed: string,
	extent: WorldExtent
): Lakes | undefined {
	if (!lakes || lakes.list.length === 0) return undefined;
	const { field, list } = lakes;
	const { data } = field;
	const grid = gridOf(field.grid);
	const byIndex = new Map(list.map((lake) => [lake.index, lake]));
	// 1 in a lake, -1 outside; and the cells within reach of one.
	const inside = { ...field, data: new Float32Array(grid.cellCount).fill(-1) };
	const reached = new Uint8Array(grid.cellCount);
	const reachFrom = (i: number, steps: number): void => {
		reached[i] = 1;
		if (steps === 0) return;
		for (let d = 1; d <= 8; d++) {
			const j = grid.neighbour(i, d);
			if (j >= 0) reachFrom(j, steps - 1);
		}
	};
	for (let i = 0; i < data.length; i++) {
		if (!(data[i]! > 0)) continue;
		inside.data[i] = 1;
		reachFrom(i, REACH);
	}
	const noise = createSurfaceNoise(rngFromString(`${seed}::lakes::shore`), extent);
	const base = 1 / (SHORE_WAVELENGTH_CELLS * grid.cellSize);
	const octaves: [Float64Array, Float64Array][] = [];
	const octavesAt = (level: number) => {
		let made = octaves[level];
		if (!made) {
			const frequencies = new Float64Array(level);
			const weights = new Float64Array(level);
			for (let k = 0; k < level; k++) {
				frequencies[k] = base * 2 ** k;
				weights[k] = (SHORE_AMPLITUDE / 2 ** k) * (k === level - 1 ? NEW_OCTAVE_SHARE : 1);
			}
			made = octaves[level] = [frequencies, weights];
		}
		return made;
	};

	const cells = grid instanceof CubeSphereGrid ? cellsOnCube(grid) : cellsOnMap(asLonLat(grid));
	const close = (x: number, y: number): boolean => reached[cells.at(x, y)] === 1;

	const potential = (x: number, y: number, level: number): number => {
		if (!close(x, y)) return -1;
		const value = sampleBicubic(inside, x, y);
		if (level <= 0) return value;
		const [frequencies, weights] = octavesAt(level);
		return value + noise.rawSum(x, y, frequencies, weights);
	};

	/** The lake cell nearest a place, within `reach` cells: its lake, and the metres to its edge. */
	const found = { lake: undefined as DetailLake | undefined, metres: Infinity };
	const search = (x: number, y: number, reach: number): typeof found => {
		found.lake = undefined;
		found.metres = Infinity;
		cells.from(x, y);
		const { u, v, metresX, metresY } = cells;
		const c0 = Math.floor(u);
		const r0 = Math.floor(v);
		let nearest = Infinity;
		for (let r = r0 - reach; r <= r0 + reach; r++) {
			for (let c = c0 - reach; c <= c0 + reach; c++) {
				const i = cells.cell(c, r);
				if (i < 0) continue;
				const id = data[i]!;
				if (!(id > 0)) continue;
				const toCentre = Math.hypot(u - c - 0.5, v - r - 0.5);
				if (toCentre < nearest) {
					nearest = toCentre;
					found.lake = byIndex.get(Math.round(id) - 1);
				}
				const dx = Math.max(0, c - u, u - c - 1) * metresX;
				const dy = Math.max(0, r - v, v - r - 1) * metresY;
				found.metres = Math.min(found.metres, Math.hypot(dx, dy));
			}
		}
		return found;
	};

	return {
		potential,
		close,
		nearest: (x, y) => (close(x, y) ? search(x, y, 1).lake : undefined),
		at: (x, y, level) => (potential(x, y, level) > 0 ? search(x, y, 1).lake : undefined),
		hold(x, y, level, elevation) {
			if (!close(x, y)) return elevation;
			const p = potential(x, y, level);
			if (p > 0) {
				const { lake } = search(x, y, 1);
				return lake ? Math.min(elevation, lake.level - 1) : elevation;
			}
			const { lake, metres } = search(x, y, REACH);
			if (!lake) return elevation;
			const size = Math.min(cells.metresX, cells.metresY);
			// The least the shore can be away: by the potential, close to it, and
			// by the stored cells, further out where the potential levels off.
			const away = Math.max(
				(-p / (INDICATOR_SLOPE + OCTAVE_SLOPE * level)) * size,
				metres - SHORE_OVERHANG * size
			);
			const bank = lake.level + 1 - BANK_GRADE * Math.max(0, away - BANK_METRES);
			return Math.max(elevation, bank);
		}
	};
}

/** The cells round a place: by column and row, in a frame `from` sets there. */
interface CellsAround {
	/** The cell a place is in, or -1. */
	at(x: number, y: number): number;
	/** Sets the frame of a place: its columns and rows, and how large a cell is there. */
	from(x: number, y: number): void;
	u: number;
	v: number;
	metresX: number;
	metresY: number;
	/** The cell at a column and row of that frame, or -1. */
	cell(column: number, row: number): number;
}

function cellsOnMap(grid: LonLatGrid): CellsAround {
	const { extent, columns, rows, columnDegrees: cellX, cellHeight: cellY } = grid;
	const contains = (x: number, y: number) =>
		(grid.wrapX || (x >= extent.minX && x <= extent.maxX)) && y >= extent.minY && y <= extent.maxY;
	return {
		at: (x, y) => (contains(x, y) ? grid.cellAtByCells(x, y) : -1),
		from(x, y) {
			this.u = (x - extent.minX) / cellX;
			this.v = (y - extent.minY) / cellY;
			this.metresX = cellX * METRES_PER_DEGREE * Math.cos((y * Math.PI) / 180);
		},
		u: 0,
		v: 0,
		metresX: 0,
		metresY: cellY * METRES_PER_DEGREE,
		cell(column, row) {
			if (row < 0 || row >= rows) return -1;
			const c = grid.column(column);
			return c < 0 ? -1 : row * columns + c;
		}
	};
}

/** In the frame of the face a place lies on, which runs on into the next one's cells. */
function cellsOnCube(grid: CubeSphereGrid): CellsAround {
	const widths: Position = [0, 0];
	let face = 0;
	return {
		at: (x, y) => cellOn(grid, x, y),
		from(x, y) {
			[face, this.u, this.v] = spotOn(grid, x, y);
			grid.cellWidths(this.u, this.v, widths);
			this.metresX = widths[0] * METRES_PER_DEGREE;
			this.metresY = widths[1] * METRES_PER_DEGREE;
		},
		u: 0,
		v: 0,
		metresX: 0,
		metresY: 0,
		cell: (column, row) => grid.cellBeside(face, column, row)
	};
}
