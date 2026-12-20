import type { Position } from '../geometry/geometry.js';
import type { WorldExtent } from '../model/types.js';
import { extentHeight, extentWidth, spansGlobe } from '../model/types.js';
import { arc } from './steps/plates.js';

/** Gaussians are drawn out to this many radii, and are zero beyond. */
export const CUTOFF = 2.5;

/** A field's cells and the places they stand for. */
export class Lattice {
	private readonly wrapX: boolean;
	private readonly spanX: number;
	private readonly spanY: number;

	constructor(
		private readonly extent: WorldExtent,
		readonly width: number,
		readonly height: number
	) {
		this.wrapX = spansGlobe(extent);
		this.spanX = extentWidth(extent);
		this.spanY = extentHeight(extent);
	}

	/** The cell a place falls in, or -1 outside a bounded world. */
	cellAt(lon: number, lat: number): number {
		let x = lon;
		if (this.wrapX) {
			x = ((((lon - this.extent.minX) % this.spanX) + this.spanX) % this.spanX) + this.extent.minX;
		}
		const col = Math.floor(((x - this.extent.minX) / this.spanX) * this.width);
		const row = Math.floor(((lat - this.extent.minY) / this.spanY) * this.height);
		if (col < 0 || col >= this.width || row < 0 || row >= this.height) return -1;
		return row * this.width + col;
	}

	/** Longitude and latitude of a cell's centre. */
	centre(cell: number): Position {
		const col = cell % this.width;
		const row = Math.floor(cell / this.width);
		return [
			this.extent.minX + ((col + 0.5) / this.width) * this.spanX,
			this.extent.minY + ((row + 0.5) / this.height) * this.spanY
		];
	}

	/** The four neighbours of a cell, -1 past a bounded edge. */
	neighbours(i: number): [number, number, number, number] {
		const col = i % this.width;
		const row = Math.floor(i / this.width);
		const w = this.width;
		return [
			col > 0 ? i - 1 : this.wrapX ? i + w - 1 : -1,
			col < w - 1 ? i + 1 : this.wrapX ? i - w + 1 : -1,
			row > 0 ? i - w : -1,
			row < this.height - 1 ? i + w : -1
		];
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
		const reach = CUTOFF * radius;
		const rowHeight = this.spanY / this.height;
		const colWidth = this.spanX / this.width;
		const rowFrom = Math.max(0, Math.floor((lat - reach - this.extent.minY) / rowHeight));
		const rowTo = Math.min(
			this.height - 1,
			Math.floor((lat + reach - this.extent.minY) / rowHeight)
		);
		for (let row = rowFrom; row <= rowTo; row++) {
			const y = this.extent.minY + (row + 0.5) * rowHeight;
			const lonReach = Math.min(reach / Math.max(Math.cos((y * Math.PI) / 180), 0.02), 180);
			let colFrom = Math.floor((lon - lonReach - this.extent.minX) / colWidth);
			let colTo = Math.floor((lon + lonReach - this.extent.minX) / colWidth);
			if (!this.wrapX) {
				colFrom = Math.max(0, colFrom);
				colTo = Math.min(this.width - 1, colTo);
			} else if (colTo - colFrom >= this.width) {
				colFrom = 0;
				colTo = this.width - 1;
			}
			for (let c = colFrom; c <= colTo; c++) {
				const col = this.wrapX ? ((c % this.width) + this.width) % this.width : c;
				const x = this.extent.minX + (col + 0.5) * colWidth;
				const d = arc(lon, lat, x, y);
				if (d > reach) continue;
				const value = peak * Math.exp(-((d / radius) ** 2));
				const i = row * this.width + col;
				if (value > field[i]! && (!keep || keep(i))) field[i] = value;
			}
		}
	}
}
