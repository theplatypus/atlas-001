import type { WorldExtent } from '../model/types.js';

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
}

export class ScalarField {
	readonly width: number;
	readonly height: number;
	readonly extent: WorldExtent;
	readonly data: Float32Array;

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
		const col = Math.min(Math.max(Math.floor(u * this.width), 0), this.width - 1);
		const row = Math.min(Math.max(Math.floor(v * this.height), 0), this.height - 1);
		return this.get(row, col);
	}

	/** Bilinear sample in world coordinates, on the same cell-centre grid. */
	sample(x: number, y: number): number {
		const { minX, minY, maxX, maxY } = this.extent;
		const u = (x - minX) / (maxX - minX || 1);
		const v = (y - minY) / (maxY - minY || 1);
		const fx = Math.min(Math.max(u * this.width - 0.5, 0), this.width - 1);
		const fy = Math.min(Math.max(v * this.height - 0.5, 0), this.height - 1);
		const x0 = Math.floor(fx);
		const y0 = Math.floor(fy);
		const tx = fx - x0;
		const ty = fy - y0;
		const a = this.get(y0, x0);
		const b = this.get(y0, x0 + 1);
		const c = this.get(y0 + 1, x0);
		const d = this.get(y0 + 1, x0 + 1);
		return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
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
