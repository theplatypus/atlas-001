import { CubeSphereGrid } from '../fields/cubeSphere.js';
import type { FacePanel } from '../fields/cubeSphere.js';
import { onePanel } from '../fields/grid.js';
import type { FieldGrid } from '../fields/grid.js';
import { boxBlur } from '../skeleton/blur.js';
import { chamferDistance, chamferNearest, signedBy } from './distanceField.js';
import { gaussianBlur } from './vector/smooth.js';

/**
 * Blurs and distances over a whole field, whatever its grid. A raster has them
 * done on its one panel; a cube-sphere on its six faces, each with a margin of
 * its neighbours, or by stepping from cell to cell.
 */

/** Kernels are made for every tenth of a cell of width. */
const TENTHS = 10;

/**
 * Gaussian blur, `sigma` nominal cells wide: as wide on the ground everywhere
 * on a cube-sphere. With `at`, only those cells are worked out.
 */
export function blurOn(
	grid: FieldGrid,
	values: Float32Array,
	sigma: number,
	at?: ArrayLike<number>
): Float32Array {
	if (!(grid instanceof CubeSphereGrid)) return gaussianBlur(values, onePanel(grid), sigma, at);
	if (!(sigma > 0)) return values.slice();
	const { size } = grid;
	const perFace = size * size;
	const shape = blurShape(size, sigma);
	const { margin } = shape;
	const width = size + 2 * margin;
	const out = new Float32Array(values.length);
	const padded = new Float32Array(width * width);
	const across = new Float32Array(width * size);
	const sums = new Float64Array(size);
	const wanted = at && Array.from({ length: 6 }, (): number[] => []);
	if (at) for (let n = 0; n < at.length; n++) wanted![(at[n]! / perFace) | 0]!.push(at[n]!);
	for (const panel of grid.panels(margin)) {
		const only = wanted?.[panel.face];
		if (only?.length === 0) continue;
		grid.pad(values, panel, padded);
		const filled = blurRows(padded, across, size, shape, sums);
		if (!filled) continue;
		const base = panel.face * perFace;
		if (only) {
			for (const i of only) {
				const cell = i - base;
				out[i] = columnSum(across, size, shape, (cell / size) | 0, cell % size);
			}
			continue;
		}
		// A row of the face is `margin` rows further on in the panel.
		const first = Math.max(0, filled[0] - 2 * margin);
		const last = Math.min(size - 1, filled[1]);
		const { kernels, alongColumn } = shape;
		for (let row = first; row <= last; row++) {
			const at = row * size;
			const middle = at + margin * size;
			weigh(across, middle, size, out, base + at, size, kernels, alongColumn, at, sums);
		}
	}
	return out;
}

interface BlurShape {
	margin: number;
	/** Taps from the middle outwards by width in tenths of a cell, adding up to 1. */
	kernels: Float64Array[];
	/** The kernel along the row of each cell, margin rows included, and along its column. */
	alongRow: Uint16Array;
	alongColumn: Uint16Array;
}

/** The shapes made, by the size of a face and the width of the blur. */
const shapes = new Map<number, Map<number, BlurShape>>();

/**
 * How many cells wide a blur is at each place of a face. Away from the middle
 * cells are narrower one way or the other, so more of them are reached.
 */
function blurShape(size: number, sigma: number): BlurShape {
	const kept = shapes.get(size)?.get(sigma);
	if (kept) return kept;
	const quarter = Math.PI / 4;
	// Never narrower than half as wide as nominal, a face's margin included.
	const margin = Math.min(size - 1, Math.ceil(sigma * 2.5 * 1.45) + 1);
	const width = size + 2 * margin;
	const squares = Float64Array.from({ length: width }, (_, k) => {
		const angle = ((k - margin + 0.5) / size) * 2 * quarter - quarter;
		return Math.tan(Math.max(-1.4, Math.min(1.4, angle))) ** 2;
	});
	/** How much narrower than nominal a cell is along a line, at a place along and beside it. */
	const narrower = (along: number, beside: number) =>
		((1 + along) * Math.sqrt(1 + beside)) / (1 + along + beside);
	const kernels: Float64Array[] = [];
	const kernelFor = (scale: number): number => {
		const tenths = Math.max(1, Math.round((sigma / scale) * TENTHS));
		if (!kernels[tenths]) {
			const own = tenths / TENTHS;
			const radius = Math.min(margin, Math.max(1, Math.ceil(own * 2.5)));
			const taps = Float64Array.from({ length: radius + 1 }, (_, k) =>
				Math.exp(-(k * k) / (2 * own * own))
			);
			const total = taps.reduce((sum, tap, k) => sum + (k === 0 ? tap : 2 * tap), 0);
			kernels[tenths] = taps.map((tap) => tap / total);
		}
		return tenths;
	};
	const alongRow = new Uint16Array(width * size);
	const alongColumn = new Uint16Array(size * size);
	for (let row = 0; row < width; row++) {
		for (let col = 0; col < size; col++) {
			alongRow[row * size + col] = kernelFor(narrower(squares[col + margin]!, squares[row]!));
			if (row < size)
				alongColumn[row * size + col] = kernelFor(
					narrower(squares[row + margin]!, squares[col + margin]!)
				);
		}
	}
	const shape = { margin, kernels, alongRow, alongColumn };
	let ofSize = shapes.get(size);
	if (!ofSize) shapes.set(size, (ofSize = new Map()));
	// A setting being dragged asks for one width after another.
	if (ofSize.size >= 8) ofSize.clear();
	ofSize.set(sigma, shape);
	return shape;
}

