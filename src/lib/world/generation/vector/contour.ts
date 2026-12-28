import type { LonLatPanel } from '../../fields/lonLatGrid.js';
import type { WorldExtent } from '../../model/types.js';
import { pointInRing, ringSignedArea } from '../../geometry/geometry.js';
import type { Position } from '../../geometry/geometry.js';
import { simplifyPolyline } from '../../geometry/simplify.js';

/**
 * Marching squares over a world grid: the lines where a field crosses a value,
 * and the polygons it encloses above that value.
 *
 * Pure and free of the world model, like the other kernels, so it can move to
 * a worker - though at about fifty milliseconds for a planet it has not needed
 * to.
 *
 * Three things make this more than the textbook algorithm, and all three come
 * from the grid being a piece of a world rather than a picture:
 *
 *   - Cell values sit at cell centres, half a cell inside the world's edge. An
 *     extra row and column of samples is placed exactly on the edge, so lines
 *     and shapes reach it instead of stopping half a cell short.
 *   - On a planet the left and right edges are the same meridian. The samples
 *     placed there take the value halfway between the two columns either side
 *     of it, so a line leaving one edge comes back in at the other at exactly
 *     the same latitude. Everything is split at the antimeridian, as GeoJSON
 *     asks, and nothing has to be unwrapped.
 *   - Polygons are closed by a ring of samples beyond the edge that read as
 *     "below the level" and sit at zero distance from it. Land that runs off
 *     the map is then closed along the map's edge - and those edges are marked,
 *     so they are never drawn as coastline.
 *
 * Crossings are placed by linear interpolation along each grid edge, which is
 * where the precision comes from: the line falls where the field actually
 * crosses the value, not on a cell boundary. That is the difference between a
 * coastline traced from the height field and one drawn round blocks of a mask.
 */

/** A panel of the longitude-latitude raster, and what is traced on it. */
export interface ContourGrid extends Pick<LonLatPanel, 'width' | 'height' | 'extent' | 'wrapX'> {
	/** Row-major, row 0 at `extent.minY`, sampled at cell centres. */
	values: Float32Array;
}

/** A traced line, and whether it closes on itself. */
export interface Chain {
	positions: Position[];
	closed: boolean;
}

/** Edge flags, one bit per side of the world a position lies exactly on. */
const WEST = 1;
const EAST = 2;
const SOUTH = 4;
const NORTH = 8;

/**
 * The sample lattice marching squares runs over: the cell centres, a row and
 * column on each edge of the world, and optionally an outside ring.
 */
class Lattice {
	readonly rows: number;
	readonly cols: number;
	readonly xs: Float64Array;
	readonly ys: Float64Array;
	readonly values: Float64Array;

	constructor(grid: ContourGrid, closed: boolean) {
		const { width, height, extent, values } = grid;
		const pad = closed ? 1 : 0;
		this.rows = height + 2 + 2 * pad;
		this.cols = width + 2 + 2 * pad;
		this.xs = new Float64Array(this.cols);
		this.ys = new Float64Array(this.rows);
		this.values = new Float64Array(this.rows * this.cols).fill(-Infinity);

		const spanX = extent.maxX - extent.minX;
		const spanY = extent.maxY - extent.minY;
		for (let j = 0; j < this.cols; j++) {
			const core = j - pad;
			// The outside ring sits at zero distance from the edge it pads.
			if (core <= 0) this.xs[j] = extent.minX;
			else if (core >= width + 1) this.xs[j] = extent.maxX;
			else this.xs[j] = extent.minX + ((core - 0.5) / width) * spanX;
		}
		for (let i = 0; i < this.rows; i++) {
			const core = i - pad;
			if (core <= 0) this.ys[i] = extent.minY;
			else if (core >= height + 1) this.ys[i] = extent.maxY;
			else this.ys[i] = extent.minY + ((core - 0.5) / height) * spanY;
		}

		for (let core = 0; core < height + 2; core++) {
			const row = Math.min(Math.max(core - 1, 0), height - 1) * width;
			const out = (core + pad) * this.cols + pad;
			for (let j = 1; j <= width; j++) this.values[out + j] = values[row + j - 1]!;
			const first = values[row]!;
			const last = values[row + width - 1]!;
			// On a planet the edge is the seam, and the value there is the one
			// halfway across it - the same on both sides, so lines meet.
			const seam = (first + last) / 2;
			this.values[out] = grid.wrapX ? seam : first;
			this.values[out + width + 1] = grid.wrapX ? seam : last;
		}
	}

