import type { CubeSphereGrid } from '../../fields/cubeSphere.js';
import type { Position } from '../../geometry/geometry.js';
import { ringSignedArea } from '../../geometry/geometry.js';
import { hypot } from '../../geometry/hypot.js';
import { simplifyPolyline } from '../../geometry/simplify.js';
import { closeLoop, inIndexedRing, ringIndex } from './contour.js';
import type { TracedPolygon } from './contour.js';

/**
 * Contours on a cube-sphere: `contour.ts` for a planet with no edge.
 *
 * The cells' centres are the corners of one closed mesh: two triangles to each
 * square of four cells, squares carried on across the sides of the faces, and
 * one triangle at each corner of the cube. A line enters and leaves a triangle
 * once, so there is no saddle to settle, every line closes on itself, and the
 * areas on its two sides have the very same border.
 *
 * What a ring encloses cannot be told on a sphere, so nesting is not asked of
 * the rings: they are grouped by the ground they bound, connected cell by cell.
 * Longitudes run on past 180 degrees where a ring crosses the antimeridian. A
 * ring round a pole comes back 360 degrees further on. An area with such a
 * border is cut open from one of them to the other, or to the pole, between
 * cells inside it: the cut crosses no hole, and is no shore.
 */

const RADIANS = Math.PI / 180;

/** The three edges a cell heads within its face: to the next column, the next row, and both. */
const NEXT_COLUMN = 0;
const NEXT_ROW = 1;
const NEXT_BOTH = 2;
const PER_CELL = 3;

interface Mesh {
	grid: CubeSphereGrid;
	/** The two ends of the edges between faces, numbered after those within them. */
	ends: Int32Array;
	/** Triangles between faces: three cells, counter-clockwise, then the edges from each to the next. */
	between: Int32Array;
	/** The triangles between faces at each cell along a side: `list[starts[i]..starts[i + 1]]`. */
	starts: Int32Array;
	list: Int32Array;
}

const meshes = new WeakMap<CubeSphereGrid, Mesh>();

function meshOf(grid: CubeSphereGrid): Mesh {
	let mesh = meshes.get(grid);
	if (!mesh) meshes.set(grid, (mesh = buildMesh(grid)));
	return mesh;
}

