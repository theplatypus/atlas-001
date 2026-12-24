import { Delaunay } from 'd3-delaunay';
import { KM_PER_DEGREE } from '../fields/lonLatGrid.js';
import type { LatticePoints } from './points.js';
import type { WorldExtent } from '../model/types.js';
import { lonDelta, spansGlobe } from '../model/types.js';
import { hypot } from '../geometry/hypot.js';

/** Degrees either side of the antimeridian copied across it, so a planet's graph closes. */
const SEAM_BAND = 12;
/** An edge longer than this many times the coarser end's spacing crosses ground outside the domain. */
const LONGEST_EDGE = 3;

/**
 * The points' neighbours: a Delaunay triangulation, as compact adjacency.
 *
 * `neighbors[offsets[i] .. offsets[i + 1])` are point i's neighbours, with
 * the edge's length in km and unit direction (east, north) from i in the
 * parallel arrays, and `edgeOf` naming the undirected edge. Each undirected
 * edge is listed once in `edgeA`/`edgeB`; `triangles` lists the triangles,
 * three edge indices each, for chaining ridges across them.
 */
export interface PointGraph {
	count: number;
	offsets: Int32Array;
	neighbors: Int32Array;
	lengthKm: Float32Array;
	dirX: Float32Array;
	dirY: Float32Array;
	edgeOf: Int32Array;
	edgeA: Int32Array;
	edgeB: Int32Array;
	triangles: Int32Array;
}

/** Distance in km and direction between two points, the short way round. */
export function offsetKm(ax: number, ay: number, bx: number, by: number): [number, number] {
	const midLat = ((ay + by) / 2) * (Math.PI / 180);
	return [lonDelta(ax, bx) * Math.cos(midLat) * KM_PER_DEGREE, (by - ay) * KM_PER_DEGREE];
}

