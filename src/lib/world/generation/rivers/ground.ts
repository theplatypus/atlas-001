import type { Position } from '../../geometry/geometry.js';
import { hypot } from '../../geometry/hypot.js';
import { quantize, simplifyPolyline } from '../../geometry/simplify.js';
import { along, gap, meetEnds, simplifyInSpace, smoothThroughNodes, subdivide } from './lines.js';
import type { Vector } from './lines.js';
import { boundsOf, nearestOn, segmentsMeet, SegmentGrid, SphereSegments } from './segmentGrid.js';
import type { SegmentIndex } from './segmentGrid.js';
import { gnomonicAt, mapOf, vectorOf, vectorsOf, withVectors } from './onSphere.js';

/** Where a segment of a line first meets a later one, from its end backwards: that one, and shares of each. */
export type OwnMeeting = [segment: number, t: number, u: number];

/** A flat map of the ground about a place, in degrees of arc. */
export interface LocalMap {
	to(p: Position): Position;
	from(p: Position): Position;
}

/**
 * How the lines of rivers are measured and drawn on a world: on its flat map,
 * in degrees of longitude and latitude alike, or over the ground of a planet.
 *
 * Lines are kept as longitudes and latitudes either way. On a planet, what
 * runs between two points is the shortest way over the ground, so no line
 * depends on where it is looked at from, at a pole or at the antimeridian.
 */
export interface Ground {
	/** How far apart two positions are, both in one frame on a map that wraps round. */
	distance(a: Position, b: Position): number;
	/** The same, whatever whole turns lie between them. */
	apart(a: Position, b: Position): number;
	/** A position moved by whole turns of the world to sit nearest `near`. */
	nearest(p: Position, near: Position): Position;
	/** The place `t` of the way from one position to another. */
	between(a: Position, b: Position, t: number): Position;
	/** The place `at` along a line: a point's index, plus the share of the segment after it. */
	pointAt(line: Position[], at: number): Position;
	/** The length of a line between two places on it. */
	lengthBetween(line: Position[], from: number, to: number): number;
	subdivide(line: Position[], most: number): Position[];
	meetEnds(line: Position[], a: Position, b: Position, reach: number): Position[];
	/** A line straightened to within `tolerance` between its nodes, then rounded. */
	smoothThroughNodes(
		points: Position[],
		nodes: number[],
		passes: number,
		tolerance: number
	): { line: Position[]; anchors: number[] };
	simplify(line: Position[], tolerance: number): Position[];
	/** An index for the segments of lines, `lines` telling a flat one where they lie. */
	segments(size: number, lines: Position[][]): SegmentIndex;
	/** Finds, for a segment of a line, the last other one of it within `pad`, the next one left out. */
	ownMeetings(line: Position[], pad: number): (segment: number) => OwnMeeting | undefined;
	localMap(at: Position): LocalMap;
	/** A line that passes within `reach` of a pole, taken over it with the places marked on it. */
	overPole<M extends { at: number }>(
		line: Position[],
		marks: M[],
		reach: number
	): { line: Position[]; marks: M[] };
	/** A line as it is stored. */
	stored(line: Position[]): Position[];
}

/** How many segments of a line share a box. */
const RUN = 16;

/**
 * The box round each run of a line's segments, segment `i` being the one that
 * ends at point `i`: the least of each of `n` coordinates, then the most.
 */
function runBoxes(points: ArrayLike<number>, n: number): Float64Array {
	const count = points.length / n;
	const boxes = new Float64Array(2 * n * (Math.floor((count - 1) / RUN) + 1));
	for (let k = 0; k < boxes.length; k++) boxes[k] = k % (2 * n) < n ? Infinity : -Infinity;
	for (let i = 1; i < count; i++) {
		const k = 2 * n * Math.floor(i / RUN);
		for (let p = i - 1; p <= i; p++) {
			for (let c = 0; c < n; c++) {
				const v = points[p * n + c]!;
				boxes[k + c] = Math.min(boxes[k + c]!, v);
				boxes[k + n + c] = Math.max(boxes[k + n + c]!, v);
			}
		}
	}
	return boxes;
}