function buildMesh(grid: CubeSphereGrid): Mesh {
	const { size, cellCount } = grid;
	const at = grid.directions();
	const ends: number[] = [];
	const between: number[] = [];
	const first = PER_CELL * cellCount;
	const addEdge = (a: number, b: number): number => first + ends.push(a, b) / 2 - 1;
	/** The edge between two cells beside each other along a side. */
	const along = (a: number, b: number): number =>
		PER_CELL * Math.min(a, b) + (Math.abs(a - b) === 1 ? NEXT_COLUMN : NEXT_ROW);
	const addTriangle = (p: number, q: number, r: number, pq: number, qr: number, rp: number) => {
		const [ax, ay, az] = [at[3 * p]!, at[3 * p + 1]!, at[3 * p + 2]!];
		const [bx, by, bz] = [at[3 * q]!, at[3 * q + 1]!, at[3 * q + 2]!];
		const [cx, cy, cz] = [at[3 * r]!, at[3 * r + 1]!, at[3 * r + 2]!];
		const turn = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
		if (turn > 0) between.push(p, q, r, pq, qr, rp);
		else between.push(p, r, q, rp, qr, pq);
	};
	/** The edges across a side at the corners of the cube, by their two cells. */
	const rungs = new Map<string, number>();
	const pair = (a: number, b: number): string => `${Math.min(a, b)}/${Math.max(a, b)}`;
	const perFace = size * size;
	const last = size - 1;
	const sides = [
		{ d: 2, from: 0, step: 1 },
		{ d: 7, from: last * size, step: 1 },
		{ d: 4, from: 0, step: size },
		{ d: 5, from: last, step: size }
	];
	for (let face = 0; face < 6; face++) {
		for (const { d, from, step } of sides) {
			const here = (k: number): number => face * perFace + from + k * step;
			const over = (k: number): number => grid.edgeNeighbour(here(k), d);
			if (Math.floor(over(0) / perFace) < face) continue;
			let rung = addEdge(here(0), over(0));
			rungs.set(pair(here(0), over(0)), rung);
			for (let k = 0; k < last; k++) {
				const [a, b, c, e] = [here(k), here(k + 1), over(k + 1), over(k)];
				const next = addEdge(b, c);
				const across = addEdge(a, c);
				addTriangle(a, b, c, along(a, b), next, across);
				addTriangle(a, c, e, across, along(c, e), rung);
				rung = next;
			}
			rungs.set(pair(here(last), over(last)), rung);
		}
	}
	for (let face = 0; face < 6; face++) {
		for (const [cell, dx, dy] of [
			[0, 4, 2],
			[last, 5, 2],
			[last * size, 4, 7],
			[perFace - 1, 5, 7]
		] as const) {
			const a = face * perFace + cell;
			const [b, c] = [grid.edgeNeighbour(a, dx), grid.edgeNeighbour(a, dy)];
			// Each corner is met from three faces, and counted from the first.
			if (a > b || a > c) continue;
			addTriangle(a, b, c, rungs.get(pair(a, b))!, rungs.get(pair(b, c))!, rungs.get(pair(c, a))!);
		}
	}

	const triangles = Int32Array.from(between);
	const starts = new Int32Array(cellCount + 1);
	const each = (visit: (cell: number, triangle: number) => void): void => {
		for (let t = 0; t < triangles.length; t += 6)
			for (let k = 0; k < 3; k++) visit(triangles[t + k]!, t);
	};
	each((cell) => starts[cell + 1]!++);
	for (let i = 0; i < cellCount; i++) starts[i + 1]! += starts[i]!;
	const fill = starts.slice(0, cellCount);
	const list = new Int32Array(starts[cellCount]!);
	each((cell, t) => (list[fill[cell]!++] = t));
	return { grid, ends: Int32Array.from(ends), between: triangles, starts, list };
}

/** A line where a field crosses a level, as the edges of the mesh it crosses, with the ground above it on its left. */
type Loop = number[];

/**
 * The lines at each of `sorted` levels, in one pass over the mesh. With
 * `cells`, only the triangles at those cells are looked at.
 */
