import { arcKm, offsetKm } from './graph.js';
import type { PointGraph } from './graph.js';
import type { LatticePoints } from './points.js';
import type { Drainage } from './solver.js';
import type { SkeletonRidges, SkeletonValleys } from './types.js';
import type { WorldExtent } from '../model/types.js';
import { KM_PER_DEGREE } from '../fields/lonLatGrid.js';
import { lonDelta, spansGlobe } from '../model/types.js';
import { hypot } from '../geometry/hypot.js';
import { cross, dot, lonLatOf, unitVector } from '../geometry/sphericalVoronoi.js';
import type { Vector } from '../geometry/sphericalVoronoi.js';
import { cubeSphereGrid } from '../fields/grid.js';

/** Simplification tolerance, as a share of the local point spacing: valleys, then ridges. */
const SIMPLIFY = 0.3;
const SIMPLIFY_RIDGES = 0.6;
/** Points this mountainous or more gather water that makes valleys. */
const MOUNTAIN_WEIGHT = 0.05;
/** Metres a crest stands at least above the valley beds beside it. */
const CLEARANCE = 1;
/** Ridges divide the catchments of valleys of this order or more. */
const RIDGE_ORDER = 2;
/** Ridges shorter than this many point spacings are dropped. */
const MIN_RIDGE = 2;

export interface ExtractInput {
	graph: PointGraph;
	points: LatticePoints;
	drainage: Drainage;
	/** Bed elevation per point. */
	z: Float64Array;
	/** Crest target per point. */
	target: Float64Array;
	glacial: Float32Array;
	extent: WorldExtent;
	/** Smallest area a stored valley drains, km². */
	storeArea: number;
	/** A crest stands above every valley bed this close to it, km. */
	reachKm: number;
}

export interface Extracted {
	valleys: SkeletonValleys;
	ridges: SkeletonRidges;
}

/**
 * Picks the stored skeleton out of the drainage.
 *
 * Valleys are the drainage edges carrying at least `storeArea`. They are
 * cut into stems, each following its biggest inflow up from its mouth: an
 * outlet, or the parent's point where it joins. Each stem is simplified,
 * keeping its mouth, head and every point where a tributary joins, so a
 * confluence is one anchor that both valleys share.
 *
 * Ridges are the divides between the stems' catchments: an anchor at the
 * middle of each graph edge whose two points drain to different stems,
 * linked across the triangles they share, short ones dropped, the rest
 * simplified.
 */