	/** Position where the field crosses `level` along a lattice edge. */
	crossing(edge: number, level: number): Position {
		const k = edge >> 1;
		const i = (k / this.cols) | 0;
		const j = k - i * this.cols;
		const p = this.values[k]!;
		if (edge & 1) {
			const q = this.values[k + this.cols]!;
			return [this.xs[j]!, along(this.ys[i]!, this.ys[i + 1]!, p, q, level)];
		}
		const q = this.values[k + 1]!;
		return [along(this.xs[j]!, this.xs[j + 1]!, p, q, level), this.ys[i]!];
	}
}

/** Linear interpolation of a crossing; an outside sample pins it to its partner. */
function along(u0: number, u1: number, p: number, q: number, level: number): number {
	if (p === -Infinity) return u1;
	if (q === -Infinity) return u0;
	return u0 + ((level - p) / (q - p)) * (u1 - u0);
}

/**
 * Edge pairs for each corner case. Corners are a (i, j), b (i, j+1),
 * c (i+1, j+1), d (i+1, j); edges 0 = a-b, 1 = b-c, 2 = d-c, 3 = a-d. The
 * index has a bit set for each corner above the level. The two saddles, 5 and
 * 10, are resolved from the cell centre separately.
 */
const PAIRS: ReadonlyArray<readonly number[]> = [
	[],
	[0, 3],
	[0, 1],
	[1, 3],
	[1, 2],
	[],
	[0, 2],
	[2, 3],
	[2, 3],
	[0, 2],
	[],
	[1, 2],
	[1, 3],
	[0, 1],
	[0, 3],
	[]
];

/**
 * Every chain the field draws at each level, in one pass over the grid.
 *
 * One pass for all levels because a cell only spans the few levels between
 * its lowest and highest corner; scanning the grid once per level would cost
 * a planet a million cells per contour.
 */
function traceLattice(lattice: Lattice, levels: readonly number[]): Map<number, Chain[]> {
	const sorted = [...levels].sort((a, b) => a - b);
	const segments = sorted.map(() => [] as number[]);
	const { rows, cols, values } = lattice;

	for (let i = 0; i < rows - 1; i++) {
		for (let j = 0; j < cols - 1; j++) {
			const k = i * cols + j;
			const a = values[k]!;
			const b = values[k + 1]!;
			const c = values[k + cols + 1]!;
			const d = values[k + cols]!;
			const low = Math.min(a, b, c, d);
			const high = Math.max(a, b, c, d);
			if (!(high > low)) continue;
			const edges = [k * 2, (k + 1) * 2 + 1, (k + cols) * 2, k * 2 + 1];

			// First level the cell could straddle, then every one until it no
			// longer does. Inside means strictly above the level.
			let lo = 0;
			let hi = sorted.length;
			while (lo < hi) {
				const mid = (lo + hi) >> 1;
				if (sorted[mid]! < low) lo = mid + 1;
				else hi = mid;
			}
			for (let n = lo; n < sorted.length && sorted[n]! < high; n++) {
				const level = sorted[n]!;
				const index =
					(a > level ? 1 : 0) | (b > level ? 2 : 0) | (c > level ? 4 : 0) | (d > level ? 8 : 0);
				const out = segments[n]!;
				if (index === 5 || index === 10) {
					// A saddle: two corners above, two below, diagonally. The
					// centre decides which pair is joined through the middle.
					// Whichever pair of corners is on the far side of the
					// centre gets cut off: a and c, or b and d.
					const centreInside = (a + b + c + d) / 4 > level;
					const cutAC = index === 5 ? !centreInside : centreInside;
					if (cutAC) out.push(edges[0]!, edges[3]!, edges[1]!, edges[2]!);
					else out.push(edges[0]!, edges[1]!, edges[2]!, edges[3]!);
					continue;
				}
				const pair = PAIRS[index]!;
				if (pair.length === 2) out.push(edges[pair[0]!]!, edges[pair[1]!]!);
			}
		}
	}

	const result = new Map<number, Chain[]>();
	sorted.forEach((level, n) => {
		result.set(
			level,
			stitch(segments[n]!).map((chain) => ({
				closed: chain.closed,
				positions: dedupe(chain.edges.map((edge) => lattice.crossing(edge, level)))
			}))
		);
	});
	return result;
}