function traceLoops(
	mesh: Mesh,
	values: Float32Array,
	sorted: readonly number[],
	cells?: readonly number[]
): Loop[][] {
	const { grid, between } = mesh;
	const { size, cellCount } = grid;
	const segments = sorted.map(() => [] as number[]);
	const triangle = (p: number, q: number, r: number, pq: number, qr: number, rp: number): void => {
		const a = values[p]!;
		const b = values[q]!;
		const c = values[r]!;
		const low = Math.min(a, b, c);
		const high = Math.max(a, b, c);
		let n = 0;
		while (n < sorted.length && sorted[n]! < low) n++;
		for (; n < sorted.length && sorted[n]! < high; n++) {
			const level = sorted[n]!;
			const out = segments[n]!;
			switch ((a > level ? 1 : 0) | (b > level ? 2 : 0) | (c > level ? 4 : 0)) {
				case 1:
					out.push(pq, rp);
					break;
				case 2:
					out.push(qr, pq);
					break;
				case 3:
					out.push(qr, rp);
					break;
				case 4:
					out.push(rp, qr);
					break;
				case 5:
					out.push(pq, qr);
					break;
				case 6:
					out.push(rp, pq);
					break;
			}
		}
	};
	/** The two triangles of the square a cell is the first of, in a face. */
	const square = (i: number): void => {
		const [b, c, d] = [i + 1, i + size + 1, i + size];
		const e = PER_CELL * i;
		triangle(i, b, c, e + NEXT_COLUMN, PER_CELL * b + NEXT_ROW, e + NEXT_BOTH);
		triangle(i, c, d, e + NEXT_BOTH, PER_CELL * d + NEXT_COLUMN, e + NEXT_ROW);
	};
	const beyond = (t: number): void =>
		triangle(
			between[t]!,
			between[t + 1]!,
			between[t + 2]!,
			between[t + 3]!,
			between[t + 4]!,
			between[t + 5]!
		);

	if (cells) {
		const squares = new Set<number>();
		const others = new Set<number>();
		for (const i of cells) {
			const col = i % size;
			const row = ((i / size) | 0) % size;
			for (const [r, c] of [
				[0, 0],
				[0, 1],
				[1, 0],
				[1, 1]
			] as const)
				if (row >= r && col >= c && row - r < size - 1 && col - c < size - 1)
					squares.add(i - r * size - c);
			for (let k = mesh.starts[i]!; k < mesh.starts[i + 1]!; k++) others.add(mesh.list[k]!);
		}
		for (const i of [...squares].sort((a, b) => a - b)) square(i);
		for (const t of [...others].sort((a, b) => a - b)) beyond(t);
	} else {
		const lowest = sorted[0]!;
		const highest = sorted[sorted.length - 1]!;
		for (let i = 0; i < cellCount; i++) {
			if (i % size === size - 1 || ((i / size) | 0) % size === size - 1) continue;
			const a = values[i]!;
			const b = values[i + 1]!;
			const c = values[i + size + 1]!;
			const d = values[i + size]!;
			const high = Math.max(a, b, c, d);
			const low = Math.min(a, b, c, d);
			if (high > low && high > lowest && low <= highest) square(i);
		}
		for (let t = 0; t < between.length; t += 6) beyond(t);
	}

	// Every edge crossed is entered by one segment and left by one.
	return segments.map((flat) => {
		const next = new Map<number, number>();
		for (let s = 0; s < flat.length; s += 2) next.set(flat[s]!, flat[s + 1]!);
		const loops: Loop[] = [];
		for (const start of next.keys()) {
			const loop: Loop = [];
			for (let e = start; next.has(e);) {
				loop.push(e);
				const to = next.get(e)!;
				next.delete(e);
				e = to;
			}
			loops.push(loop);
		}
		return loops;
	});
}

/** The two cells an edge joins. */
function endsOf({ grid, ends }: Mesh, edge: number): [number, number] {
	const first = PER_CELL * grid.cellCount;
	if (edge >= first) return [ends[2 * (edge - first)]!, ends[2 * (edge - first) + 1]!];
	const i = (edge / PER_CELL) | 0;
	const way = edge - PER_CELL * i;
	return [i, i + (way === NEXT_COLUMN ? 1 : way === NEXT_ROW ? grid.size : grid.size + 1)];
}

/** Where the field crosses `level` between the two cells of an edge. */
function crossing(mesh: Mesh, values: Float32Array, level: number, edge: number): Position {
	const at = mesh.grid.directions();
	const [a, b] = endsOf(mesh, edge);
	const t = (level - values[a]!) / (values[b]! - values[a]!);
	return towards(
		at[3 * a]! + t * (at[3 * b]! - at[3 * a]!),
		at[3 * a + 1]! + t * (at[3 * b + 1]! - at[3 * a + 1]!),
		at[3 * a + 2]! + t * (at[3 * b + 2]! - at[3 * a + 2]!)
	);
}

const towards = (x: number, y: number, z: number): Position => [
	Math.atan2(y, x) / RADIANS,
	Math.atan2(z, hypot(x, y)) / RADIANS
];

/** A longitude, whole turns added to bring it within half a turn of another. */
const beside = (lon: number, other: number): number => lon - 360 * Math.round((lon - other) / 360);

/** Brings a line's middle between -180 and 180 degrees, in place. */
function centred(line: Position[]): Position[] {
	let min = Infinity;
	let max = -Infinity;
	for (const [x] of line) {
		if (x < min) min = x;
		if (x > max) max = x;
	}
	const turns = 360 * Math.round((min + max) / 720);
	if (turns !== 0) for (const p of line) p[0] -= turns;
	return line;
}