export function extractSkeleton(input: ExtractInput): Extracted {
	const { graph, points, drainage, z, glacial } = input;
	const n = graph.count;
	const { receiver, order, area, outlet } = drainage;

	// Area gathered on mountainous ground only: the plains round a range
	// carry its valleys out, but start none of their own.
	const gathered = new Float64Array(n);
	for (let i = 0; i < n; i++) {
		gathered[i] = points.weight[i]! > MOUNTAIN_WEIGHT ? points.areaKm2[i]! : 0;
	}
	for (let k = n - 1; k >= 0; k--) {
		const i = order[k]!;
		const r = receiver[i]!;
		if (r >= 0) gathered[r] = gathered[r]! + gathered[i]!;
	}
	const inValley = new Uint8Array(n);
	for (let i = 0; i < n; i++) {
		// What flows in, not the point's own share: a coarse point at the
		// domain's edge is large, but no valley unless water gathers there.
		if (outlet[i] || receiver[i]! < 0) continue;
		const own = points.weight[i]! > MOUNTAIN_WEIGHT ? points.areaKm2[i]! : 0;
		if (gathered[i]! - own >= input.storeArea) inValley[i] = 1;
	}
	// Valley children of each point, in index order.
	const childCount = new Int32Array(n + 1);
	for (let i = 0; i < n; i++) if (inValley[i]) childCount[receiver[i]!]!++;
	const childStart = new Int32Array(n + 1);
	for (let i = 0; i < n; i++) childStart[i + 1] = childStart[i]! + childCount[i]!;
	const children = new Int32Array(childStart[n]!);
	const fill = childStart.slice(0, n);
	for (let i = 0; i < n; i++) if (inValley[i]) children[fill[receiver[i]!]!++] = i;
	const mainChild = new Int32Array(n).fill(-1);
	for (let i = 0; i < n; i++) {
		let best = -1;
		for (let k = childStart[i]!; k < childStart[i + 1]!; k++) {
			const c = children[k]!;
			if (best < 0 || area[c]! > area[best]!) best = c;
		}
		mainChild[i] = best;
	}
	// Strahler order, upstream first.
	const strahler = new Uint8Array(n);
	for (let k = n - 1; k >= 0; k--) {
		const i = order[k]!;
		if (!inValley[i]) continue;
		let top = 0;
		let tops = 0;
		for (let c = childStart[i]!; c < childStart[i + 1]!; c++) {
			const o = strahler[children[c]!]!;
			if (o > top) {
				top = o;
				tops = 1;
			} else if (o === top) tops++;
		}
		strahler[i] = top === 0 ? 1 : Math.min(255, tops >= 2 ? top + 1 : top);
	}

	// Stems, parents before their tributaries.
	const stems: number[][] = [];
	const stemOf = new Int32Array(n).fill(-1);
	for (let k = 0; k < n; k++) {
		const m = order[k]!;
		if (childStart[m + 1]! === childStart[m]!) continue;
		for (let c = childStart[m]!; c < childStart[m + 1]!; c++) {
			const first = children[c]!;
			if (inValley[m] && first === mainChild[m]) continue;
			const chain = [m];
			for (let p = first; p >= 0; p = mainChild[p]!) {
				chain.push(p);
				stemOf[p] = stems.length;
			}
			stems.push(chain);
		}
	}

	// Anchors: what simplification keeps.
	const keep = new Uint8Array(n);
	for (const chain of stems) {
		keep[chain[0]!] = 1;
		keep[chain[chain.length - 1]!] = 1;
	}
	for (const chain of stems) {
		const tolerance = chain.map((p) => SIMPLIFY * points.spacingKm[p]!);
		douglasPeucker(chain, strayFrom(chain, points), tolerance, keep);
	}
	const anchorOf = new Int32Array(n).fill(-1);
	const anchors: number[] = [];
	const addAnchor = (p: number): number => {
		if (anchorOf[p]! < 0) {
			anchorOf[p] = anchors.length;
			anchors.push(p);
		}
		return anchorOf[p]!;
	};
	const down: number[] = [];
	const stem: number[] = [];
	const stemOrder: number[] = [];
	const setAnchor = (a: number, d: number, s: number, o: number): void => {
		while (down.length <= a) {
			down.push(-1);
			stem.push(-1);
			stemOrder.push(0);
		}
		down[a] = d;
		stem[a] = s;
		stemOrder[a] = o;
	};
	for (const chain of stems) {
		const mouth = addAnchor(chain[0]!);
		if (down.length <= mouth) setAnchor(mouth, -1, -1, 0);
		let previous = mouth;
		let name = -1;
		const o = strahler[chain[1]!]!;
		for (let k = 1; k < chain.length; k++) {
			const p = chain[k]!;
			if (!keep[p]) continue;
			const a = addAnchor(p);
			if (name < 0) name = a;
			setAnchor(a, previous, name, o);
			previous = a;
		}
	}
	const count = anchors.length;
	const valleys: SkeletonValleys = {
		count,
		x: new Float64Array(count),
		y: new Float64Array(count),
		z: new Float32Array(count),
		area: new Float32Array(count),
		glacial: new Float32Array(count),
		outlet: new Uint8Array(count),
		down: Int32Array.from(down),
		order: Uint8Array.from(stemOrder),
		stem: Int32Array.from(stem),
		cell: new Int32Array(count * 3)
	};
	for (let a = 0; a < count; a++) {
		const p = anchors[a]!;
		valleys.x[a] = points.x[p]!;
		valleys.y[a] = points.y[p]!;
		valleys.z[a] = z[p]!;
		valleys.area[a] = area[p]!;
		valleys.glacial[a] = glacial[p]!;
		valleys.outlet[a] = outlet[p]! ? 1 : 0;
		valleys.cell[3 * a] = points.cell[3 * p]!;
		valleys.cell[3 * a + 1] = points.cell[3 * p + 1]!;
		valleys.cell[3 * a + 2] = points.cell[3 * p + 2]!;
	}

	const stemRank = Uint8Array.from(stems, (chain) => strahler[chain[1]!]!);
	const ridges = extractRidges(input, inValley, stemOf, stemRank);
	if (points.directions) clearValleysOnSphere(ridges, valleys, input.reachKm);
	else clearValleys(ridges, valleys, input.reachKm);
	return { valleys, ridges };
}