/**
 * Joins segments that share a grid edge into chains.
 *
 * Exact, because segments are keyed by the edge they cross rather than by
 * where they cross it: every edge belongs to at most two cells, so each
 * crossing joins at most two segments and the result is a set of simple
 * chains with no floating-point matching anywhere.
 */
function stitch(flat: number[]): Array<{ edges: number[]; closed: boolean }> {
	const count = flat.length / 2;
	const first = new Map<number, number>();
	const second = new Map<number, number>();
	for (let s = 0; s < count; s++) {
		for (const edge of [flat[2 * s]!, flat[2 * s + 1]!]) {
			if (first.has(edge)) second.set(edge, s);
			else first.set(edge, s);
		}
	}
	const otherSegment = (edge: number, s: number): number | undefined => {
		const f = first.get(edge);
		return f === s ? second.get(edge) : f;
	};
	const otherEdge = (s: number, edge: number): number =>
		flat[2 * s] === edge ? flat[2 * s + 1]! : flat[2 * s]!;

	const used = new Uint8Array(count);
	const chains: Array<{ edges: number[]; closed: boolean }> = [];
	for (let s = 0; s < count; s++) {
		if (used[s]) continue;
		used[s] = 1;
		const start = flat[2 * s]!;
		const edges = [start, flat[2 * s + 1]!];
		let closed = false;
		// Forwards from the far end until the chain closes or runs out.
		for (let current = edges[1]!, segment = s; ;) {
			const next = otherSegment(current, segment);
			if (next === undefined || used[next]) break;
			used[next] = 1;
			current = otherEdge(next, current);
			segment = next;
			if (current === start) {
				closed = true;
				break;
			}
			edges.push(current);
		}
		// Then backwards from the start, if it did not close.
		if (!closed) {
			for (let current = start, segment = s; ;) {
				const next = otherSegment(current, segment);
				if (next === undefined || used[next]) break;
				used[next] = 1;
				current = otherEdge(next, current);
				segment = next;
				edges.unshift(current);
			}
		}
		chains.push({ edges, closed });
	}
	return chains;
}

function dedupe(positions: Position[]): Position[] {
	const out: Position[] = [];
	for (const p of positions) {
		const last = out[out.length - 1];
		if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
	}
	return out;
}

/** Which edges of the world a position lies exactly on. */
function sides(p: Position, extent: WorldExtent): number {
	return (
		(p[0] === extent.minX ? WEST : 0) |
		(p[0] === extent.maxX ? EAST : 0) |
		(p[1] === extent.minY ? SOUTH : 0) |
		(p[1] === extent.maxY ? NORTH : 0)
	);
}

export interface TracedPolygon {
	/** Outer ring first, counter-clockwise; holes after it, clockwise. Rings repeat their first point last. */
	rings: Position[][];
	/**
	 * The parts of those rings that are a real boundary of the field, without
	 * the stretches closed along the edge of the world.
	 */
	shores: Position[][];
	/** Lowest corner of the outer ring, for a stable name. */
	anchor: Position;
}

/**
 * Areas where the field is above `level`, as polygons with holes.
 *
 * Nesting is worked out on the exact rings before simplification, since rings
 * from one contour never cross and so one vertex of each is enough to say
 * which contains which. A ring inside an even number of others bounds an area
 * above the level; one inside an odd number bounds a hole in it.
 *
 * @param tolerance simplification, in degrees; 0 keeps every crossing
 */
export function traceAreas(grid: ContourGrid, level: number, tolerance: number): TracedPolygon[] {
	return traceAreaLevels(grid, [level], tolerance).get(level) ?? [];
}

/**
 * `traceAreas` at many levels, in one pass over the grid.
 *
 * The areas above each level, not the bands between them: drawn from the
 * lowest level up, each covers the one before it except where the ground is
 * lower, which is how a stack of them becomes a banded relief map.
 */