/** A loop drawn and simplified. */
interface Ring {
	/** Its first edge, where a ring round a pole starts and ends. */
	start: number;
	/** 1 or -1 for one that runs once round the world, eastwards or westwards. */
	turns: number;
	/** The points, the first repeated only by a ring round a pole, a whole turn further on. */
	line: Position[];
	/** Above 0 for one that encloses the ground above the level. */
	area: number;
}

/**
 * Draws a loop. Its two sides are drawn with the same points: it is simplified
 * from the same place and in the same direction whichever side is asked for.
 */
function draw(
	mesh: Mesh,
	values: Float32Array,
	level: number,
	loop: Loop,
	tolerance: number
): Ring | undefined {
	const points = loop.map((edge) => crossing(mesh, values, level, edge));
	const n = loop.length;
	let lon = points[0]![0];
	for (const p of points) lon = beside(p[0], lon);
	const turns = Math.round((beside(points[0]![0], lon) - points[0]![0]) / 360);
	// From the lowest edge, or near the antimeridian for a ring round a pole.
	let from = 0;
	const off = (k: number): number => (turns === 0 ? 0 : 180 - Math.abs(points[k]![0]));
	for (let k = 1; k < n; k++) {
		const nearer = off(k) - off(from);
		if (nearer < 0 || (nearer === 0 && loop[k]! < loop[from]!)) from = k;
	}
	const after = loop[(from + 1) % n]!;
	const before = loop[(from + n - 1) % n]!;
	const forwards = turns !== 0 ? turns > 0 : after < before;
	let line: Position[] = [];
	for (let k = 0; k < n + Math.abs(turns); k++) {
		const [x, y] = points[(from + (forwards ? k : n * 2 - k)) % n]!;
		const last = line[line.length - 1];
		const p: Position = [last ? beside(x, last[0]) : x, y];
		if (!last || last[0] !== p[0] || last[1] !== p[1]) line.push(p);
	}
	if (line.length < 3) return undefined;
	centred(line);
	line = simplifyPolyline(line, turns === 0, tolerance);
	if (!forwards) line.reverse();
	return { start: loop[from]!, turns, line, area: turns === 0 ? ringSignedArea(line) : 0 };
}

/** The cells joined to a cell by edges of the mesh. */
function forEachJoined(mesh: Mesh, i: number, visit: (j: number) => void): void {
	const { size } = mesh.grid;
	const col = i % size;
	const row = ((i / size) | 0) % size;
	const last = size - 1;
	if (col > 0) visit(i - 1);
	if (col < last) visit(i + 1);
	if (row > 0) visit(i - size);
	if (row < last) visit(i + size);
	if (col > 0 && row > 0) visit(i - size - 1);
	if (col < last && row < last) visit(i + size + 1);
	for (let k = mesh.starts[i]!; k < mesh.starts[i + 1]!; k++)
		for (let c = 0; c < 3; c++) {
			const j = mesh.between[mesh.list[k]! + c]!;
			if (j !== i) visit(j);
		}
}

/**
 * Names cells by the ground above a level they are joined to, for each of
 * `sorted` levels in turn from the highest: ground only grows on the way down,
 * so each cell and each edge is joined once, at the highest level it is above.
 */
