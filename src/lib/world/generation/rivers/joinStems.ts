import type { Position } from '../../geometry/geometry.js';
import { COORDINATE_DECIMALS, quantize } from '../../geometry/simplify.js';
import { boundsOf, nearestOn, SegmentGrid } from './segmentGrid.js';
import { hypot } from '../../geometry/hypot.js';

/** A line this close to a bigger river's, in cells, has met it. */
export const MEETING_DISTANCE = 0.01;
/** Rivers joining another within this far of each other along it, in cells, share a confluence. */
const SHARED_CONFLUENCE = 0.05;
/** A confluence keeps this far up a river from its end, in cells, or only a sliver would be left below it. */
export const END_CLEARANCE = 1.2 * SHARED_CONFLUENCE;
/** Two places this close, in degrees, are one: a tenth of the stored precision. */
const SAME = 1e-6;
/** The stored precision, in degrees. */
const ROUNDING = 10 ** -COORDINATE_DECIMALS;

/** A node a stem runs through, `at` being its place along the line: point index, plus the share of the segment after it. */
export interface StemMark {
	node: string;
	at: number;
}

/**
 * A whole river as drawn: from its source, down the biggest inflow of every
 * confluence, to where it ends or joins a bigger one.
 */
export interface Stem {
	/** Names it apart from every other: its source. */
	key: string;
	line: Position[];
	/** The nodes it runs through, in order, its two ends left out. */
	marks: StemMark[];
	/** The node it ends at: one another stem runs through, or its own mouth or sink. */
	end: string;
	/** The node flow routing had it join, if it now has a mouth of its own instead. */
	routed?: string;
	/** The water it brings to its end: bigger rivers keep their course, smaller ones end on them. */
	flow: number;
}

/** A place on a stem where others end. */
export interface Confluence {
	at: number;
	/** In the frame of the stem it lies on. */
	point: Position;
	/** The stems ending there. */
	inflows: number[];
}

export interface JoinedStem {
	line: Position[];
	marks: StemMark[];
	/** The rivers that end on it, in order down it. */
	confluences: Confluence[];
	/** The stem it ends on and where, if it ends on one. Its line is empty if it only started on that one. */
	on?: { stem: number; at: number };
}

export interface JoinedStems {
	stems: JoinedStem[];
	/** The order stems were placed in: every stem after the one it ends on. */
	order: number[];
	/** Every line as placed, by stem. */
	grid: SegmentGrid;
}

/** The place where a line first meets a placed one. */
interface Contact {
	/** On the line: segment `segment`, a share `t` of the way along it. */
	segment: number;
	t: number;
	owner: number;
	/** On the other line, as a mark's `at`. */
	at: number;
	/** The place on the other line, in the first one's frame. */
	point: Position;
}

const distance = (a: Position, b: Position): number => hypot(a[0] - b[0], a[1] - b[1]);

/** The place `at` along a line. */
export function pointAt(line: Position[], at: number): Position {
	const i = Math.min(line.length - 1, Math.floor(at));
	const a = line[i]!;
	const b = line[i + 1];
	const t = at - i;
	return b && t > 0 ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] : a;
}

/** The length of a line between two places on it. */
export function lengthBetween(line: Position[], from: number, to: number): number {
	let length = 0;
	let last = pointAt(line, from);
	for (let i = Math.floor(from) + 1; i < to; i++) {
		length += distance(last, line[i]!);
		last = line[i]!;
	}
	return length + distance(last, pointAt(line, to));
}

/**
 * Where segment a-b meets segment c-d, as shares of each: at `a`, if that is
 * already within `pad`, or where they cross, or else where an end of one
 * comes within `pad` of the other.
 */