/**
 * Along every row of a padded face, for the face's own columns. Returns the
 * first and the last of the rows that hold anything.
 */
function blurRows(
	padded: Float32Array,
	across: Float32Array,
	size: number,
	{ margin, kernels, alongRow }: BlurShape,
	sums: Float64Array
): [number, number] | undefined {
	const width = size + 2 * margin;
	let first = -1;
	let last = -1;
	for (let row = 0; row < width; row++) {
		const from = row * width;
		const to = row * size;
		let empty = true;
		for (let k = from; k < from + width && empty; k++) empty = padded[k] === 0;
		if (empty) {
			across.fill(0, to, to + size);
			continue;
		}
		if (first < 0) first = row;
		last = row;
		weigh(padded, from + margin, 1, across, to, size, kernels, alongRow, to, sums);
	}
	return first < 0 ? undefined : [first, last];
}

/**
 * Weighs `count` cells in a row of `from`, starting at `start`, with those
 * `step` apart to either side of each, into `out` from `at`. Cells beside one
 * another mostly share a kernel, whose taps are then taken one at a time.
 */
function weigh(
	from: Float32Array,
	start: number,
	step: number,
	out: Float32Array,
	at: number,
	count: number,
	kernels: Float64Array[],
	kernelOf: Uint16Array,
	first: number,
	sums: Float64Array
): void {
	for (let begin = 0; begin < count;) {
		const which = kernelOf[first + begin]!;
		let end = begin + 1;
		while (end < count && kernelOf[first + end] === which) end++;
		const kernel = kernels[which]!;
		const middle = kernel[0]!;
		for (let n = begin; n < end; n++) sums[n] = from[start + n]! * middle;
		for (let k = 1; k < kernel.length; k++) {
			const tap = kernel[k]!;
			const before = start - k * step;
			const after = start + k * step;
			for (let n = begin; n < end; n++)
				sums[n] = sums[n]! + (from[before + n]! + from[after + n]!) * tap;
		}
		for (let n = begin; n < end; n++) out[at + n] = sums[n]!;
		begin = end;
	}
}

function columnSum(
	across: Float32Array,
	size: number,
	{ margin, kernels, alongColumn }: BlurShape,
	row: number,
	col: number
): number {
	const kernel = kernels[alongColumn[row * size + col]!]!;
	const middle = (row + margin) * size + col;
	let sum = across[middle]! * kernel[0]!;
	for (let k = 1; k < kernel.length; k++)
		sum += (across[middle - k * size]! + across[middle + k * size]!) * kernel[k]!;
	return sum;
}

/** The mean over a square of cells `radius` to each side. */
export function boxBlurOn(grid: FieldGrid, values: Float32Array, radius: number): Float32Array {
	if (!(grid instanceof CubeSphereGrid)) return boxBlur(values, onePanel(grid), radius);
	return onFaces(grid, values, radius, (padded, panel) => boxBlur(padded, panel, radius));
}

/** Runs a kernel on each face with a margin round it, and keeps the face. */
export function onFaces(
	grid: CubeSphereGrid,
	values: Float32Array,
	margin: number,
	kernel: (padded: Float32Array, panel: FacePanel) => Float32Array
): Float32Array {
	const out = new Float32Array(values.length);
	for (const panel of grid.panels(margin))
		grid.unpad(kernel(grid.pad(values, panel) as Float32Array, panel), panel, out);
	return out;
}

