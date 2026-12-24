import type { WorldExtent } from '../model/types.js';
import { gridOf, newLocated, readWeighted } from './grid.js';
import type { FieldGrid, GridSpec } from './grid.js';

/**
 * Continuous data lives in typed grids, never in graphs.
 *
 * No field is produced during milestone A; the representation is defined now so
 * that the store, serialization format and future worker boundary already have
 * a stable shape (plain numbers + TypedArrays, ready for a Rust/WASM swap).
 */
export interface ScalarFieldInit {
	width: number;
	height: number;
	extent: WorldExtent;
	data?: Float32Array;
	/** The grid it lies on: a longitude-latitude raster over its extent unless told otherwise. */
	grid?: GridSpec;
}

const at = newLocated();

export class ScalarField {
	readonly width: number;
	readonly height: number;
	readonly extent: WorldExtent;
	readonly data: Float32Array;
	/** How its cells lie on the world. */
	readonly grid: FieldGrid;

	constructor(init: ScalarFieldInit) {
		this.width = init.width;
		this.height = init.height;
		this.extent = init.extent;
		this.data = init.data ?? new Float32Array(init.width * init.height);
		if (this.data.length !== this.width * this.height) {
			throw new Error(
				`ScalarField data length ${this.data.length} does not match ${this.width}x${this.height}`
			);
		}
		const { width, height, extent } = this;
		this.grid = gridOf(init.grid ?? { kind: 'lonlat', width, height, extent });
		if (this.grid.columns !== width || this.grid.rows !== height) {
			throw new Error(
				`ScalarField of ${width}x${height} does not match its ${this.grid.columns}x${this.grid.rows} grid`
			);
		}
	}

	get(row: number, col: number): number {
		const r = Math.min(Math.max(row, 0), this.height - 1);
		const c = Math.min(Math.max(col, 0), this.width - 1);
		return this.data[r * this.width + c]!;
	}

	set(row: number, col: number, value: number): void {
		if (row < 0 || row >= this.height || col < 0 || col >= this.width) return;
		this.data[row * this.width + col] = value;
	}

	/**
	 * Nearest-neighbour sample in normalized [0,1] extent space.
	 *
	 * Samples sit at cell centres, matching how every generation stage writes
	 * them: cell (row, col) covers [col/width, (col+1)/width) and is sampled at
	 * its middle. Treating them as corner values instead would shift every field
	 * by half a cell against the geometry drawn over it.
	 */
	sampleNormalized(u: number, v: number): number {
		return this.data[this.grid.cellAtShare(u, v)]!;
	}

	/** The value of the cell holding a place, or of the nearest one to a place outside: for categories. */
	sampleNearest(x: number, y: number): number {
		const { minX, minY, maxX, maxY } = this.extent;
		return this.sampleNormalized((x - minX) / (maxX - minX), (y - minY) / (maxY - minY));
	}

	/**
	 * Bilinear sample in world coordinates, on the same cell-centre grid. Held
	 * at a planet's antimeridian rather than read across it.
	 */
	sample(x: number, y: number): number {
		return readWeighted(this.data, this.grid.locate(x, y, 'clamp', at));
	}

	minMax(): [number, number] {
		let min = Infinity;
		let max = -Infinity;
		for (let i = 0; i < this.data.length; i++) {
			const v = this.data[i]!;
			if (v < min) min = v;
			if (v > max) max = v;
		}
		return [min, max];
	}
}