function groundsDown(
	mesh: Mesh,
	values: Float32Array,
	sorted: readonly number[]
): (n: number) => (i: number) => number {
	const { grid, ends } = mesh;
	const { size, cellCount } = grid;
	/** How many of the levels lie below each cell, and the cells and edges by that. */
	const above = new Uint16Array(cellCount);
	const cellsAt = new Int32Array(sorted.length + 2);
	const lowest = sorted[0]!;
	for (let i = 0; i < cellCount; i++) {
		const value = values[i]!;
		if (!(value > lowest)) continue;
		let low = 1;
		let high = sorted.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (value > sorted[middle]!) low = middle + 1;
			else high = middle;
		}
		above[i] = low;
		cellsAt[low + 1]!++;
	}
	for (let n = 0; n <= sorted.length; n++) cellsAt[n + 1]! += cellsAt[n]!;
	const cells = new Int32Array(cellsAt[sorted.length + 1]!);
	const fill = cellsAt.slice();
	for (let i = 0; i < cellCount; i++) if (above[i]! > 0) cells[fill[above[i]!]!++] = i;
	const edges = sorted.map((): number[] => []);
	for (let e = 0; e < ends.length; e += 2) {
		const n = Math.min(above[ends[e]!]!, above[ends[e + 1]!]!);
		if (n > 0) edges[n - 1]!.push(e);
	}

	const parent = new Int32Array(cellCount);
	// Cells side by side at one level are joined from the start: nobody asks before both are above it.
	for (let i = 0; i < cellCount; i++)
		parent[i] = i % size > 0 && above[i - 1] === above[i] ? parent[i - 1]! : i;
	const root = (k: number): number => {
		while (parent[k] !== k) k = parent[k] = parent[parent[k]!]!;
		return k;
	};
	const join = (a: number, b: number): void => {
		const p = root(a);
		const q = root(b);
		if (p < q) parent[q] = p;
		else if (q < p) parent[p] = q;
	};
	const last = size - 1;
	return (n) => {
		// Those above this level, and not above the next.
		const count = n + 1;
		for (let k = cellsAt[count]!; k < cellsAt[count + 1]!; k++) {
			const i = cells[k]!;
			const col = i % size;
			const row = ((i / size) | 0) % size;
			// Two cells of this very level are joined once, from the later one,
			// and the four of a square by their rows and one side.
			const west = col > 0 ? above[i - 1]! : 0;
			const south = row > 0 ? above[i - size]! : 0;
			const corner = col > 0 && row > 0 ? above[i - size - 1]! : 0;
			if (west > count) join(i, i - 1);
			if (west !== count || south !== count || corner !== count) {
				if (south >= count) join(i, i - size);
				if (corner >= count) join(i, i - size - 1);
			}
			if (count === sorted.length) continue;
			if (col < last && above[i + 1]! > count) join(i, i + 1);
			if (row < last && above[i + size]! > count) join(i, i + size);
			if (col < last && row < last && above[i + size + 1]! > count) join(i, i + size + 1);
		}
		for (const e of edges[n]!) join(ends[e]!, ends[e + 1]!);
		return root;
	};
}

/** The same among a few cells: the others are taken to lie below the level. */
function groundsAmong(
	mesh: Mesh,
	values: Float32Array,
	level: number,
	cells: readonly number[]
): (i: number) => number {
	const names = new Map<number, number>();
	let count = 0;
	for (const start of cells) {
		if (names.has(start) || !(values[start]! > level)) continue;
		names.set(start, ++count);
		const stack = [start];
		while (stack.length > 0)
			forEachJoined(mesh, stack.pop()!, (j) => {
				if (names.has(j) || !(values[j]! > level)) return;
				names.set(j, count);
				stack.push(j);
			});
	}
	return (i) => names.get(i) ?? 0;
}