/**
 * Distance from every cell to the nearest one `isSeed` picks, in degrees of
 * arc, and which that is: -1 where there is none.
 *
 * On a cube-sphere each cell takes the seed of a neighbour if that lies nearer,
 * measured straight across the ground, so the distance is as true round a
 * corner as in the middle of a face. Each face is swept once on its own, and
 * what crosses its sides then spreads from there.
 */
export function nearestOn(
	grid: FieldGrid,
	isSeed: (index: number) => boolean
): { distance: Float32Array; source: Int32Array } {
	if (!(grid instanceof CubeSphereGrid)) return chamferNearest(isSeed, onePanel(grid));
	const { cellCount } = grid;
	const directions = grid.directions();
	const source = new Int32Array(cellCount).fill(-1);
	// The square of the straight line between two cells, which grows with the arc over it.
	const apart = new Float64Array(cellCount).fill(Infinity);
	for (let i = 0; i < cellCount; i++) {
		if (!isSeed(i)) continue;
		source[i] = i;
		apart[i] = 0;
	}
	for (let face = 0; face < 6; face++) sweepFace(grid.size, face, directions, source, apart);
	spreadAcross(grid, directions, source, apart);
	const distance = new Float32Array(cellCount);
	for (let i = 0; i < cellCount; i++) {
		const square = apart[i]!;
		distance[i] =
			square === 0
				? 0
				: square === Infinity
					? 1e20
					: (Math.asin(Math.min(1, Math.sqrt(square) / 2)) * 360) / Math.PI;
	}
	return { distance, source };
}

/** Down a face's rows and back up, each row both ways. */
function sweepFace(
	size: number,
	face: number,
	directions: Float64Array,
	source: Int32Array,
	apart: Float64Array
): void {
	const base = face * size * size;
	const last = size - 1;
	for (let pass = 0; pass < 2; pass++) {
		const behind = pass === 0 ? -size : size;
		for (let k = 0; k < size; k++) {
			const start = base + (pass === 0 ? k : last - k) * size;
			for (let way = 0; way < 2; way++) {
				const beside = way === 0 ? -1 : 1;
				// The row behind is looked at once, on the way there.
				const looks = way === 0 && k > 0 ? 4 : 1;
				for (let m = 0; m < size; m++) {
					const col = way === 0 ? m : last - m;
					const i = start + col;
					let best = apart[i]!;
					if (best === 0) continue;
					let own = source[i]!;
					for (let look = 0; look < looks; look++) {
						const step = look === 0 ? beside : look - 2;
						if (col + step < 0 || col + step > last) continue;
						const seed = source[look === 0 ? i + step : i + behind + step]!;
						if (seed === own || seed < 0) continue;
						const dx = directions[3 * i]! - directions[3 * seed]!;
						const dy = directions[3 * i + 1]! - directions[3 * seed + 1]!;
						const dz = directions[3 * i + 2]! - directions[3 * seed + 2]!;
						const square = dx * dx + dy * dy + dz * dz;
						if (square < best) {
							best = square;
							own = seed;
						}
					}
					apart[i] = best;
					source[i] = own;
				}
			}
		}
	}
}

/** Lets the seeds of each face reach into the others, from its sides on. */
function spreadAcross(
	grid: CubeSphereGrid,
	directions: Float64Array,
	source: Int32Array,
	apart: Float64Array
): void {
	const { size, cellCount, offsets } = grid;
	let front: number[] = [];
	for (let i = 0; i < cellCount; i++) {
		// Within a face, straight to its last column.
		const col = i % size;
		if (col === 1 && !grid.onEdge(i)) i += size - 2;
		if (source[i]! >= 0) front.push(i);
	}
	while (front.length > 0) {
		const next: number[] = [];
		for (const i of front) {
			const seed = source[i]!;
			const edge = grid.onEdge(i);
			for (let d = 1; d <= 8; d++) {
				const j = edge ? grid.edgeNeighbour(i, d) : i + offsets[d]!;
				if (j < 0 || source[j] === seed || apart[j] === 0) continue;
				const dx = directions[3 * j]! - directions[3 * seed]!;
				const dy = directions[3 * j + 1]! - directions[3 * seed + 1]!;
				const dz = directions[3 * j + 2]! - directions[3 * seed + 2]!;
				const square = dx * dx + dy * dy + dz * dz;
				if (square >= apart[j]!) continue;
				apart[j] = square;
				source[j] = seed;
				next.push(j);
			}
		}
		front = next;
	}
}