/** `ownMeetings` for points of `n` coordinates; `meet` compares two segments whose boxes touch. */
function meetingsOf(
	points: ArrayLike<number>,
	n: number,
	pad: number,
	meet: (i: number, j: number) => [number, number] | undefined
): (segment: number) => OwnMeeting | undefined {
	const boxes = runBoxes(points, n);
	const last = points.length / n - 1;
	const least = new Float64Array(n);
	const most = new Float64Array(n);
	return (i) => {
		for (let c = 0; c < n; c++) {
			const a = points[(i - 1) * n + c]!;
			const b = points[i * n + c]!;
			least[c] = Math.min(a, b) - pad;
			most[c] = Math.max(a, b) + pad;
		}
		for (let j = last; j > i + 1; j--) {
			// A whole run of segments out of reach at once.
			const run = 2 * n * Math.floor(j / RUN);
			let apart = false;
			for (let c = 0; c < n && !apart; c++)
				apart = boxes[run + c]! > most[c]! || boxes[run + n + c]! < least[c]!;
			if (apart) {
				j -= j % RUN;
				continue;
			}
			const meets = meet(i, j);
			if (meets) return [j, ...meets];
		}
		return undefined;
	};
}

/** The map of a world, as it is drawn: `span` its width where it wraps round, or 0. */
export function flatGround(span: number): Ground {
	const distance = (a: Position, b: Position): number => hypot(a[0] - b[0], a[1] - b[1]);
	const pointAt = (line: Position[], at: number): Position => {
		const i = Math.min(line.length - 1, Math.floor(at));
		const a = line[i]!;
		const b = line[i + 1];
		const t = at - i;
		return b && t > 0 ? along(a, b, t) : a;
	};
	return {
		distance,
		apart: (a, b) => {
			let dx = a[0] - b[0];
			if (span > 0) dx -= span * Math.round(dx / span);
			return hypot(dx, a[1] - b[1]);
		},
		nearest: (p, near) =>
			span > 0 ? [p[0] + span * Math.round((near[0] - p[0]) / span), p[1]] : p,
		between: along,
		pointAt,
		lengthBetween: (line, from, to) => {
			let length = 0;
			let last = pointAt(line, from);
			for (let i = Math.floor(from) + 1; i < to; i++) {
				length += distance(last, line[i]!);
				last = line[i]!;
			}
			return length + distance(last, pointAt(line, to));
		},
		subdivide,
		meetEnds,
		smoothThroughNodes: (points, nodes, passes, tolerance) =>
			smoothThroughNodes(points, nodes, passes, (piece) =>
				simplifyPolyline(piece, false, tolerance)
			),
		simplify: (line, tolerance) => simplifyPolyline(line, false, tolerance),
		segments: (size, lines) => new SegmentGrid(size, boundsOf(lines), span),
		ownMeetings: (line, pad) =>
			meetingsOf(line.flat(), 2, pad, (i, j) => {
				const c = line[j - 1]!;
				const d = line[j]!;
				return segmentsMeet(line[i - 1]!, line[i]!, c[0], c[1], d[0], d[1], pad);
			}),
		localMap: () => ({ to: (p) => p, from: (p) => p }),
		overPole: (line, marks) => ({ line, marks }),
		stored: quantize
	};
}

/**
 * The ground of a whole planet.
 *
 * @param longest the longest segment a simplified or stored line keeps, in
 *   degrees of arc: over a longer one, a map that draws it straight strays
 */