/** A way between two cells of one ground, through its cells: always towards the end first. */
function wayThrough(
	mesh: Mesh,
	inside: (i: number) => boolean,
	from: number,
	to: number
): number[] {
	const at = mesh.grid.directions();
	const apart = (i: number): number =>
		(at[3 * i]! - at[3 * to]!) ** 2 +
		(at[3 * i + 1]! - at[3 * to + 1]!) ** 2 +
		(at[3 * i + 2]! - at[3 * to + 2]!) ** 2;
	const cameFrom = new Map([[from, -1]]);
	/** A heap of cells and how far each is from the end, nearest first. */
	const heap: [number, number][] = [[apart(from), from]];
	while (heap.length > 0) {
		const [, i] = heap[0]!;
		const last = heap.pop()!;
		for (let k = 0; heap.length > 0;) {
			let child = 2 * k + 1;
			if (child + 1 < heap.length && heap[child + 1]![0] < heap[child]![0]) child++;
			if (child >= heap.length || heap[child]![0] >= last[0]) {
				heap[k] = last;
				break;
			}
			heap[k] = heap[child]!;
			k = child;
		}
		if (i === to) break;
		forEachJoined(mesh, i, (j) => {
			if (cameFrom.has(j) || !inside(j)) return;
			cameFrom.set(j, i);
			const item: [number, number] = [apart(j), j];
			let k = heap.push(item) - 1;
			while (k > 0) {
				const up = (k - 1) >> 1;
				if (heap[up]![0] <= item[0]) break;
				heap[k] = heap[up]!;
				k = up;
			}
			heap[k] = item;
		});
	}
	const way: number[] = [];
	for (let i = to; i >= 0; i = cameFrom.get(i)!) way.push(i);
	return way.reverse();
}

/** The cells round a pole. */
function cellsAtPole(grid: CubeSphereGrid, side: 1 | -1): number[] {
	const cell = grid.cellOf(0, 0, side);
	return [cell, cell - 1, cell - grid.size, cell - grid.size - 1];
}

/**
 * The areas above each level, as polygons with holes, simplified by
 * `tolerance` degrees. With `cells`, only the ground about those is looked at,
 * and the field must lie below the levels everywhere else.
 */
export function traceAreaLevelsOnSphere(
	grid: CubeSphereGrid,
	values: Float32Array,
	levels: readonly number[],
	tolerance: number,
	cells?: readonly number[]
): Map<number, TracedPolygon[]> {
	const mesh = meshOf(grid);
	const sorted = [...levels].sort((a, b) => a - b);
	const out = new Map<number, TracedPolygon[]>();
	if (sorted.length === 0) return out;
	const traced = traceLoops(mesh, values, sorted, cells);
	const down = cells ? undefined : groundsDown(mesh, values, sorted);
	for (let n = sorted.length - 1; n >= 0; n--) {
		const loops = traced[n]!;
		const level = sorted[n]!;
		const nameOf = down ? down(n) : groundsAmong(mesh, values, level, cells!);
		const above = (edge: number): number => {
			const [a, b] = endsOf(mesh, edge);
			return values[a]! > level ? a : b;
		};
		const rings = new Map<number, Ring[]>();
		for (const loop of loops) {
			const ring = draw(mesh, values, level, loop, tolerance);
			if (!ring) continue;
			const name = nameOf(above(loop[0]!));
			const own = rings.get(name);
			if (own) own.push(ring);
			else rings.set(name, [ring]);
		}
		const atPole = (name: number, side: 1 | -1): number | undefined =>
			cellsAtPole(grid, side).find((i) => values[i]! > level && nameOf(i) === name);
		if (!cells) {
			// Ground over a whole planet has no ring to be found by.
			const [cell] = cellsAtPole(grid, 1);
			if (values[cell!]! > level && !rings.has(nameOf(cell!))) rings.set(nameOf(cell!), []);
		}
		const polygons: TracedPolygon[] = [];
		for (const [name, own] of rings) {
			const holes = own.filter(
				({ turns, area, line }) => turns === 0 && area < 0 && line.length > 2
			);
			let outer = own.find(({ turns, area }) => turns === 0 && area > 0)?.line;
			const shores = holes.map(({ line }) => closeLoop(line));
			const south = own.find(({ turns }) => turns > 0);
			const north = own.find(({ turns }) => turns < 0);
			if (outer) shores.unshift(closeLoop(outer));
			else {
				const from = south ? above(south.start) : atPole(name, -1);
				const to = north ? above(north.start) : atPole(name, 1);
				if (from === undefined || to === undefined) continue;
				const way = wayThrough(mesh, (i) => values[i]! > level, from, to);
				outer = opened(grid, way, south?.line, north?.line);
				if (north) shores.unshift(north.line);
				if (south) shores.unshift(south.line);
			}
			if (outer.length < 3) continue;
			polygons.push({
				rings: [
					closeLoop(outer),
					...within(
						outer,
						holes.map(({ line }) => line)
					).map(closeLoop)
				],
				shores,
				anchor: lowest(outer)
			});
		}
		polygons.sort((a, b) => a.anchor[1] - b.anchor[1] || a.anchor[0] - b.anchor[0]);
		out.set(level, polygons);
	}
	return new Map([...out].reverse());
}

