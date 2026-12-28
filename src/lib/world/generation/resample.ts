import { convert } from '../fields/adapters.js';
import { CubeSphereGrid } from '../fields/cubeSphere.js';
import { asLonLat, newLocated } from '../fields/grid.js';
import type { FieldGrid } from '../fields/grid.js';

/** Nearest-neighbour resample of a field onto another grid over the same extent. */
export function resampleNearest(data: Float32Array, from: FieldGrid, to: FieldGrid): Float32Array {
	if (from.columns === to.columns && from.rows === to.rows) return data;
	if (to instanceof CubeSphereGrid) return convert(data, from, to, 'nearest');
	const { columns, rows } = asLonLat(to);
	const out = new Float32Array(to.cellCount);
	for (let row = 0; row < rows; row++) {
		const v = (row + 0.5) / rows;
		for (let col = 0; col < columns; col++) {
			out[row * columns + col] = data[from.cellAtShare((col + 0.5) / columns, v)]!;
		}
	}
	return out;
}

/**
 * Bilinear resample onto another grid over the same extent: for smooth fields,
 * where nearest-neighbour would put steps into whatever is built from them.
 */
export function resampleBilinear(data: Float32Array, from: FieldGrid, to: FieldGrid): Float32Array {
	if (from.columns === to.columns && from.rows === to.rows) return data;
	if (to instanceof CubeSphereGrid) return convert(data, from, to, 'smooth');
	const source = asLonLat(from);
	const { columns, rows } = asLonLat(to);
	const at = newLocated();
	// Between two rasters, the columns read are the same in every row.
	const west = new Int32Array(columns);
	const east = new Int32Array(columns);
	const share = new Float64Array(columns);
	for (let col = 0; col < columns; col++) {
		source.locateShare((col + 0.5) / columns, 0, at);
		west[col] = at.a;
		east[col] = at.b;
		share[col] = at.tx;
	}
	const out = new Float32Array(to.cellCount);
	for (let row = 0; row < rows; row++) {
		const { a: r0, c: r1, ty } = source.locateShare(0, (row + 0.5) / rows, at);
		for (let col = 0; col < columns; col++) {
			const c0 = west[col]!;
			const c1 = east[col]!;
			const tx = share[col]!;
			const top = data[r0 + c0]! * (1 - tx) + data[r0 + c1]! * tx;
			const bottom = data[r1 + c0]! * (1 - tx) + data[r1 + c1]! * tx;
			out[row * columns + col] = top * (1 - ty) + bottom * ty;
		}
	}
	return out;
}