export function buildGraph(points: LatticePoints, extent: WorldExtent): PointGraph {
	const n = points.count;
	const globe = spansGlobe(extent);
	// On a planet, the points near the antimeridian are copied across it so
	// the triangulation joins up; each copy stands for its original.
	const source: number[] = [];
	const coords: number[] = [];
	for (let i = 0; i < n; i++) {
		coords.push(points.x[i]!, points.y[i]!);
		source.push(i);
	}
	if (globe) {
		for (let i = 0; i < n; i++) {
			const x = points.x[i]!;
			if (x < extent.minX + SEAM_BAND) {
				coords.push(x + 360, points.y[i]!);
				source.push(i);
			} else if (x > extent.maxX - SEAM_BAND) {
				coords.push(x - 360, points.y[i]!);
				source.push(i);
			}
		}
	}

	// A triangulation of p points has fewer than 3p edges and 2p triangles.
	const edgeA = new Int32Array(3 * source.length);
	const edgeB = new Int32Array(3 * source.length);
	/** Each edge's offset from `edgeA` to `edgeB`, km. */
	const edgeX = new Float64Array(3 * source.length);
	const edgeY = new Float64Array(3 * source.length);
	const triangles = new Int32Array(6 * source.length);
	let m = 0;
	let corners = 0;
	if (n >= 3) {
		const delaunay = new Delaunay(Float64Array.from(coords));
		const tri = delaunay.triangles;
		const half = delaunay.halfedges;
		const total = source.length;
		const copied = new Uint8Array(n);
		for (let g = n; g < total; g++) copied[source[g]!] = 1;
		// Edges near the seam are met from both sides: they are found by
		// their originals' pair. Elsewhere each half-edge pair is one edge.
		const seam = new Map<number, number>();
		const keyOf = (a: number, b: number): number => (a < b ? a * n + b : b * n + a);
		const make = (a: number, b: number): number => {
			const [dx, dy] = offsetKm(points.x[a]!, points.y[a]!, points.x[b]!, points.y[b]!);
			const limit = LONGEST_EDGE * Math.max(points.spacingKm[a]!, points.spacingKm[b]!);
			if (dx * dx + dy * dy > limit * limit) return -1;
			edgeA[m] = a;
			edgeB[m] = b;
			edgeX[m] = dx;
			edgeY[m] = dy;
			return m++;
		};
		const UNSET = -3;
		const edgeOfHalf = new Int32Array(tri.length).fill(UNSET);
		const next = (e: number): number => (e % 3 === 2 ? e - 2 : e + 1);
		for (let pass = 0; pass < 2; pass++) {
			for (let e = 0; e < tri.length; e++) {
				if (edgeOfHalf[e] !== UNSET) continue;
				const ga = tri[e]!;
				const gb = tri[next(e)]!;
				const bothCopies = ga >= n && gb >= n;
				// Copies' own edges wait for the originals'.
				if (bothCopies !== (pass === 1)) continue;
				const a = source[ga]!;
				const b = source[gb]!;
				let index: number;
				if (a === b) index = -1;
				else if (!copied[a] || !copied[b]) index = make(a, b);
				else {
					const key = keyOf(a, b);
					const known = seam.get(key);
					if (known !== undefined) index = known;
					else if (bothCopies) index = -2;
					else {
						index = make(a, b);
						seam.set(key, index);
					}
				}
				edgeOfHalf[e] = index;
				const opposite = half[e]!;
				if (opposite >= 0) edgeOfHalf[opposite] = index;
			}
		}
		const seen = new Set<string>();
		for (let t = 0; t < tri.length; t += 3) {
			const a = tri[t]!;
			const b = tri[t + 1]!;
			const c = tri[t + 2]!;
			if (a >= n && b >= n && c >= n) continue;
			const ab = edgeOfHalf[t]!;
			const bc = edgeOfHalf[t + 1]!;
			const ca = edgeOfHalf[t + 2]!;
			if (ab < 0 || bc < 0 || ca < 0) continue;
			if (a >= n || b >= n || c >= n) {
				// A triangle across the seam is listed from both sides.
				const key = [ab, bc, ca].sort((p, q) => p - q).join(',');
				if (seen.has(key)) continue;
				seen.add(key);
			}
			triangles[corners++] = ab;
			triangles[corners++] = bc;
			triangles[corners++] = ca;
		}
	}

	const degree = new Int32Array(n + 1);
	for (let e = 0; e < m; e++) {
		degree[edgeA[e]!]!++;
		degree[edgeB[e]!]!++;
	}
	const offsets = new Int32Array(n + 1);
	for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i]! + degree[i]!;
	const fill = offsets.slice(0, n);
	const neighbors = new Int32Array(2 * m);
	const lengthKm = new Float32Array(2 * m);
	const dirX = new Float32Array(2 * m);
	const dirY = new Float32Array(2 * m);
	const edgeOf = new Int32Array(2 * m);
	for (let e = 0; e < m; e++) {
		const a = edgeA[e]!;
		const b = edgeB[e]!;
		const dx = edgeX[e]!;
		const dy = edgeY[e]!;
		const length = Math.max(hypot(dx, dy), 1e-6);
		const sa = fill[a]!++;
		neighbors[sa] = b;
		lengthKm[sa] = length;
		dirX[sa] = dx / length;
		dirY[sa] = dy / length;
		edgeOf[sa] = e;
		const sb = fill[b]!++;
		neighbors[sb] = a;
		lengthKm[sb] = length;
		dirX[sb] = -dx / length;
		dirY[sb] = -dy / length;
		edgeOf[sb] = e;
	}
	// Each node's neighbours in index order, so every walk over them is the
	// same whatever order the triangulation listed them in.
	for (let i = 0; i < n; i++)
		sortSlots(offsets[i]!, offsets[i + 1]!, neighbors, lengthKm, dirX, dirY, edgeOf);
	return {
		count: n,
		offsets,
		neighbors,
		lengthKm,
		dirX,
		dirY,
		edgeOf,
		edgeA: edgeA.slice(0, m),
		edgeB: edgeB.slice(0, m),
		triangles: triangles.slice(0, corners)
	};
}

function sortSlots(
	from: number,
	to: number,
	neighbors: Int32Array,
	lengthKm: Float32Array,
	dirX: Float32Array,
	dirY: Float32Array,
	edgeOf: Int32Array
): void {
	for (let s = from + 1; s < to; s++) {
		const nb = neighbors[s]!;
		const len = lengthKm[s]!;
		const ddx = dirX[s]!;
		const ddy = dirY[s]!;
		const eo = edgeOf[s]!;
		let t = s - 1;
		while (t >= from && neighbors[t]! > nb) {
			neighbors[t + 1] = neighbors[t]!;
			lengthKm[t + 1] = lengthKm[t]!;
			dirX[t + 1] = dirX[t]!;
			dirY[t + 1] = dirY[t]!;
			edgeOf[t + 1] = edgeOf[t]!;
			t--;
		}
		neighbors[t + 1] = nb;
		lengthKm[t + 1] = len;
		dirX[t + 1] = ddx;
		dirY[t + 1] = ddy;
		edgeOf[t + 1] = eo;
	}
}
