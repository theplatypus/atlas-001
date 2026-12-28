import type { Position } from '../../geometry/geometry.js';
import { hypot } from '../../geometry/hypot.js';

/**
 * What is done to a river's line the same way wherever its points are taken:
 * as longitudes and latitudes on a map, or as places in space on a planet,
 * whose lines are then straight whichever way they run, over a pole too.
 */

/** A point of a line: a position on a map, or a place in space. */
export type Point = Position | Vector;
/** A place on a planet, in degrees of arc from its middle: the radius is 180 / pi. */
export type Vector = [number, number, number];

/** `a` times `p` and `b` times `q`, added. */
export function blend<P extends Point>(p: P, a: number, q: P, b: number): P {
	const x = p[0] * a + q[0] * b;
	const y = p[1] * a + q[1] * b;
	return (p.length === 2 ? [x, y] : [x, y, p[2]! * a + (q as Vector)[2] * b]) as P;
}

/** The place `t` of the way from one point to another. */
export function along<P extends Point>(p: P, q: P, t: number): P {
	const x = p[0] + (q[0] - p[0]) * t;
	const y = p[1] + (q[1] - p[1]) * t;
	return (p.length === 2 ? [x, y] : [x, y, p[2]! + ((q as Vector)[2] - p[2]!) * t]) as P;
}