function segmentsMeet(
	a: Position,
	b: Position,
	cx: number,
	cy: number,
	dx: number,
	dy: number,
	pad: number
): [number, number] | undefined {
	// Boxes apart: most pairs.
	if (
		Math.min(a[0], b[0]) - pad > Math.max(cx, dx) ||
		Math.max(a[0], b[0]) + pad < Math.min(cx, dx)
	)
		return undefined;
	if (
		Math.min(a[1], b[1]) - pad > Math.max(cy, dy) ||
		Math.max(a[1], b[1]) + pad < Math.min(cy, dy)
	)
		return undefined;
	const ux = b[0] - a[0];
	const uy = b[1] - a[1];
	const vx = dx - cx;
	const vy = dy - cy;
	const across = ux * vy - uy * vx;
	if (Math.abs(across) > 1e-18) {
		const t = ((cx - a[0]) * vy - (cy - a[1]) * vx) / across;
		const u = ((cx - a[0]) * uy - (cy - a[1]) * ux) / across;
		if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
			// All but side by side, they may cross only at the far end.
			const beside = nearestOn(a[0], a[1], cx, cy, dx, dy);
			const gap = hypot(a[0] - cx - vx * beside, a[1] - cy - vy * beside);
			return gap <= pad ? [0, beside] : [t, u];
		}
	}
	let best: [number, number] | undefined;
	const near = (t: number, u: number): void => {
		const gap = hypot(a[0] + ux * t - cx - vx * u, a[1] + uy * t - cy - vy * u);
		if (gap <= pad && (!best || t < best[0])) best = [t, u];
	};
	near(0, nearestOn(a[0], a[1], cx, cy, dx, dy));
	near(1, nearestOn(b[0], b[1], cx, cy, dx, dy));
	near(nearestOn(cx, cy, a[0], a[1], b[0], b[1]), 0);
	near(nearestOn(dx, dy, a[0], a[1], b[0], b[1]), 1);
	return best;
}

/** How many segments of a line share a box. */
const RUN = 16;

/** The box round each run of a line's segments, segment `i` being the one that ends at point `i`. */
function runBoxes(line: Position[]): Float64Array {
	const boxes = new Float64Array(4 * (Math.floor((line.length - 1) / RUN) + 1));
	for (let k = 0; k < boxes.length; k += 4) {
		boxes[k] = boxes[k + 1] = Infinity;
		boxes[k + 2] = boxes[k + 3] = -Infinity;
	}
	for (let i = 1; i < line.length; i++) {
		const k = 4 * Math.floor(i / RUN);
		for (const [x, y] of [line[i - 1]!, line[i]!]) {
			boxes[k] = Math.min(boxes[k]!, x);
			boxes[k + 1] = Math.min(boxes[k + 1]!, y);
			boxes[k + 2] = Math.max(boxes[k + 2]!, x);
			boxes[k + 3] = Math.max(boxes[k + 3]!, y);
		}
	}
	return boxes;
}

/** Cuts every loop out of a line, from where it first meets itself to the last place it does. */
export function withoutLoops(
	line: Position[],
	marks: StemMark[]
): { line: Position[]; marks: StemMark[] } {
	let boxes = runBoxes(line);
	for (let i = 1; i < line.length - 2; i++) {
		const a = line[i - 1]!;
		const b = line[i]!;
		const minX = Math.min(a[0], b[0]) - SAME;
		const maxX = Math.max(a[0], b[0]) + SAME;
		const minY = Math.min(a[1], b[1]) - SAME;
		const maxY = Math.max(a[1], b[1]) + SAME;
		for (let j = line.length - 1; j > i + 1; j--) {
			// A whole run of segments out of reach at once.
			const run = 4 * Math.floor(j / RUN);
			if (
				boxes[run]! > maxX ||
				boxes[run + 1]! > maxY ||
				boxes[run + 2]! < minX ||
				boxes[run + 3]! < minY
			) {
				j -= j % RUN;
				continue;
			}
			const c = line[j - 1]!;
			const d = line[j]!;
			const meets = segmentsMeet(a, b, c[0], c[1], d[0], d[1], SAME);
			if (!meets) continue;
			const [t, u] = meets;
			const [point] = quantize([[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]]);
			// Points i to j - 1 give way to the one place; nodes between move to it.
			const from = i - 1 + t;
			const to = j - 1 + u;
			line = [...line.slice(0, i), point!, ...line.slice(j)];
			marks = marks.map((mark) => {
				if (mark.at <= from) return mark;
				if (mark.at <= to) return { ...mark, at: i };
				// Past the loop, on what is left of segment j or beyond it.
				const share = u < 1 ? (mark.at - to) / (1 - u) : 0;
				return { ...mark, at: mark.at < j ? i + share : mark.at - (j - i - 1) };
			});
			boxes = runBoxes(line);
			break;
		}
	}
	return { line, marks };
}

