import type { Position } from '../geometry/geometry.js';
import { hypot } from '../geometry/hypot.js';
import { DIRECTION_COL, DIRECTION_ROW } from './directions.js';
import type { EdgeRule, FieldGrid, Located, Panel } from './grid.js';
import { KM_PER_DEGREE } from './lonLatGrid.js';

const RADIANS = Math.PI / 180;
/** Half the angle a face spans, from its middle to its edge. */
const HALF_FACE = Math.PI / 4;
const FACES = 6;

/** A cube-sphere, as plain data: `size` cells along the side of each face. */
export interface CubeSpec {
	kind: 'cube';
	size: number;
}

/** A face with a margin of its neighbours' cells round it. */
export interface FacePanel extends Panel {
	/** The face, 0 to 5, and how many cells of its neighbours surround it. */
	face: number;
	margin: number;
	/** The mean width of a cell on the ground; the grid's `steps` give each cell's own. */
	cellWidth: number;
}

/**
 * The frame of each face: the direction of its middle, of rising columns and
 * of rising rows. Faces 0 to 3 stand round the equator from longitude 0
 * eastwards, columns running east and rows north; 4 has the north pole at its
 * middle and 5 the south pole.
 */
export const FACE_FRAMES = [
	[1, 0, 0, 0, 1, 0, 0, 0, 1],
	[0, 1, 0, -1, 0, 0, 0, 0, 1],
	[-1, 0, 0, 0, -1, 0, 0, 0, 1],
	[0, -1, 0, 1, 0, 0, 0, 0, 1],
	[0, 0, 1, 0, 1, 0, -1, 0, 0],
	[0, 0, -1, 0, 1, 0, 1, 0, 0]
] as const;

/**
 * A planet's grid: six square faces of `size` x `size` cells, the sides of a
 * cube blown up into a sphere, with rows and columns at even angles from each
 * face's middle. Cells are nearly equal everywhere, poles included.
 *
 * Faces are stacked: cell `(face, row, column)` is number
 * `(face * size + row) * size + column`, so a field is `size` columns by
 * `6 * size` rows. Both faces along an edge divide it alike, so cells match one
 * for one across it. Three faces meet at each of the eight corners, where a
 * cell has seven neighbours instead of eight.
 */
export class CubeSphereGrid implements FieldGrid {
	readonly spec: CubeSpec;
	/** Cells along the side of a face. */
	readonly size: number;
	readonly columns: number;
	readonly rows: number;
	readonly cellCount: number;
	readonly cellSize: number;
	/** The sphere's. */
	readonly squareDegrees = 4 * Math.PI * (180 / Math.PI) ** 2;
	readonly offsets: Int32Array;
	readonly steps: Float64Array;

	/** Cells in a face. */
	readonly #perFace: number;
	/** The tangent of the angle of each row or column from its face's middle. */
	readonly #tangent: Float64Array;
	/** Ground area of the cells of a face, km²: the same on all six. */
	readonly #areaKm2: Float64Array;
	/** 1 for the cells along the sides of a face. */
	readonly #edge: Uint8Array;
	/** The eight neighbours of the cells along the sides, `8 * slot + d - 1`. */
	readonly #across: Int32Array;
	readonly #margins = new Map<number, Margin>();
	#directions: Float64Array | undefined;
	#halved: CubeSphereGrid | undefined;

	constructor(size: number) {
		if (!Number.isInteger(size) || size < 2)
			throw new Error(`A cube-sphere needs faces of at least 2 cells a side, not ${size}`);
		this.size = size;
		this.spec = { kind: 'cube', size };
		this.columns = size;
		this.rows = FACES * size;
		this.#perFace = size * size;
		this.cellCount = FACES * this.#perFace;
		this.cellSize = 90 / size;
		this.offsets = Int32Array.from(DIRECTION_ROW, (row, d) => row * size + DIRECTION_COL[d]!);

		this.#tangent = Float64Array.from({ length: size }, (_, k) => this.#tangentAt(k + 0.5));
		this.#areaKm2 = this.#areas();
		this.#edge = new Uint8Array(this.cellCount);
		for (let i = 0; i < this.cellCount; i++) if (this.#onSide(i)) this.#edge[i] = 1;
		this.#across = this.#neighboursAcross();
		this.steps = this.#stepLengths();
	}

	/** The tangent of the angle at a count of cells from a face's side. */
	#tangentAt(cells: number): number {
		return Math.tan((cells / this.size) * 2 * HALF_FACE - HALF_FACE);
	}

