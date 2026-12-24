import type { Position } from './geometry.js';
import { hypot } from './hypot.js';

/**
 * Douglas-Peucker simplification with fixed anchors.
 *
 * Anchors are kept whatever the tolerance: the ends of an open line, and any
 * point the caller marks - where a shape meets the edge of the world, say, so
 * simplifying can never pull it away from the line it was closed along.
 *
 * @param tolerance largest distance a dropped point may be from the result, in
 *   the same units as the positions; 0 returns the input unchanged
 */
export function simplifyPolyline(
	points: Position[],
	closed: boolean,
	tolerance: number,
	anchor: (index: number) => boolean = () => false
): Position[] {
	const n = points.length;
	if (tolerance <= 0 || n < (closed ? 4 : 3)) return points;
	const keep = new Uint8Array(n);
	const anchors: number[] = [];
	for (let i = 0; i < n; i++) if (anchor(i)) anchors.push(i);
	if (!closed) {
		if (anchors[0] !== 0) anchors.unshift(0);
		if (anchors[anchors.length - 1] !== n - 1) anchors.push(n - 1);
	} else if (anchors.length < 2) {
		// A ring with one anchor or none: keep that anchor, or the start, and
		// add the point farthest from it, so there are two fixed extremes.
		const base = anchors[0] ?? 0;
		let far = base;
		let best = -1;
		for (let i = 0; i < n; i++) {
			const d = (points[i]![0] - points[base]![0]) ** 2 + (points[i]![1] - points[base]![1]) ** 2;
			if (d > best) {
				best = d;
				far = i;
			}
		}
		anchors.length = 0;
		anchors.push(Math.min(base, far), Math.max(base, far));
	}
	for (const a of anchors) keep[a] = 1;

	const spans: Array<[number, number]> = [];
	for (let k = 0; k < anchors.length - 1; k++) spans.push([anchors[k]!, anchors[k + 1]!]);
	if (closed) spans.push([anchors[anchors.length - 1]!, anchors[0]! + n]);

	const at = (i: number): Position => points[i % n]!;
	while (spans.length > 0) {
		const [from, to] = spans.pop()!;
		if (to - from < 2) continue;
		const [ax, ay] = at(from);
		const [bx, by] = at(to);
		const dx = bx - ax;
		const dy = by - ay;
		const length = hypot(dx, dy);
		let worst = -1;
		let index = -1;
		for (let i = from + 1; i < to; i++) {
			const [px, py] = at(i);
			const distance =
				length > 0 ? Math.abs(dy * (px - ax) - dx * (py - ay)) / length : hypot(px - ax, py - ay);
			if (distance > worst) {
				worst = distance;
				index = i;
			}
		}
		if (worst > tolerance) {
			keep[index % n] = 1;
			spans.push([from, index], [index, to]);
		}
	}
	return points.filter((_, i) => keep[i]);
}

/**
 * Decimal places kept in stored coordinates: about a metre at the equator.
 *
 * Grid cells are kilometres across, so the fifteen-odd digits a double prints
 * carry nothing but noise - and in JSON they were most of the bytes.
 */
export const COORDINATE_DECIMALS = 5;
const SCALE = 10 ** COORDINATE_DECIMALS;

/** Whether two positions are one stored position, whatever whole turns added since left in the last bit. */
export function samePosition(a: Position, b: Position): boolean {
	return Math.abs(a[0] - b[0]) * SCALE < 0.5 && Math.abs(a[1] - b[1]) * SCALE < 0.5;
}

/** A position's key at the stored precision: one key for every sum that should give it. */
export function positionKey(x: number, y: number): string {
	return `${Math.round(x * SCALE)},${Math.round(y * SCALE)}`;
}

/** Rounds positions to the stored precision, dropping points that collapse onto their neighbour. */
export function quantize(points: Position[]): Position[] {
	const out: Position[] = [];
	for (const [x, y] of points) {
		const p: Position = [Math.round(x * SCALE) / SCALE, Math.round(y * SCALE) / SCALE];
		const last = out[out.length - 1];
		if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
	}
	return out;
}