/** Drops every point within a few roundings of the one before: a hook that small only trips a river ending there. */
function withoutHooks(
	line: Position[],
	marks: StemMark[]
): { line: Position[]; marks: StemMark[] } {
	const last = line.length - 1;
	const kept: Position[] = [];
	const place = line.map((p, i) => {
		const close = kept.length > 0 && distance(p, kept[kept.length - 1]!) <= 3 * ROUNDING;
		// The end stays where it is: the point before gives way to it.
		if (close && i === last && kept.length > 1) kept[kept.length - 1] = p;
		else if (!close || i === last) kept.push(p);
		return kept.length - 1;
	});
	if (kept.length === line.length) return { line, marks };
	return {
		line: kept,
		marks: marks.map(({ node, at }) => {
			const i = Math.floor(at);
			const from = place[i]!;
			const to = place[Math.min(last, i + 1)]!;
			return { node, at: from + (at - i) * (to - from) };
		})
	};
}

/**
 * Ends every river where its line first meets a bigger one, so that lines
 * touch only at confluences.
 *
 * Routing, smoothing, valley channels and meanders each move a river without
 * looking at the others, so two lines may cross, or run on together, before
 * the confluence routing found - or without one. Stems are placed one at a
 * time, the biggest first and each after the one it joins. Each has its loops
 * cut out, then ends at the first place it crosses or comes within
 * `MEETING_DISTANCE` of a placed line. A river that meets none sooner keeps
 * the confluence it had, and its line, exactly.
 *
 * Two rivers that only end at the same place - one shore, or a lake another
 * one leaves - are not joined.
 *
 * @param cell the size of a grid cell, in world units
 * @param span the width of a world that wraps round, 0 for one that does not
 * @param bend moves the end of a line to a place, when its confluence moved
 */