export function sphereGround(longest: number): Ground {
	/** By line, how far each point lies along it: lines are never changed once drawn. */
	const lengths = new WeakMap<Position[], Float64Array>();
	const lengthsOf = (line: Position[]): Float64Array => {
		let known = lengths.get(line);
		if (known) return known;
		const at = vectorsOf(line);
		known = new Float64Array(line.length);
		for (let i = 1; i < line.length; i++) {
			const dx = at[3 * i]! - at[3 * i - 3]!;
			const dy = at[3 * i + 1]! - at[3 * i - 2]!;
			const dz = at[3 * i + 2]! - at[3 * i - 1]!;
			known[i] = known[i - 1]! + Math.sqrt(dx * dx + dy * dy + dz * dz);
		}
		lengths.set(line, known);
		return known;
	};
	const alongAt = (known: Float64Array, at: number): number => {
		const i = Math.min(known.length - 1, Math.floor(at));
		const t = at - i;
		return t > 0 && i + 1 < known.length ? known[i]! + (known[i + 1]! - known[i]!) * t : known[i]!;
	};
	const distance = (a: Position, b: Position): number => gap(vectorOf(a), vectorOf(b));
	const between = (a: Position, b: Position, t: number): Position =>
		mapOf(along(vectorOf(a), vectorOf(b), t), a[0]);
	const inSpace = (line: Position[]): Vector[] => {
		const at = vectorsOf(line);
		return line.map((_p, i) => [at[3 * i]!, at[3 * i + 1]!, at[3 * i + 2]!]);
	};
	return {
		distance,
		apart: distance,
		nearest: (p, near) => [p[0] + 360 * Math.round((near[0] - p[0]) / 360), p[1]],
		between,
		pointAt: (line, at) => {
			const i = Math.min(line.length - 1, Math.floor(at));
			const b = line[i + 1];
			const t = at - i;
			return b && t > 0 ? between(line[i]!, b, t) : line[i]!;
		},
		lengthBetween: (line, from, to) => {
			const known = lengthsOf(line);
			return alongAt(known, to) - alongAt(known, from);
		},
		subdivide: (line, most) => withVectors(subdivide(inSpace(line), most), line[0]!),
		meetEnds: (line, a, b, reach) =>
			withVectors(meetEnds(inSpace(line), vectorOf(a), vectorOf(b), reach), a),
		smoothThroughNodes: (points, nodes, passes, tolerance) => {
			const { line, anchors } = smoothThroughNodes(inSpace(points), nodes, passes, (piece) =>
				simplifyInSpace(piece, tolerance)
			);
			return { line: withVectors(line, points[0]!), anchors };
		},
		simplify: (line, tolerance) =>
			withVectors(subdivide(simplifyInSpace(inSpace(line), tolerance), longest), line[0]!),
		segments: (size) => new SphereSegments(size),
		ownMeetings: (line, pad) => {
			const at = vectorsOf(line);
			return meetingsOf(at, 3, pad, (i, j) => {
				// Boxes in space apart: most pairs.
				for (let c = 0; c < 3; c++) {
					const [a, b] = [at[3 * i - 3 + c]!, at[3 * i + c]!];
					const [p, q] = [at[3 * j - 3 + c]!, at[3 * j + c]!];
					if (Math.max(a, b) + pad < Math.min(p, q) || Math.min(a, b) - pad > Math.max(p, q))
						return undefined;
				}
				const map = gnomonicAt(at[3 * i - 3]!, at[3 * i - 2]!, at[3 * i - 1]!);
				const flat = (k: number) => map.to(at[3 * k]!, at[3 * k + 1]!, at[3 * k + 2]!);
				const [c, d] = [flat(j - 1), flat(j)];
				return segmentsMeet([0, 0], flat(i), c[0], c[1], d[0], d[1], pad);
			});
		},
		localMap: (at) => {
			const map = gnomonicAt(...vectorOf(at));
			return {
				to: (p) => map.to(...vectorOf(p)),
				from: ([x, y]) => mapOf(map.from(x, y), at[0])
			};
		},
		overPole,
		// A river sent on to a confluence further down is drawn straight to it.
		stored: (line) => quantize(running(withVectors(subdivide(inSpace(line), longest), line[0]!)))
	};
}

/**
 * A line with its longitudes running on from point to point. At a pole there
 * is no such thing: a point there is stored twice, on the longitude it is
 * reached along and on the one it is left along.
 */
function running(line: Position[]): Position[] {
	const out: Position[] = [];
	let last = line[0]?.[0] ?? 0;
	line.forEach(([x, y], i) => {
		const next = x + 360 * Math.round((last - x) / 360);
		if (Math.abs(y) < 90) {
			out.push([next, y]);
			last = next;
			return;
		}
		if (i > 0) out.push([last, y]);
		else out.push([x, y]);
		const after = line[i + 1];
		if (!after) return;
		last = after[0] + 360 * Math.round((last - after[0]) / 360);
		out.push([last, y]);
	});
	return out;
}

/**
 * Beside a pole a line's longitude may turn by any amount from one point to
 * the next. So a line that passes that near goes over the pole itself, where
 * alone it then jumps. One that starts or ends there stays as it is.
 */
function overPole<M extends { at: number }>(
	line: Position[],
	marks: M[],
	reach: number
): { line: Position[]; marks: M[] } {
	const at = vectorsOf(line);
	const last = line.length - 1;
	for (const pole of [1, -1]) {
		let from = -1;
		let to = -1;
		for (let i = 1; i <= last; i++) {
			if (at[3 * i + 2]! * pole <= 0) continue;
			const [ax, ay] = [at[3 * i - 3]!, at[3 * i - 2]!];
			const [bx, by] = [at[3 * i]!, at[3 * i + 1]!];
			const t = nearestOn(0, 0, ax, ay, bx, by);
			if (hypot(ax + (bx - ax) * t, ay + (by - ay) * t) >= reach) continue;
			if (from < 0) from = i;
			to = i;
		}
		if (from < 0) continue;
		const near = (i: number): boolean => hypot(at[3 * i]!, at[3 * i + 1]!) < reach;
		if (near(from - 1) || near(to)) continue;
		// Points `from` to `to - 1` give way to the pole.
		return {
			line: [...line.slice(0, from), [line[from - 1]![0], 90 * pole], ...line.slice(to)],
			marks: marks.map((mark) => {
				if (mark.at <= from - 1) return mark;
				return { ...mark, at: mark.at < to ? from : mark.at - (to - from - 1) };
			})
		};
	}
	return { line, marks };
}
