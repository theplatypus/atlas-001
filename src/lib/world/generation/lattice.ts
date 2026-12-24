import { SIDES } from '../fields/directions.js';
import type { LonLatGrid } from '../fields/lonLatGrid.js';
import type { Position } from '../geometry/geometry.js';
import { arc } from './steps/plates.js';

/** Gaussians are drawn out to this many radii, and are zero beyond. */
export const CUTOFF = 2.5;

/** A field's cells and the places they stand for. */
export class Lattice {
	constructor(readonly grid: LonLatGrid) {}

	/** The cell a place falls in, or -1 outside a bounded world. */
	cellAt(lon: number, lat: number): number {
		return this.grid.cellAtTurned(lon, lat);
	}

	/** Longitude and latitude of a cell's centre. */
	centre(cell: number): Position {
		return this.grid.lonLatOf(cell, [0, 0]);
	}

	/** The four neighbours of a cell, -1 past a bounded edge. */
	neighbours(i: number): number[] {
		return SIDES.map((d) => this.grid.neighbour(i, d));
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
		const [lon, lat] = centre;
		const { columns, rows, wrapX, cellHeight, columnDegrees } = this.grid;
		const { minX, minY } = this.grid.extent;
		const reach = CUTOFF * radius;
		const place: Position = [0, 0];
		const rowFrom = Math.max(0, Math.floor((lat - reach - minY) / cellHeight));
		const rowTo = Math.min(rows - 1, Math.floor((lat + reach - minY) / cellHeight));
		for (let row = rowFrom; row <= rowTo; row++) {
			const y = this.grid.lonLatByCells(row * columns, place)[1];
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
				const i = row * columns + this.grid.column(c);
				const d = arc(lon, lat, this.grid.lonLatByCells(i, place)[0], y);
				if (d > reach) continue;
				const value = peak * Math.exp(-((d / radius) ** 2));
				if (value > field[i]! && (!keep || keep(i))) field[i] = value;
			}
		}
	}
}