/** `traceAreaLevelsOnSphere` at one level. */
export function traceAreasOnSphere(
	grid: CubeSphereGrid,
	values: Float32Array,
	level: number,
	tolerance: number,
	cells?: readonly number[]
): TracedPolygon[] {
	return traceAreaLevelsOnSphere(grid, values, [level], tolerance, cells).get(level) ?? [];
}

/**
 * The outer ring of an area that runs right round the world: along its
 * southern border, or the pole, eastwards; up the way through it; back along
 * its northern border; and down the same way.
 */
function opened(
	grid: CubeSphereGrid,
	way: number[],
	south: Position[] | undefined,
	north: Position[] | undefined
): Position[] {
	const path: Position[] = [];
	const place: Position = [0, 0];
	let lon = south ? south[0]![0] : grid.lonLatOf(way[0]!, place)[0];
	for (const i of way) {
		const [x, y] = grid.lonLatOf(i, place);
		lon = beside(x, lon);
		path.push([lon, y]);
	}
	const first = path[0]![0];
	const low: Position[] = south ?? [
		[first, -90],
		[first + 360, -90]
	];
	const high: Position[] = north ?? [
		[lon + 360, 90],
		[lon, 90]
	];
	// Both borders are met where the way does, a turn further on at its other end.
	const turn = beside(high[0]![0], lon + 360) - high[0]![0];
	return centred([
		...low.map(([x, y]): Position => [x, y]),
		...path.map(([x, y]): Position => [x + 360, y]),
		...high.map(([x, y]): Position => [x + turn, y]),
		...path.reverse()
	]);
}

/** Holes turned by whole turns to where they lie in their outer ring. */
function within(outer: Position[], holes: Position[][]): Position[][] {
	if (holes.length === 0) return holes;
	let min = Infinity;
	let max = -Infinity;
	for (const [, y] of outer) {
		if (y < min) min = y;
		if (y > max) max = y;
	}
	const index = ringIndex(outer, min, max);
	return holes.map((hole) => {
		const turns = [0, -360, 360].find((t) =>
			inIndexedRing(outer, index, hole[0]![0] + t, hole[0]![1])
		);
		return turns ? hole.map(([x, y]): Position => [x + turns, y]) : hole;
	});
}

function lowest(ring: Position[]): Position {
	let best = ring[0]!;
	for (const p of ring) if (p[1] < best[1] || (p[1] === best[1] && p[0] < best[0])) best = p;
	return [beside(best[0], 0), best[1]];
}

/** The lines at each level, simplified: each closed, or ending a whole turn from where it began. */
export function traceLinesOnSphere(
	grid: CubeSphereGrid,
	values: Float32Array,
	levels: readonly number[],
	tolerance: number
): Map<number, Position[][]> {
	const mesh = meshOf(grid);
	const sorted = [...levels].sort((a, b) => a - b);
	const out = new Map<number, Position[][]>();
	if (sorted.length === 0) return out;
	traceLoops(mesh, values, sorted).forEach((loops, n) => {
		const lines: Position[][] = [];
		for (const loop of loops) {
			const ring = draw(mesh, values, sorted[n]!, loop, tolerance);
			if (ring) lines.push(ring.turns === 0 ? closeLoop(ring.line) : ring.line);
		}
		out.set(sorted[n]!, lines);
	});
	return out;
}