export function joinStems(
	stems: Stem[],
	cell: number,
	span: number,
	bend: (line: Position[], end: Position) => Position[]
): JoinedStems {
	const pad = MEETING_DISTANCE * cell;
	const share = SHARED_CONFLUENCE * cell;
	const grid = new SegmentGrid(cell, boundsOf(stems.map((stem) => stem.line)), span);
	const placed: JoinedStem[] = stems.map(({ line, marks }) => ({ line, marks, confluences: [] }));
	const order: number[] = [];
	const done = new Uint8Array(stems.length);
	/** The stem each node lies on, and where, kept up to date as stems are placed. */
	const nodeOn = new Map<string, { stem: number; at: number }>();
	stems.forEach((stem, k) => {
		for (const { node, at } of stem.marks) nodeOn.set(node, { stem: k, at });
	});

	const nearest = (p: Position, near: Position): Position =>
		span > 0 ? [p[0] + span * Math.round((near[0] - p[0]) / span), p[1]] : p;

	/** Where a line, from its segment `start` on, first comes within `within` of a placed one. */
	const firstContact = (
		line: Position[],
		start: number,
		within: number,
		ignore: (point: Position, owner: number) => boolean
	): Contact | undefined => {
		for (let i = start; i < line.length; i++) {
			const a = line[i - 1]!;
			const b = line[i]!;
			let best: Contact | undefined;
			let least = Infinity;
			grid.near(a, b, within, (s) => {
				const meets = segmentsMeet(a, b, s.ax, s.ay, s.bx, s.by, within);
				if (!meets || (best && meets[0] > best.t)) return;
				const [t, u] = meets;
				const point: Position = [s.ax + (s.bx - s.ax) * u, s.ay + (s.by - s.ay) * u];
				if (ignore(point, s.owner)) return;
				const at = s.index - 1 + u;
				const gap = distance(point, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
				// Of several met at one place, the nearest; else the first in order,
				// never whichever the grid happened to give first.
				if (best && t === best.t) {
					const order = gap - least || s.owner - best.owner || at - best.at;
					if (order >= 0) return;
				}
				least = gap;
				best = { segment: i, t, owner: s.owner, at, point };
			});
			if (best) return best;
		}
		return undefined;
	};

	/**
	 * Marks no closer to each other, or to the end of the line, than a shared
	 * confluence reaches: those that are move together, and off the end.
	 */
	const spaced = (line: Position[], marks: StemMark[]): StemMark[] => {
		const last = line.length - 1;
		const total = lengthBetween(line, 0, last);
		if (marks.length === 0 || total < 4 * share) return marks;
		const out = marks.slice();
		let below = last;
		for (let n = out.length - 1; n >= 0; n--) {
			const { node, at } = out[n]!;
			if (lengthBetween(line, at, below) <= share) {
				out[n] = {
					node,
					at: below === last ? placeBefore(line, last, END_CLEARANCE * cell) : below
				};
			}
			below = out[n]!.at;
		}
		return out;
	};

	const place = (k: number): void => {
		if (done[k]) return;
		done[k] = 1;
		const stem = stems[k]!;
		const own = placed[k]!;
		// The river it joins has to be there first.
		const before = nodeOn.get(stem.end);
		if (before && before.stem !== k) place(before.stem);
		const joins = nodeOn.get(stem.end);

		let line = own.line;
		if (joins) {
			const end = nearest(pointAt(placed[joins.stem]!.line, joins.at), line[line.length - 1]!);
			if (distance(end, line[line.length - 1]!) > SAME) line = bend(line, end);
		}
		({ line, marks: own.marks } = withoutHooks(line, own.marks));
		({ line, marks: own.marks } = withoutLoops(line, own.marks));
		own.marks = spaced(
			line,
			own.marks.map(({ node, at }) => ({ node, at: snapped(line, at) }))
		);

		const start = line[0]!;
		const end = line[line.length - 1]!;
		// All in one place, on the river it joins: part of it.
		if (joins && line.length < 2) {
			finish(k, [], 0, joins.stem, joins.at);
			order.push(k);
			return;
		}
		/** Whether a place is where both this river and another start or end. */
		const endsTogether = (point: Position, owner: number): boolean => {
			const other = placed[owner]!.line;
			const atOwn = distance(point, start) <= pad || (!joins && distance(point, end) <= pad);
			if (!atOwn) return false;
			return [other[0]!, other[other.length - 1]!].some(
				(p) => distance(nearest(p, point), point) <= pad
			);
		};
		const contact = firstContact(line, 1, pad, endsTogether);
		if (contact) settle(k, line, contact, joins);
		else own.line = line;

		for (const { node, at } of own.marks) nodeOn.set(node, { stem: k, at });
		order.push(k);
		grid.add(k, own.line);
	};

	/** Ends stem `k` at the confluence its first contact with a placed river makes. */
	const settle = (
		k: number,
		line: Position[],
		contact: Contact,
		joins: { stem: number; at: number } | undefined
	): void => {
		const own = placed[k]!;
		const { owner, segment, t } = contact;
		const other = placed[owner]!;
		const reached = segment - 1 + t;
		/** Whether a line, from a segment on, meets nothing before it ends. */
		const clear = (candidate: Position[], from: number): boolean => {
			const last = candidate[candidate.length - 1]!;
			return !firstContact(candidate, from, SAME, (point) => distance(point, last) <= 2 * SAME);
		};

		const target = other.line;
		const last = target.length - 1;
		const at = snapped(target, contact.at);
		// Confluences just by, the nearest first.
		const by = other.confluences
			.map((c) => ({
				at: c.at,
				gap: lengthBetween(target, Math.min(c.at, at), Math.max(c.at, at))
			}))
			.filter(({ gap }) => gap <= share)
			.sort((a, b) => a.gap - b.gap);

		// All but at its own end already, with nothing in the way: as it was.
		const asItWas = lengthBetween(line, reached, line.length - 1) <= share && clear(line, segment);
		const keep = (): void => {
			own.line = line;
			if (joins) addInflow(joins.stem, joins.at, k);
			// Else at its own mouth, all but beside another's: both keep theirs.
		};
		// Never apart from the other river: part of it.
		if (joins && lengthBetween(line, 0, reached) <= share) return finish(k, [], 0, owner, at);
		if (asItWas && (!joins || by.every((c) => Math.abs(c.at - joins.at) < 1e-9))) return keep();
		if (lengthBetween(line, 0, reached) <= share) return finish(k, [], 0, owner, at);
		const cut = (to: Position, from: number): Position[] => {
			const kept = line.slice(0, Math.max(1, Math.ceil(from)));
			// Up to the place it was cut at, unless that is all but the place it goes to.
			const last = pointAt(line, from);
			if (distance(last, to) > 3 * ROUNDING) kept.push(...quantize([last]));
			while (kept.length > 1 && distance(kept[kept.length - 1]!, to) <= ROUNDING) kept.pop();
			return distance(kept[0]!, to) > SAME ? [...kept, to] : [to];
		};
		if (last > 1 && lengthBetween(target, at, last) <= share) {
			// Off the other's own end, or a sliver of it would be left below.
			const off = placeBefore(target, last, END_CLEARANCE * cell);
			by.push({ at: off, gap: lengthBetween(target, off, at) });
		}
		for (const c of by) {
			const to = nearest(quantize([pointAt(target, c.at)])[0]!, contact.point);
			// Off the last stretch, so it turns to the confluence from a little way
			// out, and off the other river, which it may reach on its far side.
			let from = placeBefore(line, reached, pad);
			while (from > 0 && distance(pointAt(line, from), to) < share) from = Math.ceil(from) - 1;
			const candidate = cut(to, from);
			if (candidate.length < 2) continue;
			if (!clear(candidate, Math.max(1, candidate.length - 2))) continue;
			return finish(k, candidate, from, owner, c.at);
		}
		if (asItWas) return keep();
		const place = quantize([pointAt(target, at)])[0]!;
		const candidate = cut(nearest(place, contact.point), reached);
		// The last step over to the other river may run into another bend of it,
		// or a third river: then that is where they meet.
		const sooner =
			candidate.length > 1
				? firstContact(
						candidate,
						candidate.length - 1,
						SAME,
						(p) => distance(p, candidate[candidate.length - 1]!) <= 2 * SAME
					)
				: undefined;
		if (!sooner) return finish(k, candidate, reached, owner, at);
		const there = placed[sooner.owner]!.line;
		const [to] = quantize([pointAt(there, snapped(there, sooner.at))]);
		finish(
			k,
			[...candidate.slice(0, -1), nearest(to!, sooner.point)],
			reached,
			sooner.owner,
			snapped(there, sooner.at)
		);
	};

	/** Stores a stem cut short at `reached` to end on another; nodes past there go to that confluence. */
	const finish = (
		k: number,
		line: Position[],
		reached: number,
		owner: number,
		at: number
	): void => {
		const own = placed[k]!;
		for (const { node, at: was } of own.marks) {
			if (was >= reached) nodeOn.set(node, { stem: owner, at });
		}
		own.marks = own.marks.filter((mark) => mark.at < reached);
		own.line = line.length > 1 ? line : [];
		if (own.line.length > 0) addInflow(owner, at, k);
		else own.on = { stem: owner, at };
	};

	const addInflow = (owner: number, at: number, k: number): void => {
		placed[k]!.on = { stem: owner, at };
		const { confluences, line } = placed[owner]!;
		const same = confluences.find((c) => Math.abs(c.at - at) < 1e-9);
		if (same) same.inflows.push(k);
		else confluences.push({ at, point: quantize([pointAt(line, at)])[0]!, inflows: [k] });
	};

	const bySize = stems
		.map((_stem, k) => k)
		.sort((a, b) => stems[b]!.flow - stems[a]!.flow || (stems[a]!.key < stems[b]!.key ? -1 : 1));
	for (const k of bySize) place(k);
	for (const { confluences } of placed) confluences.sort((a, b) => a.at - b.at);
	return { stems: placed, order, grid };
}

/** Whether a line comes within `pad` of a placed one, `near` of its start left out. */
export function meetsPlaced(
	grid: SegmentGrid,
	line: Position[],
	pad: number,
	near: number
): boolean {
	let meets = false;
	for (let i = 1; i < line.length && !meets; i++) {
		const a = line[i - 1]!;
		const b = line[i]!;
		grid.near(a, b, pad, (s) => {
			const at = segmentsMeet(a, b, s.ax, s.ay, s.bx, s.by, pad);
			if (!at) return;
			const p: Position = [a[0] + (b[0] - a[0]) * at[0], a[1] + (b[1] - a[1]) * at[0]];
			if (distance(p, line[0]!) > near) meets = true;
		});
	}
	return meets;
}

/**
 * A place on a line, or the point of the line it all but lies on: rounded
 * apart, the two would put a hook in it.
 */
function snapped(line: Position[], at: number): number {
	const point = Math.round(at);
	return distance(pointAt(line, at), line[point]!) <= 3 * ROUNDING ? point : at;
}

/** The place `length` up a line from another place on it, or its start. */
function placeBefore(line: Position[], at: number, length: number): number {
	return snapped(line, rawPlaceBefore(line, at, length));
}

function rawPlaceBefore(line: Position[], at: number, length: number): number {
	for (let i = Math.ceil(at) - 1; i >= 0; i--) {
		const upper = lengthBetween(line, i, Math.min(at, i + 1));
		if (upper >= length) return Math.min(at, i + 1) - (length / upper) * (Math.min(at, i + 1) - i);
		length -= upper;
	}
	return 0;
}

/** The part of a line between two places on it, both included. */
export function lineBetween(line: Position[], from: number, to: number): Position[] {
	const out = [pointAt(line, from)];
	for (let i = Math.floor(from) + 1; i < to; i++) out.push(line[i]!);
	out.push(pointAt(line, to));
	return out;
}