function extractRidges(
	input: ExtractInput,
	inValley: Uint8Array,
	stemOf: Int32Array,
	stemRank: Uint8Array
): SkeletonRidges {
	const { graph, points, drainage, z, target, extent } = input;
	const n = graph.count;
	const { receiver, order, outlet } = drainage;
	// Each point's catchment: the first stem of order `RIDGE_ORDER` or more
	// its water reaches. Smaller valleys are the high ground's own gullies.
	const label = new Int32Array(n).fill(-1);
	for (let k = 0; k < n; k++) {
		const i = order[k]!;
		if (outlet[i]) continue;
		const own = inValley[i] ? stemOf[i]! : -1;
		label[i] =
			own >= 0 && stemRank[own]! >= RIDGE_ORDER
				? own
				: receiver[i]! >= 0
					? label[receiver[i]!]!
					: -1;
	}
	const m = graph.edgeA.length;
	const ridgeOf = new Int32Array(m).fill(-1);
	const edges: number[] = [];
	for (let e = 0; e < m; e++) {
		const a = graph.edgeA[e]!;
		const b = graph.edgeB[e]!;
		if (outlet[a] || outlet[b]) continue;
		if (inValley[a] && inValley[b]) continue;
		if (points.weight[a]! <= MOUNTAIN_WEIGHT && points.weight[b]! <= MOUNTAIN_WEIGHT) continue;
		const la = label[a]!;
		const lb = label[b]!;
		if (la < 0 || lb < 0 || la === lb) continue;
		ridgeOf[e] = edges.length;
		edges.push(e);
	}
	const r = edges.length;
	// Links across shared triangles: two or three divides meet in one. Two
	// graph edges share at most one triangle, so no link comes twice.
	const links: number[] = [];
	const tri = graph.triangles;
	for (let t = 0; t < tri.length; t += 3) {
		const p = ridgeOf[tri[t]!]!;
		const q = ridgeOf[tri[t + 1]!]!;
		const s = ridgeOf[tri[t + 2]!]!;
		const first = p >= 0 ? p : q >= 0 ? q : s;
		const second = p >= 0 ? (q >= 0 ? q : s) : q >= 0 ? s : -1;
		if (first < 0 || second < 0 || first === second) continue;
		links.push(first, second);
		if (p >= 0 && q >= 0 && s >= 0) links.push(first, s);
	}
	// Positions and crests.
	const rx = new Float64Array(r);
	const ry = new Float64Array(r);
	const rz = new Float64Array(r);
	const spacing = new Float64Array(r);
	const globe = spansGlobe(extent);
	const { directions } = points;
	const middles = directions && new Float64Array(3 * r);
	for (let k = 0; k < r; k++) {
		const e = edges[k]!;
		const a = graph.edgeA[e]!;
		const b = graph.edgeB[e]!;
		if (middles) {
			const x = directions[3 * a]! + directions[3 * b]!;
			const y = directions[3 * a + 1]! + directions[3 * b + 1]!;
			const z = directions[3 * a + 2]! + directions[3 * b + 2]!;
			const length = Math.sqrt(x * x + y * y + z * z);
			middles[3 * k] = x / length;
			middles[3 * k + 1] = y / length;
			middles[3 * k + 2] = z / length;
			[rx[k], ry[k]] = lonLatOf([x, y, z]);
		} else {
			let x = points.x[a]! + lonDelta(points.x[a]!, points.x[b]!) / 2;
			if (globe) x = ((((x - extent.minX) % 360) + 360) % 360) + extent.minX;
			rx[k] = x;
			ry[k] = (points.y[a]! + points.y[b]!) / 2;
		}
		rz[k] = Math.max(target[a]!, target[b]!, z[a]!, z[b]!);
		spacing[k] = Math.min(points.spacingKm[a]!, points.spacingKm[b]!);
	}
	// Components, and their lengths.
	const parent = new Int32Array(r);
	for (let k = 0; k < r; k++) parent[k] = k;
	const find = (k: number): number => {
		while (parent[k] !== k) {
			parent[k] = parent[parent[k]!]!;
			k = parent[k]!;
		}
		return k;
	};
	const linkLength = new Float64Array(links.length / 2);
	for (let l = 0; l < links.length; l += 2) {
		const p = links[l]!;
		const q = links[l + 1]!;
		if (middles) linkLength[l / 2] = arcKm(chordBetween(middles, p, q));
		else linkLength[l / 2] = hypot(...offsetKm(rx[p]!, ry[p]!, rx[q]!, ry[q]!));
		const fp = find(p);
		const fq = find(q);
		if (fp !== fq) parent[Math.max(fp, fq)] = Math.min(fp, fq);
	}
	const length = new Float64Array(r);
	const reach = new Float64Array(r).fill(Infinity);
	for (let k = 0; k < r; k++) {
		const root = find(k);
		reach[root] = Math.min(reach[root]!, spacing[k]!);
	}
	for (let l = 0; l < linkLength.length; l++) {
		const root = find(links[2 * l]!);
		length[root] = length[root]! + linkLength[l]!;
	}
	const alive = new Uint8Array(r);
	for (let k = 0; k < r; k++) {
		const root = find(k);
		alive[k] = length[root]! >= MIN_RIDGE * reach[root]! ? 1 : 0;
	}
	// Adjacency of what is left.
	const degree = new Int32Array(r + 1);
	for (let l = 0; l < links.length; l += 2) {
		if (!alive[links[l]!]) continue;
		degree[links[l]!]!++;
		degree[links[l + 1]!]!++;
	}
	const start = new Int32Array(r + 1);
	for (let k = 0; k < r; k++) start[k + 1] = start[k]! + degree[k]!;
	const adjacent = new Int32Array(start[r]!);
	const adjacentLink = new Int32Array(start[r]!);
	const cursor = start.slice(0, r);
	for (let l = 0; l < links.length; l += 2) {
		const p = links[l]!;
		const q = links[l + 1]!;
		if (!alive[p]) continue;
		adjacentLink[cursor[p]!] = l / 2;
		adjacent[cursor[p]!++] = q;
		adjacentLink[cursor[q]!] = l / 2;
		adjacent[cursor[q]!++] = p;
	}
	// Chains between junctions and ends, then the cycles left.
	const used = new Uint8Array(links.length / 2);
	const keep = new Uint8Array(r);
	const chains: number[][] = [];
	const nextUnused = (k: number): number => {
		for (let s = start[k]!; s < start[k + 1]!; s++) if (!used[adjacentLink[s]!]) return s;
		return -1;
	};
	const walk = (from: number, slot: number): number[] => {
		const chain = [from];
		let s = slot;
		for (;;) {
			used[adjacentLink[s]!] = 1;
			const current = adjacent[s]!;
			chain.push(current);
			if (degree[current] !== 2 || current === from) break;
			s = nextUnused(current);
			if (s < 0) break;
		}
		return chain;
	};
	for (let k = 0; k < r; k++) {
		if (!alive[k] || degree[k] === 2 || degree[k] === 0) continue;
		for (let s = nextUnused(k); s >= 0; s = nextUnused(k)) chains.push(walk(k, s));
	}
	for (let k = 0; k < r; k++) {
		if (!alive[k] || degree[k] !== 2) continue;
		const s = nextUnused(k);
		if (s >= 0) chains.push(walk(k, s));
	}
	for (const chain of chains) {
		keep[chain[0]!] = 1;
		keep[chain[chain.length - 1]!] = 1;
		const places = { x: rx, y: ry, ...(middles ? { directions: middles } : {}) };
		const tolerance = chain.map((k) => SIMPLIFY_RIDGES * spacing[k]!);
		douglasPeucker(chain, strayFrom(chain, places), tolerance, keep);
	}
	const index = new Int32Array(r).fill(-1);
	let count = 0;
	for (let k = 0; k < r; k++) if (keep[k]) index[k] = count++;
	const out: SkeletonRidges = {
		count,
		x: new Float64Array(count),
		y: new Float64Array(count),
		z: new Float32Array(count),
		cells: new Int32Array(count * 6),
		links: new Int32Array(0),
		linkRidge: new Int32Array(0)
	};
	for (let k = 0; k < r; k++) {
		const a = index[k]!;
		if (a < 0) continue;
		out.x[a] = rx[k]!;
		out.y[a] = ry[k]!;
		out.z[a] = rz[k]!;
		const e = edges[k]!;
		let p = graph.edgeA[e]!;
		let q = graph.edgeB[e]!;
		if (compareCells(points.cell, p, q) > 0) [p, q] = [q, p];
		for (let c = 0; c < 3; c++) {
			out.cells[6 * a + c] = points.cell[3 * p + c]!;
			out.cells[6 * a + 3 + c] = points.cell[3 * q + c]!;
		}
	}
	const outLinks: number[] = [];
	const outRidge: number[] = [];
	for (const chain of chains) {
		const kept = chain.filter((k) => keep[k]).map((k) => index[k]!);
		for (let s = 1; s < kept.length; s++) {
			if (kept[s - 1] === kept[s]) continue;
			outLinks.push(kept[s - 1]!, kept[s]!);
			outRidge.push(kept[0]!);
		}
	}
	out.links = Int32Array.from(outLinks);
	out.linkRidge = Int32Array.from(outRidge);
	return out;
}