	#onSide(i: number): boolean {
		const last = this.size - 1;
		const column = i % this.size;
		const row = ((i / this.size) | 0) % this.size;
		return row === 0 || row === last || column === 0 || column === last;
	}

	/** The solid angle of each cell, on a sphere as large as the raster's square degrees make it. */
	#areas(): Float64Array {
		const { size } = this;
		// The solid angle between a face's middle and a point of it.
		const lines = Float64Array.from({ length: size + 1 }, (_, k) => this.#tangentAt(k));
		const within = (x: number, y: number) => Math.atan2(x * y, Math.sqrt(1 + x * x + y * y));
		const perSteradian = (KM_PER_DEGREE / RADIANS) ** 2;
		const out = new Float64Array(this.#perFace);
		for (let row = 0; row < size; row++) {
			for (let col = 0; col < size; col++) {
				const [x0, x1] = [lines[col]!, lines[col + 1]!];
				const [y0, y1] = [lines[row]!, lines[row + 1]!];
				out[row * size + col] =
					perSteradian * (within(x1, y1) - within(x0, y1) - within(x1, y0) + within(x0, y0));
			}
		}
		return out;
	}

	/** Where a cell along a side keeps its neighbours: going round the face, side by side. */
	#slot(i: number): number {
		const { size } = this;
		const face = (i / this.#perFace) | 0;
		const row = ((i / size) | 0) % size;
		const col = i % size;
		const last = size - 1;
		const round =
			row === 0 ? col : row === last ? size + col : 2 * size + 2 * (row - 1) + (col === 0 ? 0 : 1);
		return face * 4 * last + round;
	}

	#neighboursAcross(): Int32Array {
		const { size } = this;
		const across = new Int32Array(FACES * 4 * (size - 1) * 8);
		const place: [number, number, number] = [0, 0, 0];
		// Just past the side of a face, where the next face counts the same cells along it.
		const beyond = (k: number) => (k < 0 ? -0.01 : k >= size ? size + 0.01 : k + 0.5);
		for (let i = 0; i < this.cellCount; i++) {
			if (this.#edge[i] !== 1) continue;
			const face = (i / this.#perFace) | 0;
			const row = ((i / size) | 0) % size;
			const col = i % size;
			for (let d = 1; d <= 8; d++) {
				const r = row + DIRECTION_ROW[d]!;
				const c = col + DIRECTION_COL[d]!;
				const pastRow = r < 0 || r >= size;
				const pastCol = c < 0 || c >= size;
				let to: number;
				if (pastRow && pastCol) to = -1;
				else if (!pastRow && !pastCol) to = i + this.offsets[d]!;
				else to = this.cellOf(...this.#onFace(face, beyond(c), beyond(r), place));
				across[8 * this.#slot(i) + d - 1] = to;
			}
		}
		return across;
	}

	/** Distances to the neighbours of the cells of a face. All six are alike. */
	#stepLengths(): Float64Array {
		const steps = new Float64Array(9 * this.#perFace);
		const from: [number, number, number] = [0, 0, 0];
		const to: [number, number, number] = [0, 0, 0];
		for (let i = 0; i < this.#perFace; i++) {
			this.directionOf(i, from);
			for (let d = 1; d <= 8; d++) {
				const j = this.neighbour(i, d);
				if (j < 0) continue;
				this.directionOf(j, to);
				const chord = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
				steps[9 * i + d] = (2 * Math.asin(chord / 2)) / RADIANS;
			}
			// Nothing lies across a corner of the cube. The step a kernel may still
			// ask for is the one the cell's own sides make.
			for (const d of [1, 3, 6, 8]) {
				if (steps[9 * i + d] !== 0) continue;
				const side = steps[9 * i + (DIRECTION_COL[d]! < 0 ? 4 : 5)]!;
				const upright = steps[9 * i + (DIRECTION_ROW[d]! < 0 ? 2 : 7)]!;
				steps[9 * i + d] = hypot(side, upright);
			}
			// Standing still, as the raster has it: the height of a cell.
			steps[9 * i] = steps[9 * i + 2]!;
		}
		return steps;
	}

	// --- places ---

	/** The unit vector at a count of columns and rows from a face's corner. */
	#onFace(
		face: number,
		cols: number,
		rows: number,
		out: [number, number, number]
	): [number, number, number] {
		return this.#along(face, this.#tangentAt(cols), this.#tangentAt(rows), out);
	}

	#along(
		face: number,
		a: number,
		b: number,
		out: [number, number, number]
	): [number, number, number] {
		const [nx, ny, nz, ux, uy, uz, vx, vy, vz] = FACE_FRAMES[face]!;
		const length = Math.sqrt(1 + a * a + b * b);
		out[0] = (nx + a * ux + b * vx) / length;
		out[1] = (ny + a * uy + b * vy) / length;
		out[2] = (nz + a * uz + b * vz) / length;
		return out;
	}

	/**
	 * How far from a face's middle the centres of a row or column lie, on the
	 * plane that touches the face there.
	 */
	tangent(line: number): number {
		return this.#tangent[line]!;
	}

	/** The rows or columns from a face's side to a place on that plane. */
	lineAt(tangent: number): number {
		return (Math.atan(tangent) + HALF_FACE) * (this.size / (2 * HALF_FACE));
	}

	/** The unit vector towards a cell's centre. */
	directionOf(i: number, out: [number, number, number]): [number, number, number] {
		const { size } = this;
		const face = (i / this.#perFace) | 0;
		const row = ((i / size) | 0) - face * size;
		return this.#along(face, this.#tangent[i % size]!, this.#tangent[row]!, out);
	}

	/** The unit vectors towards all cells' centres, three numbers each, kept from the first call. */
	directions(): Float64Array {
		if (this.#directions) return this.#directions;
		const all = new Float64Array(3 * this.cellCount);
		const place: [number, number, number] = [0, 0, 0];
		for (let i = 0; i < this.cellCount; i++) all.set(this.directionOf(i, place), 3 * i);
		return (this.#directions = all);
	}

	lonLatOf(i: number, out: Position): Position {
		const [x, y, z] = this.directionOf(i, scratch);
		out[0] = Math.atan2(y, x) / RADIANS;
		out[1] = Math.atan2(z, hypot(x, y)) / RADIANS;
		return out;
	}

	/** Longitude and latitude so many cells along the row and across rows from a cell's centre. */
	lonLatWithin(i: number, cols: number, rows: number, out: Position): Position {
		const { size } = this;
		const face = (i / this.#perFace) | 0;
		const row = ((i / size) | 0) - face * size;
		const [x, y, z] = this.#onFace(face, (i % size) + 0.5 + cols, row + 0.5 + rows, scratch);
		out[0] = Math.atan2(y, x) / RADIANS;
		out[1] = Math.atan2(z, hypot(x, y)) / RADIANS;
		return out;
	}

	areaKm2(i: number): number {
		return this.#areaKm2[i % this.#perFace]!;
	}

	// --- neighbours ---

	onEdge(i: number): boolean {
		return this.#edge[i] === 1;
	}

	edgeNeighbour(i: number, d: number): number {
		if (d === 0) return i;
		return this.#edge[i] === 1 ? this.#across[8 * this.#slot(i) + d - 1]! : i + this.offsets[d]!;
	}

	neighbour(i: number, d: number): number {
		return d === 0 ? -1 : this.edgeNeighbour(i, d);
	}

	stepClass(i: number): number {
		return i % this.#perFace;
	}

	step(i: number, d: number): number {
		return this.steps[9 * (i % this.#perFace) + d]!;
	}

	cellsApart(i: number, j: number): number {
		const [ax, ay, az] = this.directionOf(i, scratch);
		const [bx, by, bz] = this.directionOf(j, scratch);
		const chord = Math.hypot(bx - ax, by - ay, bz - az);
		return (2 * Math.asin(Math.min(1, chord / 2))) / RADIANS / this.cellSize;
	}

	// --- from a place to cells ---

	/**
	 * Which face a direction meets, and how many columns and rows from its
	 * corner, as `[face, columns, rows]`.
	 */
	#faceOf(x: number, y: number, z: number, out: [number, number, number]): void {
		const [ax, ay, az] = [Math.abs(x), Math.abs(y), Math.abs(z)];
		let face: number;
		if (ax >= ay && ax >= az) face = x > 0 ? 0 : 2;
		else if (ay >= az) face = y > 0 ? 1 : 3;
		else face = z > 0 ? 4 : 5;
		const [nx, ny, nz, ux, uy, uz, vx, vy, vz] = FACE_FRAMES[face]!;
		const depth = x * nx + y * ny + z * nz;
		const perAngle = this.size / (2 * HALF_FACE);
		out[0] = face;
		out[1] = (Math.atan((x * ux + y * uy + z * uz) / depth) + HALF_FACE) * perAngle;
		out[2] = (Math.atan((x * vx + y * vy + z * vz) / depth) + HALF_FACE) * perAngle;
	}

	/** The same for anyone who reads several cells round a place: `[face, columns, rows]`. */
	placeOf(x: number, y: number, z: number, out: [number, number, number]): void {
		this.#faceOf(x, y, z, out);
	}

	/**
	 * How many columns and rows from a face's corner a direction lies on the
	 * plane of that face, past its sides too; false for one it cannot show.
	 */
	placeOn(face: number, x: number, y: number, z: number, out: Position): boolean {
		const [nx, ny, nz, ux, uy, uz, vx, vy, vz] = FACE_FRAMES[face]!;
		const depth = x * nx + y * ny + z * nz;
		if (!(depth > 0)) return false;
		out[0] = this.lineAt((x * ux + y * uy + z * uz) / depth);
		out[1] = this.lineAt((x * vx + y * vy + z * vz) / depth);
		return true;
	}

	/**
	 * The cell at a column and row of a face, or as many past one of its sides,
	 * where the next face's cells carry on one for one; -1 past two sides,
	 * where a corner of the cube leaves none.
	 */
	cellBeside(face: number, col: number, row: number): number {
		const { size } = this;
		const last = size - 1;
		const c = Math.min(last, Math.max(0, col));
		const r = Math.min(last, Math.max(0, row));
		const near = face * this.#perFace + r * size + c;
		if (c === col && r === row) return near;
		if (c !== col && r !== row) return -1;
		const first = this.edgeNeighbour(near, col < c ? 4 : col > c ? 5 : row < r ? 2 : 7);
		const further = Math.abs(col - c) + Math.abs(row - r) - 1;
		if (further === 0) return first;
		// Straight on, away from the cell it was reached from.
		const back = [2, 4, 5, 7].find((d) => this.edgeNeighbour(first, d) === near)!;
		return first - further * this.offsets[back]!;
	}

	/** Ground width and height of a cell at a place on a face, in degrees of arc: even across its sides. */
	cellWidths(cols: number, rows: number, out: Position): Position {
		const a = this.#tangentAt(cols);
		const b = this.#tangentAt(rows);
		const share = this.cellSize / (1 + a * a + b * b);
		out[0] = (1 + a * a) * Math.sqrt(1 + b * b) * share;
		out[1] = (1 + b * b) * Math.sqrt(1 + a * a) * share;
		return out;
	}

	/** The cell a direction meets. */
	cellOf(x: number, y: number, z: number): number {
		this.#faceOf(x, y, z, met);
		const last = this.size - 1;
		const col = Math.min(last, Math.max(0, Math.floor(met[1])));
		const row = Math.min(last, Math.max(0, Math.floor(met[2])));
		return (met[0] * this.size + row) * this.size + col;
	}

	/** Every place is in a cell. */
	cellAt(lon: number, lat: number): number {
		const across = Math.cos(lat * RADIANS);
		const lambda = lon * RADIANS;
		return this.cellOf(
			across * Math.cos(lambda),
			across * Math.sin(lambda),
			Math.sin(lat * RADIANS)
		);
	}

	cellAtShare(u: number, v: number): number {
		return this.cellAt(-180 + 360 * u, -90 + 180 * Math.min(1, Math.max(0, v)));
	}

	/** There is no edge to stop at, so `edge` changes nothing. */
	locate(lon: number, lat: number, _edge: EdgeRule, out: Located): Located {
		const across = Math.cos(lat * RADIANS);
		const lambda = lon * RADIANS;
		return this.locateDirection(
			across * Math.cos(lambda),
			across * Math.sin(lambda),
			Math.sin(lat * RADIANS),
			out
		);
	}

	/** `locate` for a place given as a direction, of any length. */
	locateDirection(x: number, y: number, z: number, out: Located): Located {
		const { size } = this;
		this.#faceOf(x, y, z, met);
		const base = met[0] * this.#perFace;
		const across = met[1] - 0.5;
		const up = met[2] - 0.5;
		const col = Math.floor(across);
		const row = Math.floor(up);
		out.tx = across - col;
		out.ty = up - row;
		if (col >= 0 && row >= 0 && col < size - 1 && row < size - 1) {
			out.a = base + row * size + col;
			out.b = out.a + 1;
			out.c = out.a + size;
			out.d = out.c + 1;
			return out;
		}
		return this.#locateOnSide(base, col, row, out);
	}

	/** The blocks of a face are the cells of a cube-sphere of half the size, which must be whole. */
	locateInHalf(i: number, out: Located): Located {
		const { size } = this;
		const half = this.#half();
		const face = (i / this.#perFace) | 0;
		const across = ((i % size) - 0.5) / 2;
		const up = (((i / size) | 0) - face * size - 0.5) / 2;
		const col = Math.floor(across);
		const row = Math.floor(up);
		const base = face * half.#perFace;
		out.tx = across - col;
		out.ty = up - row;
		if (col < 0 || row < 0 || col >= half.size - 1 || row >= half.size - 1)
			return half.#locateOnSide(base, col, row, out);
		out.a = base + row * half.size + col;
		out.b = out.a + 1;
		out.c = out.a + half.size;
		out.d = out.c + 1;
		return out;
	}

	#half(): CubeSphereGrid {
		if (this.size % 2 !== 0) throw new Error(`Faces of ${this.size} cells a side have no half`);
		return (this.#halved ??= new CubeSphereGrid(this.size / 2));
	}

	/**
	 * Between the last centres of a face and the first of the next. The square
	 * of four centres carries on across a side, as cells match there. Round a
	 * corner of the cube there are only three: the missing one is taken as
	 * their mean, which reads the same from all three faces.
	 */
	#locateOnSide(base: number, col: number, row: number, out: Located): Located {
		const { size } = this;
		const last = size - 1;
		const pastCol = col < 0 || col >= last;
		const pastRow = row < 0 || row >= last;
		if (pastCol && pastRow) {
			// Measured from the corner's own cell, whichever corner it is.
			const near = base + (row < 0 ? 0 : last * size) + (col < 0 ? 0 : last);
			const beside = this.edgeNeighbour(near, col < 0 ? 4 : 5);
			const above = this.edgeNeighbour(near, row < 0 ? 2 : 7);
			const tx = col < 0 ? 1 - out.tx : out.tx;
			const ty = row < 0 ? 1 - out.ty : out.ty;
			const shared = (tx * ty) / 3;
			const own = (1 - tx) * (1 - ty) + shared;
			const next = tx * (1 - ty) + shared;
			out.a = near;
			out.b = beside;
			out.c = out.d = above;
			out.tx = next / (own + next);
			out.ty = 1 - own - next;
			return out;
		}
		if (pastCol) {
			const inner = base + row * size + (col < 0 ? 0 : last);
			const west = col < 0;
			out.a = west ? this.edgeNeighbour(inner, 4) : inner;
			out.b = west ? inner : this.edgeNeighbour(inner, 5);
			out.c = west ? this.edgeNeighbour(inner + size, 4) : inner + size;
			out.d = west ? inner + size : this.edgeNeighbour(inner + size, 5);
			return out;
		}
		const inner = base + (row < 0 ? 0 : last * size) + col;
		const below = row < 0;
		out.a = below ? this.edgeNeighbour(inner, 2) : inner;
		out.b = below ? this.edgeNeighbour(inner + 1, 2) : inner + 1;
		out.c = below ? inner : this.edgeNeighbour(inner, 7);
		out.d = below ? inner + 1 : this.edgeNeighbour(inner + 1, 7);
		return out;
	}

	// --- rectangles ---

	/**
	 * The six faces, each with `margin` cells of its neighbours round it, as if
	 * the face's own rows and columns ran on past its sides. `pad` fills one.
	 */
	panels(margin: number): FacePanel[] {
		const width = this.size + 2 * margin;
		const { cellSize } = this;
		return Array.from({ length: FACES }, (_, face) => ({
			width,
			height: width,
			cellWidth: cellSize,
			cellHeight: cellSize,
			face,
			margin
		}));
	}

	/**
	 * A panel's values from a whole field's: the face's own as they are, and the
	 * margin read between the cells it falls on. Whole numbers that name things,
	 * such as regions, are taken from the cell under each place instead.
	 */
	pad(
		data: ArrayLike<number>,
		{ face, margin, width }: FacePanel,
		out: Float32Array | Float64Array = new Float32Array(width * width),
		how: 'smooth' | 'nearest' = 'smooth'
	): Float32Array | Float64Array {
		const { size } = this;
		const from = face * this.#perFace;
		for (let row = 0; row < size; row++) {
			const to = (row + margin) * width + margin;
			for (let col = 0; col < size; col++) out[to + col] = data[from + row * size + col]!;
		}
		if (margin === 0) return out;
		const { at, cells, shares, nearest } = this.#marginOf(margin);
		const first = face * at.length;
		for (let k = 0; k < at.length; k++) {
			const m = first + k;
			if (how === 'nearest') {
				out[at[k]!] = data[nearest[m]!]!;
				continue;
			}
			const tx = shares[2 * m]!;
			const ty = shares[2 * m + 1]!;
			const before = data[cells[4 * m]!]! * (1 - tx) + data[cells[4 * m + 1]!]! * tx;
			const after = data[cells[4 * m + 2]!]! * (1 - tx) + data[cells[4 * m + 3]!]! * tx;
			out[at[k]!] = before * (1 - ty) + after * ty;
		}
		return out;
	}

	/** Puts a panel's values back into a whole field, but for its margin. */
	unpad(
		values: ArrayLike<number>,
		{ face, margin, width }: FacePanel,
		out: Float32Array | Float64Array
	): void {
		const { size } = this;
		const to = face * this.#perFace;
		for (let row = 0; row < size; row++) {
			const from = (row + margin) * width + margin;
			for (let col = 0; col < size; col++) out[to + row * size + col] = values[from + col]!;
		}
	}

	#marginOf(margin: number): Margin {
		const kept = this.#margins.get(margin);
		if (kept) return kept;
		const { size } = this;
		if (margin >= size) throw new Error(`A margin of ${margin} cells round faces of ${size}`);
		const width = size + 2 * margin;
		const at: number[] = [];
		for (let row = 0; row < width; row++) {
			const within = row >= margin && row < margin + size;
			for (let col = 0; col < width; col++) {
				if (!within || col < margin || col >= margin + size) at.push(row * width + col);
			}
		}
		const count = FACES * at.length;
		const cells = new Int32Array(4 * count);
		const shares = new Float64Array(2 * count);
		const nearest = new Int32Array(count);
		const place: [number, number, number] = [0, 0, 0];
		const located: Located = { a: 0, b: 0, c: 0, d: 0, tx: 0, ty: 0 };
		for (let face = 0, m = 0; face < FACES; face++) {
			for (const k of at) {
				const col = (k % width) - margin + 0.5;
				const row = ((k / width) | 0) - margin + 0.5;
				const [x, y, z] = this.#onFace(face, col, row, place);
				const { a, b, c, d, tx, ty } = this.locateDirection(x, y, z, located);
				cells.set([a, b, c, d], 4 * m);
				shares.set([tx, ty], 2 * m);
				nearest[m++] = this.cellOf(x, y, z);
			}
		}
		const made = { at: Int32Array.from(at), cells, shares, nearest };
		this.#margins.set(margin, made);
		return made;
	}
}

/** Where the margins of the six panels of one width are read from. */
interface Margin {
	/** The margin's places in a panel, the same on every face. */
	at: Int32Array;
	/** The four cells each is read from, and its place between them, face after face. */
	cells: Int32Array;
	shares: Float64Array;
	/** The cell under each. */
	nearest: Int32Array;
}

const scratch: [number, number, number] = [0, 0, 0];
const met: [number, number, number] = [0, 0, 0];