/** The straight distance between two points. */
export function gap(p: Point, q: Point): number {
	const dx = q[0] - p[0];
	const dy = q[1] - p[1];
	if (p.length === 2) return hypot(dx, dy);
	const dz = (q as Vector)[2] - p[2];
	return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** A line with every segment longer than `most` split evenly into shorter ones. */
export function subdivide<P extends Point>(line: P[], most: number): P[] {
	const out: P[] = line.length > 0 ? [line[0]!] : [];
	for (let i = 1; i < line.length; i++) {
		const a = line[i - 1]!;
		const b = line[i]!;
		const pieces = Math.ceil(gap(a, b) / (0.9 * most));
		for (let k = 1; k < pieces; k++) {
			const x = a[0] + ((b[0] - a[0]) * k) / pieces;
			const y = a[1] + ((b[1] - a[1]) * k) / pieces;
			out.push(
				(a.length === 2 ? [x, y] : [x, y, a[2]! + (((b as Vector)[2] - a[2]!) * k) / pieces]) as P
			);
		}
		out.push(b);
	}
	return out;
}

/**
 * A line moved to start at `a` and end at `b`: each end shifted all the way
 * there, the shift fading out along the line over four times its size, and
 * at least `reach`, but never past the middle.
 */
export function meetEnds<P extends Point>(line: P[], a: P, b: P, reach: number): P[] {
	if (line.length < 2) return [a, b];
	const along = [0];
	for (let i = 1; i < line.length; i++) along.push(along[i - 1]! + gap(line[i - 1]!, line[i]!));
	const total = along[along.length - 1]!;
	const shift = (from: P, to: P) => {
		const by = [to[0] - from[0], to[1] - from[1], (to[2] ?? 0) - (from[2] ?? 0)];
		return { by, length: Math.min(total / 2, Math.max(reach, 4 * gap(from, to))) };
	};
	const head = shift(line[0]!, a);
	const tail = shift(line[line.length - 1]!, b);
	return line.map((p, i) => {
		const s = along[i]!;
		const fa = head.length > 0 ? Math.max(0, 1 - s / head.length) : i === 0 ? 1 : 0;
		const fb =
			tail.length > 0 ? Math.max(0, 1 - (total - s) / tail.length) : i === line.length - 1 ? 1 : 0;
		return p.map((v, n) => v + head.by[n]! * fa + tail.by[n]! * fb) as P;
	});
}

/**
 * A river's cell path smoothed in one piece, with the places its nodes end
 * up on the smooth line.
 *
 * The cell path is a staircase of single-cell steps in eight directions;
 * smoothed as it is, every step shows as a corner. So it is first
 * straightened by `straighten`, between nodes, leaving only its real
 * turns, which Chaikin corner cutting then rounds. Cutting moves a node's
 * vertex off the line, but the midpoint of the two points cut either side of
 * it stays on it - and stays a midpoint through every later pass, since
 * Chaikin keeps each edge's midpoint. That point is inserted, and returned as
 * where the node now is.
 */
export function smoothThroughNodes<P extends Point>(
	points: P[],
	nodes: number[],
	passes: number,
	straighten: (piece: P[]) => P[]
): { line: P[]; anchors: number[] } {
	const keys = [0, ...nodes, points.length - 1];
	let line: P[] = [points[0]!];
	let anchors: number[] = [];
	for (let k = 1; k < keys.length; k++) {
		const piece = straighten(points.slice(keys[k - 1]!, keys[k]! + 1));
		line.push(...piece.slice(1));
		if (k < keys.length - 1) anchors.push(line.length - 1);
	}
	if (passes === 0 || line.length < 3) return { line, anchors };
	// After the first pass vertex i sits between new points 2i and 2i + 1;
	// after each further pass, edge e becomes edge 2e + 1.
	line = chaikin(line, passes);
	anchors = anchors.map((i) => {
		let edge = 2 * i;
		for (let pass = 1; pass < passes; pass++) edge = 2 * edge + 1;
		return edge;
	});
	const out: P[] = [];
	const placed: number[] = [];
	let next = 0;
	for (let i = 0; i < line.length; i++) {
		out.push(line[i]!);
		if (anchors[next] === i) {
			const a = line[i]!;
			const b = line[i + 1]!;
			out.push(a.map((v, n) => (v + b[n]!) / 2) as P);
			placed.push(out.length - 1);
			next += 1;
		}
	}
	return { line: out, anchors: placed };
}

/** Chaikin corner cutting; endpoints are preserved so nodes stay put. */
function chaikin<P extends Point>(points: P[], iterations: number): P[] {
	let result = points;
	for (let pass = 0; pass < iterations && result.length > 2; pass++) {
		const next: P[] = [result[0]!];
		for (let i = 0; i < result.length - 1; i++) {
			const a = result[i]!;
			const b = result[i + 1]!;
			next.push(blend(a, 0.75, b, 0.25), blend(a, 0.25, b, 0.75));
		}
		next.push(result[result.length - 1]!);
		result = next;
	}
	return result;
}

/**
 * Douglas-Peucker for a line in space: `simplifyPolyline`, with distances
 * that do not depend on which way the line runs or how near a pole.
 */
export function simplifyInSpace(points: Vector[], tolerance: number): Vector[] {
	const n = points.length;
	if (tolerance <= 0 || n < 3) return points;
	const keep = new Uint8Array(n);
	keep[0] = keep[n - 1] = 1;
	const spans = [0, n - 1];
	while (spans.length > 0) {
		const to = spans.pop()!;
		const from = spans.pop()!;
		if (to - from < 2) continue;
		const [ax, ay, az] = points[from]!;
		const [bx, by, bz] = points[to]!;
		const dx = bx - ax;
		const dy = by - ay;
		const dz = bz - az;
		const length2 = dx * dx + dy * dy + dz * dz;
		let worst = -1;
		let index = -1;
		for (let i = from + 1; i < to; i++) {
			const p = points[i]!;
			const px = p[0] - ax;
			const py = p[1] - ay;
			const pz = p[2] - az;
			let distance2: number;
			if (length2 > 0) {
				const cx = py * dz - pz * dy;
				const cy = pz * dx - px * dz;
				const cz = px * dy - py * dx;
				distance2 = (cx * cx + cy * cy + cz * cz) / length2;
			} else distance2 = px * px + py * py + pz * pz;
			if (distance2 > worst) {
				worst = distance2;
				index = i;
			}
		}
		if (worst > tolerance * tolerance) {
			keep[index] = 1;
			spans.push(from, index, index, to);
		}
	}
	return points.filter((_, i) => keep[i]);
}
