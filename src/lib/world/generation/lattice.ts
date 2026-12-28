import { SIDES } from '../fields/directions.js';
import { CubeSphereGrid } from '../fields/cubeSphere.js';
import { asLonLat } from '../fields/grid.js';
import type { FieldGrid } from '../fields/grid.js';
import type { Position } from '../geometry/geometry.js';
import { unitVector } from '../geometry/sphericalVoronoi.js';
import { arc } from './steps/plates.js';

/** Gaussians are drawn out to this many radii, and are zero beyond. */
export const CUTOFF = 2.5;

/**
 * For each cell of a map of plates (-1 for none), the first neighbour west,
 * east, north or south on another plate; -1 away from boundaries.
 */
export function acrossBoundary(grid: FieldGrid, plateAt: Int32Array): Int32Array {
	const { offsets } = grid;
	// Held here, as an import read in the loop costs more than the rest of it.
	const sides = SIDES;
	const across = new Int32Array(plateAt.length).fill(-1);
	for (let i = 0; i < plateAt.length; i++) {
		const plate = plateAt[i]!;
		if (plate < 0) continue;
		const edge = grid.onEdge(i);
		for (let k = 0; k < sides.length; k++) {
			const d = sides[k]!;
			const j = edge ? grid.edgeNeighbour(i, d) : i + offsets[d]!;
			if (j < 0 || plateAt[j]! < 0 || plateAt[j] === plate) continue;
			across[i] = j;
			break;
		}
	}
	return across;
}

/** A field's cells and the places they stand for. */
export class Lattice {
	/** Which splat last looked at each cell of a cube-sphere. */
	#seen: Int32Array | undefined;
	#splats = 0;

	constructor(readonly grid: FieldGrid) {}

	/** The cell a place falls in, or -1 outside a bounded world. */
	cellAt(lon: number, lat: number): number {
		const { grid } = this;
		return grid instanceof CubeSphereGrid
			? grid.cellAt(lon, lat)
			: asLonLat(grid).cellAtTurned(lon, lat);
	}

	/** Longitude and latitude of a cell's centre. */
	centre(cell: number): Position {
		return this.grid.lonLatOf(cell, [0, 0]);
	}

	/**
	 * Raises `field` to a Gaussian of `radius` degrees of arc and peak `peak`
	 * about `centre`, keeping whichever is higher: overlapping volcanoes do
	 * not stack. Zero beyond `CUTOFF` radii, and on any cell `keep` refuses.
	 */
	splat(
		field: Float32Array,
		centre: Position,
		radius: number,
		peak: number,
		keep?: (cell: number) => boolean
	): void {
		if (!(radius > 0) || !(peak > 0)) return;
		if (this.grid instanceof CubeSphereGrid) {
			this.#spread(this.grid, field, centre, radius, peak, keep);
			return;
		}
		const grid = asLonLat(this.grid);
		const [lon, lat] = centre;
		const { columns, rows, wrapX, cellHeight, columnDegrees } = grid;
		const { minX, minY } = grid.extent;
		const reach = CUTOFF * radius;
		const place: Position = [0, 0];
		const rowFrom = Math.max(0, Math.floor((lat - reach - minY) / cellHeight));
		const rowTo = Math.min(rows - 1, Math.floor((lat + reach - minY) / cellHeight));
		for (let row = rowFrom; row <= rowTo; row++) {
			const y = grid.lonLatByCells(row * columns, place)[1];
			const lonReach = Math.min(reach / Math.max(Math.cos((y * Math.PI) / 180), 0.02), 180);
			let colFrom = Math.floor((lon - lonReach - minX) / columnDegrees);
			let colTo = Math.floor((lon + lonReach - minX) / columnDegrees);
			if (!wrapX) {
				colFrom = Math.max(0, colFrom);
				colTo = Math.min(columns - 1, colTo);
			} else if (colTo - colFrom >= columns) {
				colFrom = 0;
				colTo = columns - 1;
			}
			for (let c = colFrom; c <= colTo; c++) {
				const i = row * columns + grid.column(c);
				const d = arc(lon, lat, grid.lonLatByCells(i, place)[0], y);
				if (d > reach) continue;
				const value = peak * Math.exp(-((d / radius) ** 2));
				if (value > field[i]! && (!keep || keep(i))) field[i] = value;
			}
		}
	}

	/** The same on a cube-sphere: from the cell at the centre outwards, neighbour by neighbour. */
	#spread(
		grid: CubeSphereGrid,
		field: Float32Array,
		[lon, lat]: Position,
		radius: number,
		peak: number,
		keep?: (cell: number) => boolean
	): void {
		const seen = (this.#seen ??= new Int32Array(grid.cellCount));
		const splat = ++this.#splats;
		const [x, y, z] = unitVector(lon, lat);
		const directions = grid.directions();
		const start = grid.cellAt(lon, lat);
		const front = [start];
		seen[start] = splat;
		for (let k = 0; k < front.length; k++) {
			const i = front[k]!;
			const dx = directions[3 * i]! - x;
			const dy = directions[3 * i + 1]! - y;
			const dz = directions[3 * i + 2]! - z;
			const chord = Math.sqrt(dx * dx + dy * dy + dz * dz);
			const d = (2 * Math.asin(Math.min(1, chord / 2)) * 180) / Math.PI;
			// From the cell the centre lies in, its neighbours are looked at in any case.
			if (d <= CUTOFF * radius) {
				const value = peak * Math.exp(-((d / radius) ** 2));
				if (value > field[i]! && (!keep || keep(i))) field[i] = value;
			} else if (i !== start) continue;
			for (let step = 1; step <= 8; step++) {
				const j = grid.neighbour(i, step);
				if (j < 0 || seen[j] === splat) continue;
				seen[j] = splat;
				front.push(j);
			}
		}
	}
}