function compareCells(cell: Int32Array, p: number, q: number): number {
	for (let c = 0; c < 3; c++) {
		const d = cell[3 * p + c]! - cell[3 * q + c]!;
		if (d !== 0) return d;
	}
	return 0;
}

/** Points of the ground, with their unit vectors on a cube-sphere. */
type Places = Pick<LatticePoints, 'x' | 'y' | 'directions'>;

/** The straight line between two unit vectors of a list, in radii. */
function chordBetween(directions: Float64Array, p: number, q: number): number {
	const dx = directions[3 * p]! - directions[3 * q]!;
	const dy = directions[3 * p + 1]! - directions[3 * q + 1]!;
	const dz = directions[3 * p + 2]! - directions[3 * q + 2]!;
	return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** From two points of a chain, how far a third lies from the line between them, km. */
type Stray = (a: number, b: number) => (k: number) => number;

function strayFrom(chain: number[], { x, y, directions }: Places): Stray {
	if (directions) return strayOnSphere(chain, directions);
	const xs = new Float64Array(chain.length);
	const ys = new Float64Array(chain.length);
	const ox = x[chain[0]!]!;
	const oy = y[chain[0]!]!;
	for (let k = 0; k < chain.length; k++) {
		const [dx, dy] = offsetKm(ox, oy, x[chain[k]!]!, y[chain[k]!]!);
		xs[k] = dx;
		ys[k] = dy;
	}
	return (a, b) => {
		const ax = xs[a]!;
		const ay = ys[a]!;
		const dx = xs[b]! - ax;
		const dy = ys[b]! - ay;
		const len2 = dx * dx + dy * dy;
		return (k) => {
			const px = xs[k]! - ax;
			const py = ys[k]! - ay;
			let t = len2 > 0 ? (px * dx + py * dy) / len2 : 0;
			t = Math.max(0, Math.min(1, t));
			return hypot(px - t * dx, py - t * dy);
		};
	};
}

/** From great circles, however long: how far a place lies from the plane of one. */
function strayOnSphere(chain: number[], directions: Float64Array): Stray {
	const at = (k: number): Vector => {
		const p = 3 * chain[k]!;
		return [directions[p]!, directions[p + 1]!, directions[p + 2]!];
	};
	return (a, b) => {
		const from = at(a);
		const to = at(b);
		const square = cross(from, to);
		const length = Math.sqrt(dot(square, square));
		return (k) => {
			const place = at(k);
			const beside =
				length > 1e-12 &&
				dot(cross(from, place), square) >= 0 &&
				dot(cross(place, to), square) >= 0;
			if (beside) return arcKm(Math.abs(dot(place, square)) / length);
			// Past one end, or both ends are one.
			const p = chain[k]!;
			return arcKm(
				Math.min(chordBetween(directions, p, chain[a]!), chordBetween(directions, p, chain[b]!))
			);
		};
	};
}

/**
 * Keeps the points of a line that stray from the straight one between kept
 * ones by more than their tolerance. Points already kept split it first.
 */
function douglasPeucker(
	chain: number[],
	stray: Stray,
	tolerance: number[],
	keep: Uint8Array
): void {
	const last = chain.length - 1;
	if (last < 2) return;
	const stack: number[] = [];
	let from = 0;
	for (let k = 1; k <= last; k++) {
		if (keep[chain[k]!] || k === last) {
			stack.push(from, k);
			from = k;
		}
	}
	while (stack.length > 0) {
		const b = stack.pop()!;
		const a = stack.pop()!;
		if (b - a < 2) continue;
		const strayed = stray(a, b);
		let worst = -1;
		let worstExcess = 0;
		for (let k = a + 1; k < b; k++) {
			const excess = strayed(k) - tolerance[k]!;
			if (excess > worstExcess) {
				worstExcess = excess;
				worst = k;
			}
		}
		if (worst < 0) continue;
		keep[chain[worst]!] = 1;
		stack.push(a, worst, worst, b);
	}
}

/**
 * Raises each crest above the beds of the valleys within `reachKm` of it: a
 * ridge between points can stand lower than a valley climbing past its end.
 */
function clearValleys(ridges: SkeletonRidges, valleys: SkeletonValleys, reachKm: number): void {
	if (ridges.count === 0 || valleys.count === 0) return;
	const size = reachKm / KM_PER_DEGREE;
	// The anchors by cell of a grid over them: the first of each, then each one's next.
	let minCol = Infinity;
	let maxCol = -Infinity;
	let minRow = Infinity;
	let maxRow = -Infinity;
	for (let a = 0; a < valleys.count; a++) {
		const col = Math.floor(valleys.x[a]! / size);
		const row = Math.floor(valleys.y[a]! / size);
		minCol = Math.min(minCol, col);
		maxCol = Math.max(maxCol, col);
		minRow = Math.min(minRow, row);
		maxRow = Math.max(maxRow, row);
	}
	const cols = maxCol - minCol + 1;
	const heads = new Int32Array(cols * (maxRow - minRow + 1)).fill(-1);
	const nexts = new Int32Array(valleys.count);
	for (let a = 0; a < valleys.count; a++) {
		const cell =
			(Math.floor(valleys.y[a]! / size) - minRow) * cols +
			(Math.floor(valleys.x[a]! / size) - minCol);
		nexts[a] = heads[cell]!;
		heads[cell] = a;
	}
	for (let r = 0; r < ridges.count; r++) {
		const x = ridges.x[r]!;
		const y = ridges.y[r]!;
		// Longitude cells shrink towards the poles: look as many across as it takes.
		const across = Math.ceil(1 / Math.max(Math.cos((y * Math.PI) / 180), 0.05));
		const col = Math.floor(x / size);
		const row = Math.floor(y / size);
		let highest = ridges.z[r]!;
		const west = Math.max(col - across, minCol);
		const east = Math.min(col + across, maxCol);
		for (let j = Math.max(row - 1, minRow); j <= Math.min(row + 1, maxRow); j++) {
			for (let i = west; i <= east; i++) {
				for (let a = heads[(j - minRow) * cols + i - minCol]!; a >= 0; a = nexts[a]!) {
					// Only an anchor that would raise the crest is worth measuring.
					if (!(valleys.z[a]! + CLEARANCE > highest)) continue;
					const [dx, dy] = offsetKm(x, y, valleys.x[a]!, valleys.y[a]!);
					if (dx * dx + dy * dy > reachKm * reachKm) continue;
					highest = valleys.z[a]! + CLEARANCE;
				}
			}
		}
		ridges.z[r] = highest;
	}
}

/** The same on a cube-sphere, the anchors gathered by the cells of a coarse one. */
function clearValleysOnSphere(
	ridges: SkeletonRidges,
	valleys: SkeletonValleys,
	reachKm: number
): void {
	if (ridges.count === 0 || valleys.count === 0) return;
	// Cells no narrower than the reach, even slanted beside a corner of the cube:
	// what is within reach of a place is in its cell or in one next to it.
	const reach = reachKm / KM_PER_DEGREE;
	const grid = cubeSphereGrid(Math.max(2, Math.min(256, Math.floor((0.55 * 90) / reach))));
	const heads = new Int32Array(grid.cellCount).fill(-1);
	const nexts = new Int32Array(valleys.count);
	const places = new Float64Array(3 * valleys.count);
	for (let a = 0; a < valleys.count; a++) {
		const place = unitVector(valleys.x[a]!, valleys.y[a]!);
		places.set(place, 3 * a);
		const cell = grid.cellOf(...place);
		nexts[a] = heads[cell]!;
		heads[cell] = a;
	}
	for (let r = 0; r < ridges.count; r++) {
		const [x, y, z] = unitVector(ridges.x[r]!, ridges.y[r]!);
		const own = grid.cellOf(x, y, z);
		let highest = ridges.z[r]!;
		for (let d = 0; d <= 8; d++) {
			const cell = grid.edgeNeighbour(own, d);
			if (cell < 0) continue;
			for (let a = heads[cell]!; a >= 0; a = nexts[a]!) {
				if (!(valleys.z[a]! + CLEARANCE > highest)) continue;
				const dx = places[3 * a]! - x;
				const dy = places[3 * a + 1]! - y;
				const dz = places[3 * a + 2]! - z;
				if (arcKm(Math.sqrt(dx * dx + dy * dy + dz * dz)) > reachKm) continue;
				highest = valleys.z[a]! + CLEARANCE;
			}
		}
		ridges.z[r] = highest;
	}
}