export function traceAreaLevels(
	grid: ContourGrid,
	levels: readonly number[],
	tolerance: number
): Map<number, TracedPolygon[]> {
	const out = new Map<number, TracedPolygon[]>();
	for (const [level, chains] of traceLattice(new Lattice(grid, true), levels)) {
		out.set(level, assemble(chains, grid.extent, tolerance));
	}
	return out;
}

/** Rings with at least this many vertices are indexed before they are tested. */
const INDEXED_RING = 256;

/** A ring's edges by latitude band: band `k` lists the edges spanning any of it. */
export interface RingIndex {
	minY: number;
	bandHeight: number;
	starts: Int32Array;
	edges: Int32Array;
}

/** Edge `i` joins vertex `i` and the one before it, as `pointInRing` reads them. */
export function ringIndex(ring: Position[], minY: number, maxY: number): RingIndex {
	const n = ring.length;
	const bands = Math.max(1, Math.min(4096, Math.ceil(n / 8)));
	const bandHeight = (maxY - minY) / bands || 1;
	const band = (y: number) => Math.min(bands - 1, Math.max(0, Math.floor((y - minY) / bandHeight)));
	const counts = new Int32Array(bands + 1);
	for (let i = 0, j = n - 1; i < n; j = i++) {
		const lo = band(Math.min(ring[i]![1], ring[j]![1]));
		const hi = band(Math.max(ring[i]![1], ring[j]![1]));
		for (let k = lo; k <= hi; k++) counts[k + 1]!++;
	}
	for (let k = 0; k < bands; k++) counts[k + 1]! += counts[k]!;
	const fill = counts.slice(0, bands);
	const edges = new Int32Array(counts[bands]!);
	for (let i = 0, j = n - 1; i < n; j = i++) {
		const lo = band(Math.min(ring[i]![1], ring[j]![1]));
		const hi = band(Math.max(ring[i]![1], ring[j]![1]));
		for (let k = lo; k <= hi; k++) edges[fill[k]!++] = i;
	}
	return { minY, bandHeight, starts: counts, edges };
}

/**
 * `pointInRing`, testing only the edges of the probe's band: every edge it
 * leaves out lies wholly above or below the probe and could not flip the
 * answer, and the ones it tests are tested exactly as there.
 */
export function inIndexedRing(ring: Position[], index: RingIndex, x: number, y: number): boolean {
	const bands = index.starts.length - 1;
	const k = Math.floor((y - index.minY) / index.bandHeight);
	if (k < 0 || k >= bands) return pointInRing(ring, x, y);
	const n = ring.length;
	let inside = false;
	for (let e = index.starts[k]!; e < index.starts[k + 1]!; e++) {
		const i = index.edges[e]!;
		const a = ring[i]!;
		const b = ring[i === 0 ? n - 1 : i - 1]!;
		if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) {
			inside = !inside;
		}
	}
	return inside;
}

