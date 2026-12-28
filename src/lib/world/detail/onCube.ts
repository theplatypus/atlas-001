import { CubeSphereGrid } from '../fields/cubeSphere.js';
import { gridOf } from '../fields/grid.js';
import type { Position } from '../geometry/geometry.js';
import type { DetailField } from './snapshot.js';

/**
 * Smooth reads of a planet's fields between the cells of its cube-sphere.
 *
 * A place is read from the 4 x 4 cells round it in its face's own rows and
 * columns, which run on past the face's sides over a margin of the next faces'
 * cells. The margin is read between those cells, so two faces do not agree to
 * the last metre at their shared side: within half a cell of it both are read,
 * and one gives way to the other smoothly. At a cell's centre only its own
 * face counts, and its stored value comes back.
 */

const RADIANS = Math.PI / 180;
/** Cells of the next faces round each: what a 4 x 4 read half a cell past a side reaches. */
const MARGIN = 2;

/** Writes the weights of the four samples round a point a fraction t past the second. */
export type Weights = (t: number, out: Float64Array) => void;

// Everything a map tile reads at a sample, it reads at the same place: what is
// worked out from the place is kept until another is asked for.
let lon = NaN;
let lat = NaN;
let across = 0;
const direction: [number, number, number] = [0, 0, 0];

/** The unit vector to a place. It is reused: read it before asking for another. */
export function directionAt(x: number, y: number): readonly [number, number, number] {
	if (x === lon && y === lat) return direction;
	if (y !== lat) {
		lat = y;
		across = Math.cos(y * RADIANS);
		direction[2] = Math.sin(y * RADIANS);
	}
	lon = x;
	const lambda = x * RADIANS;
	direction[0] = across * Math.cos(lambda);
	direction[1] = across * Math.sin(lambda);
	return direction;
}

/** A place on the faces of a grid, for the last place asked for. */
let spotGrid: CubeSphereGrid | undefined;
let spotLon = NaN;
let spotLat = NaN;
const spot: [number, number, number] = [0, 0, 0];

function locate(grid: CubeSphereGrid, x: number, y: number): void {
	if (grid === spotGrid && x === spotLon && y === spotLat) return;
	const [dx, dy, dz] = directionAt(x, y);
	grid.placeOf(dx, dy, dz, spot);
	spotGrid = grid;
	spotLon = x;
	spotLat = y;
	facesNear = -1;
}

/** The face a place lies on, and its columns and rows from the face's corner. Reused, as `directionAt`. */
export function spotOn(
	grid: CubeSphereGrid,
	x: number,
	y: number
): readonly [face: number, columns: number, rows: number] {
	locate(grid, x, y);
	return spot;
}

/** The cell a place lies in. */
export function cellOn(grid: CubeSphereGrid, x: number, y: number): number {
	locate(grid, x, y);
	const { size } = grid;
	const column = Math.min(size - 1, Math.floor(spot[1]));
	return (spot[0] * size + Math.min(size - 1, Math.floor(spot[2]))) * size + column;
}

/** The faces read at a place near a side, with their shares and the place on each; -1 until worked out. */
let facesNear = -1;
const faces = new Int32Array(3);
const shares = new Float64Array(3);
const places = new Float64Array(6);
const onPlane: Position = [0, 0];

function gatherFaces(grid: CubeSphereGrid): void {
	const { size } = grid;
	const [own, cols, rows] = spot;
	facesNear = 0;
	let sum = 0;
	const add = (face: number, c: number, r: number): void => {
		const inside = Math.min(c, size - c, r, size - r);
		if (inside <= -0.5 || facesNear === 3) return;
		const t = Math.min(1, inside + 0.5);
		const share = t * t * (3 - 2 * t);
		faces[facesNear] = face;
		shares[facesNear] = share;
		places[2 * facesNear] = c;
		places[2 * facesNear + 1] = r;
		facesNear++;
		sum += share;
	};
	add(own, cols, rows);
	if (Math.min(cols, size - cols, rows, size - rows) < 0.5) {
		const [x, y, z] = directionAt(spotLon, spotLat);
		for (let face = 0; face < 6; face++) {
			if (face !== own && grid.placeOn(face, x, y, z, onPlane)) add(face, onPlane[0], onPlane[1]);
		}
	}
	for (let k = 0; k < facesNear; k++) shares[k]! /= sum;
}

/** Each field's faces with their margins, made when a place near a side is first read. */
const padded = new WeakMap<Float32Array, (Float32Array | undefined)[]>();

function paddedFace(grid: CubeSphereGrid, data: Float32Array, face: number): Float32Array {
	let made = padded.get(data);
	if (!made) padded.set(data, (made = []));
	return (made[face] ??= grid.pad(data, grid.panels(MARGIN)[face]!) as Float32Array);
}

const wx = new Float64Array(4);
const wy = new Float64Array(4);

/** Reads fields of one cube-sphere at a place, each from its 4 x 4 cells there, into `out`. */
export function sampleOnCube(
	fields: readonly DetailField[],
	x: number,
	y: number,
	weights: Weights,
	out: Float64Array
): void {
	const grid = gridOf(fields[0]!.grid) as CubeSphereGrid;
	locate(grid, x, y);
	const { size } = grid;
	const col = Math.floor(spot[1] - 0.5);
	const row = Math.floor(spot[2] - 0.5);
	if (col >= 1 && row >= 1 && col < size - 2 && row < size - 2) {
		weights(spot[1] - 0.5 - col, wx);
		weights(spot[2] - 0.5 - row, wy);
		const first = (spot[0] * size + row - 1) * size + col - 1;
		for (let f = 0; f < fields.length; f++) out[f] = sum4x4(fields[f]!.data, first, size);
		return;
	}
	if (facesNear < 0) gatherFaces(grid);
	const width = size + 2 * MARGIN;
	for (let f = 0; f < fields.length; f++) out[f] = 0;
	for (let k = 0; k < facesNear; k++) {
		const u = places[2 * k]! - 0.5;
		const v = places[2 * k + 1]! - 0.5;
		const c = Math.min(size - 1, Math.floor(u));
		const r = Math.min(size - 1, Math.floor(v));
		weights(u - c, wx);
		weights(v - r, wy);
		const first = (r + MARGIN - 1) * width + c + MARGIN - 1;
		for (let f = 0; f < fields.length; f++) {
			const data = paddedFace(grid, fields[f]!.data, faces[k]!);
			out[f]! += shares[k]! * sum4x4(data, first, width);
		}
	}
}

/** The 4 x 4 cells from `first` on, weighed by `wx` and `wy`. */
function sum4x4(data: Float32Array, first: number, width: number): number {
	let sum = 0;
	for (let b = 0; b < 4; b++) {
		const i = first + b * width;
		sum +=
			wy[b]! *
			(wx[0]! * data[i]! + wx[1]! * data[i + 1]! + wx[2]! * data[i + 2]! + wx[3]! * data[i + 3]!);
	}
	return sum;
}