/** Distance from every cell to the nearest one `isSeed` picks, in degrees of arc. */
export function distanceOn(grid: FieldGrid, isSeed: (index: number) => boolean): Float32Array {
	if (!(grid instanceof CubeSphereGrid)) return chamferDistance(isSeed, onePanel(grid));
	return nearestOn(grid, isSeed).distance;
}

/** Distance to the coastline, in degrees of arc: positive inland, negative at sea. */
export function signedCoastOn(grid: FieldGrid, landMask: Float32Array): Float32Array {
	if (grid instanceof CubeSphereGrid) return signedCoastOnSphere(grid, landMask);
	return signedBy(
		landMask,
		distanceOn(grid, (i) => landMask[i]! < 0.5),
		distanceOn(grid, (i) => landMask[i]! >= 0.5)
	);
}

/**
 * As `nearestOn`, for land and sea at once. A cell looks for the nearest one
 * of the other kind. A neighbour of its own kind passes on the one it found,
 * and a neighbour of the other kind is one: what lies on the way to the
 * nearest is all of its own kind, or it would be nearer.
 */
function signedCoastOnSphere(grid: CubeSphereGrid, landMask: Float32Array): Float32Array {
	const { size, cellCount, offsets } = grid;
	const at = grid.directions();
	const land = new Uint8Array(cellCount);
	for (let i = 0; i < cellCount; i++) if (landMask[i]! >= 0.5) land[i] = 1;
	const source = new Int32Array(cellCount).fill(-1);
	const apart = new Float64Array(cellCount).fill(Infinity);
	for (let face = 0; face < 6; face++) sweepCoast(size, face, at, land, source, apart);

	// From the sides of each face into the others.
	let front: number[] = [];
	for (let i = 0; i < cellCount; i++) {
		const col = i % size;
		if (col === 1 && !grid.onEdge(i)) i += size - 2;
		front.push(i);
	}
	while (front.length > 0) {
		const next: number[] = [];
		for (const i of front) {
			const edge = grid.onEdge(i);
			for (let d = 1; d <= 8; d++) {
				const j = edge ? grid.edgeNeighbour(i, d) : i + offsets[d]!;
				if (j < 0) continue;
				const seed = land[j] === land[i] ? source[i]! : i;
				if (seed < 0 || seed === source[j]) continue;
				const dx = at[3 * j]! - at[3 * seed]!;
				const dy = at[3 * j + 1]! - at[3 * seed + 1]!;
				const dz = at[3 * j + 2]! - at[3 * seed + 2]!;
				const square = dx * dx + dy * dy + dz * dz;
				if (square >= apart[j]!) continue;
				apart[j] = square;
				source[j] = seed;
				next.push(j);
			}
		}
		front = next;
	}

	const signed = new Float32Array(cellCount);
	for (let i = 0; i < cellCount; i++) {
		const square = apart[i]!;
		const distance =
			square === Infinity ? 1e20 : (Math.asin(Math.min(1, Math.sqrt(square) / 2)) * 360) / Math.PI;
		signed[i] = land[i] === 1 ? distance : -distance;
	}
	return signed;
}

/** `sweepFace` for `signedCoastOnSphere`. */
function sweepCoast(
	size: number,
	face: number,
	at: Float64Array,
	land: Uint8Array,
	source: Int32Array,
	apart: Float64Array
): void {
	const base = face * size * size;
	const last = size - 1;
	for (let pass = 0; pass < 2; pass++) {
		const behind = pass === 0 ? -size : size;
		for (let k = 0; k < size; k++) {
			const start = base + (pass === 0 ? k : last - k) * size;
			for (let way = 0; way < 2; way++) {
				const beside = way === 0 ? -1 : 1;
				const looks = way === 0 && k > 0 ? 4 : 1;
				for (let m = 0; m < size; m++) {
					const col = way === 0 ? m : last - m;
					const i = start + col;
					const kind = land[i]!;
					let best = apart[i]!;
					let own = source[i]!;
					for (let look = 0; look < looks; look++) {
						const step = look === 0 ? beside : look - 2;
						if (col + step < 0 || col + step > last) continue;
						const j = look === 0 ? i + step : i + behind + step;
						const seed = land[j] === kind ? source[j]! : j;
						if (seed === own || seed < 0) continue;
						const dx = at[3 * i]! - at[3 * seed]!;
						const dy = at[3 * i + 1]! - at[3 * seed + 1]!;
						const dz = at[3 * i + 2]! - at[3 * seed + 2]!;
						const square = dx * dx + dy * dy + dz * dz;
						if (square < best) {
							best = square;
							own = seed;
						}
					}
					apart[i] = best;
					source[i] = own;
				}
			}
		}
	}
}