/** Closed chains at one level, nested into polygons with holes and simplified. */
function assemble(chains: Chain[], extent: WorldExtent, tolerance: number): TracedPolygon[] {
	const rings = chains
		.filter((chain) => chain.closed && chain.positions.length >= 3)
		.map((chain) => chain.positions);

	const bounds = rings.map((ring) => {
		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;
		for (const [x, y] of ring) {
			if (x < minX) minX = x;
			if (y < minY) minY = y;
			if (x > maxX) maxX = x;
			if (y > maxY) maxY = y;
		}
		return { minX, minY, maxX, maxY };
	});
	// One probe per ring, preferring a vertex off the world's edge: rings can
	// run along the same stretch of edge, but never share an interior crossing.
	const probes = rings.map((ring) => ring.find((p) => sides(p, extent) === 0) ?? ring[0]!);
	// A long ring is asked about many others - a coast about every lake and
	// island inside it - so its edges are indexed by latitude band.
	const indexes = new Map<number, RingIndex>();
	const contains = (outer: number, inner: number): boolean => {
		const a = bounds[outer]!;
		const b = bounds[inner]!;
		if (b.minX < a.minX || b.maxX > a.maxX || b.minY < a.minY || b.maxY > a.maxY) return false;
		const [x, y] = probes[inner]!;
		const ring = rings[outer]!;
		if (ring.length < INDEXED_RING) return pointInRing(ring, x, y);
		let index = indexes.get(outer);
		if (!index) indexes.set(outer, (index = ringIndex(ring, a.minY, a.maxY)));
		return inIndexedRing(ring, index, x, y);
	};
	const depth = rings.map((_, r) =>
		rings.reduce((n, _ring, o) => (o !== r && contains(o, r) ? n + 1 : n), 0)
	);

	const simplified = rings.map((ring) =>
		simplifyPolyline(ring, true, tolerance, (i) => {
			const here = sides(ring[i]!, extent);
			if (here === 0) return false;
			const before = sides(ring[(i - 1 + ring.length) % ring.length]!, extent);
			const after = sides(ring[(i + 1) % ring.length]!, extent);
			// Mid-run along an edge is free to go; where the shape meets or
			// leaves the edge, or turns a corner of the world, is not.
			return (before & here & after) === 0;
		})
	);

	const polygons: TracedPolygon[] = [];
	rings.forEach((_, r) => {
		if (depth[r]! % 2 !== 0) return;
		const outer = oriented(simplified[r]!, true);
		if (outer.length < 3) return;
		const holes = rings
			.map((_ring, h) => h)
			.filter((h) => depth[h] === depth[r]! + 1 && contains(r, h))
			.map((h) => oriented(simplified[h]!, false))
			.filter((hole) => hole.length >= 3);
		const ringsOut = [outer, ...holes];
		let anchor = outer[0]!;
		for (const p of outer)
			if (p[1] < anchor[1] || (p[1] === anchor[1] && p[0] < anchor[0])) anchor = p;
		polygons.push({
			rings: ringsOut.map(closeLoop),
			shores: ringsOut.flatMap((ring) => shoreline(ring, extent)),
			anchor
		});
	});
	polygons.sort((a, b) => a.anchor[1] - b.anchor[1] || a.anchor[0] - b.anchor[0]);
	return polygons;
}

/** A ring turned the way GeoJSON asks: outer rings counter-clockwise, holes clockwise. */
function oriented(ring: Position[], counterClockwise: boolean): Position[] {
	return ringSignedArea(ring) > 0 === counterClockwise ? ring : [...ring].reverse();
}

export function closeLoop(ring: Position[]): Position[] {
	return [...ring, ring[0]!];
}

/**
 * The stretches of a ring that are real boundary, without the edges that only
 * close it along the side of the world. A ring touching no edge is returned
 * whole and closed.
 */
function shoreline(ring: Position[], extent: WorldExtent): Position[][] {
	const n = ring.length;
	const border = (i: number): boolean =>
		(sides(ring[i]!, extent) & sides(ring[(i + 1) % n]!, extent)) !== 0;
	const start = Array.from({ length: n }, (_, i) => i).find((i) => border(i));
	if (start === undefined) return [closeLoop(ring)];
	const out: Position[][] = [];
	let run: Position[] = [];
	for (let step = 1; step <= n; step++) {
		const i = (start + step) % n;
		if (border(i)) {
			// The previous edge already ended the run at this edge's start.
			if (run.length >= 2) out.push(run);
			run = [];
		} else {
			if (run.length === 0) run.push(ring[i]!);
			run.push(ring[(i + 1) % n]!);
		}
	}
	if (run.length >= 2) out.push(run);
	return out;
}

/**
 * Lines where the field crosses each level, simplified.
 *
 * Open lines run to the edge of the world; on a planet they stop at the seam
 * and resume on the other side at the same latitude.
 *
 * @param tolerance simplification, in degrees; 0 keeps every crossing
 */
export function traceLines(
	grid: ContourGrid,
	levels: readonly number[],
	tolerance: number
): Map<number, Position[][]> {
	const traced = traceLattice(new Lattice(grid, false), levels);
	const out = new Map<number, Position[][]>();
	for (const [level, chains] of traced) {
		out.set(
			level,
			chains
				.filter((chain) => chain.positions.length >= 2)
				.map((chain) => {
					const line = simplifyPolyline(chain.positions, chain.closed, tolerance);
					return chain.closed ? closeLoop(line) : line;
				})
		);
	}
	return out;
}
