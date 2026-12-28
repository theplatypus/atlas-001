import type { WorldExtent } from '../model/types.js';
import type { CubeSphereGrid } from './cubeSphere.js';
import { lonLatGrid, newLocated } from './grid.js';
import type { FieldGrid } from './grid.js';
import type { LonLatGrid } from './lonLatGrid.js';

/**
 * Between a planet's cube-sphere and a longitude-latitude raster, for kernels
 * that need parallels.
 */

/**
 * How a field is read between cells: quantities smoothly, and whole numbers
 * that name things, such as regions or biomes, from the nearest cell.
 */
export type Reading = 'smooth' | 'nearest';

const WHOLE: WorldExtent = { minX: -180, minY: -90, maxX: 180, maxY: 90 };

/** The raster as fine as a cube-sphere at the equator, from pole to pole. */
export function rasterOver(cube: CubeSphereGrid): LonLatGrid {
	return lonLatGrid(WHOLE, 4 * cube.size, 2 * cube.size);
}

/** Where every cell of one grid is read on another. */
interface Reads {
	/** Four cells each, and the place between them. */
	cells: Int32Array;
	shares: Float32Array;
	nearest: Int32Array;
}

const kept = new WeakMap<FieldGrid, WeakMap<FieldGrid, Reads>>();

/** Found once per pair of grids: a place costs more to find than to read. */
function readsOf(from: FieldGrid, to: FieldGrid): Reads {
	let byTarget = kept.get(from);
	if (!byTarget) kept.set(from, (byTarget = new WeakMap()));
	let reads = byTarget.get(to);
	if (reads) return reads;
	const count = to.cellCount;
	reads = {
		cells: new Int32Array(4 * count),
		shares: new Float32Array(2 * count),
		nearest: new Int32Array(count)
	};
	const { cells, shares, nearest } = reads;
	const at = newLocated();
	const place: [number, number] = [0, 0];
	for (let i = 0; i < count; i++) {
		to.lonLatOf(i, place);
		const { a, b, c, d, tx, ty } = from.locate(place[0], place[1], 'wrap', at);
		cells[4 * i] = a;
		cells[4 * i + 1] = b;
		cells[4 * i + 2] = c;
		cells[4 * i + 3] = d;
		shares[2 * i] = tx;
		shares[2 * i + 1] = ty;
		// Away from the sides of a face or a raster, it is the one of the four
		// whose quarter the place lies in.
		nearest[i] =
			b === a + 1 && c === a + from.columns && d === c + 1
				? a + (tx >= 0.5 ? 1 : 0) + (ty >= 0.5 ? from.columns : 0)
				: from.cellAt(place[0], place[1]);
	}
	byTarget.set(to, reads);
	return reads;
}

/** A planet's field read at the cells of another grid of the whole planet. */
export function convert(
	data: ArrayLike<number>,
	from: FieldGrid,
	to: FieldGrid,
	reading: Reading
): Float32Array {
	const { cells, shares, nearest } = readsOf(from, to);
	const out = new Float32Array(to.cellCount);
	if (reading === 'nearest') {
		for (let i = 0; i < out.length; i++) out[i] = data[nearest[i]!]!;
		return out;
	}
	for (let i = 0; i < out.length; i++) {
		const tx = shares[2 * i]!;
		const ty = shares[2 * i + 1]!;
		const k = 4 * i;
		const before = data[cells[k]!]! * (1 - tx) + data[cells[k + 1]!]! * tx;
		const after = data[cells[k + 2]!]! * (1 - tx) + data[cells[k + 3]!]! * tx;
		out[i] = before * (1 - ty) + after * ty;
	}
	return out;
}

/**
 * Reads a planet's fields at the cells of another grid, each from those of the
 * four cells about it that are of its own kind: land from land and sea from
 * sea, so what changes at a coast changes there still. A cell with none of its
 * kind about it reads all four.
 */
export function readAlike(
	fromLand: Float32Array,
	from: FieldGrid,
	toLand: Float32Array,
	to: FieldGrid,
	fields: readonly Float32Array[]
): Float32Array[] {
	const { cells, shares } = readsOf(from, to);
	const count = to.cellCount;
	const out = fields.map(() => new Float32Array(count));
	for (let i = 0; i < count; i++) {
		const tx = shares[2 * i]!;
		const ty = shares[2 * i + 1]!;
		const a = cells[4 * i]!;
		const b = cells[4 * i + 1]!;
		const c = cells[4 * i + 2]!;
		const d = cells[4 * i + 3]!;
		let shareA = (1 - tx) * (1 - ty);
		let shareB = tx * (1 - ty);
		let shareC = (1 - tx) * ty;
		let shareD = tx * ty;
		// The share of each of the four, and what is left of it: none of the other kind.
		const land = toLand[i]! >= 0.5;
		const alikeA = fromLand[a]! >= 0.5 === land ? shareA : 0;
		const alikeB = fromLand[b]! >= 0.5 === land ? shareB : 0;
		const alikeC = fromLand[c]! >= 0.5 === land ? shareC : 0;
		const alikeD = fromLand[d]! >= 0.5 === land ? shareD : 0;
		const total = alikeA + alikeB + alikeC + alikeD;
		if (total >= 1e-6) {
			shareA = Math.fround(alikeA / total);
			shareB = Math.fround(alikeB / total);
			shareC = Math.fround(alikeC / total);
			shareD = Math.fround(alikeD / total);
		} else {
			shareA = Math.fround(shareA);
			shareB = Math.fround(shareB);
			shareC = Math.fround(shareC);
			shareD = Math.fround(shareD);
		}
		for (let n = 0; n < fields.length; n++) {
			const data = fields[n]!;
			out[n]![i] = data[a]! * shareA + data[b]! * shareB + data[c]! * shareC + data[d]! * shareD;
		}
	}
	return out;
}
