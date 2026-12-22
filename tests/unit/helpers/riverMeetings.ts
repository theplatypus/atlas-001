import type { World } from '../../../src/lib/world/model/types.js';
import { GRAPH_RIVERS, spansGlobe } from '../../../src/lib/world/model/types.js';
import type { Position } from '../../../src/lib/world/geometry/geometry.js';

/** A stored reach: its nodes and its line. */
export interface ReachLine {
	id: string;
	from: string;
	to: string;
	line: Position[];
}

/** Two reaches that meet away from a node they share; the same one twice for a line that meets itself. */
export interface Meeting {
	a: string;
	b: string;
	at: Position;
	crossing: boolean;
}

/** Two places this close, in degrees, are one: a tenth of the stored precision. */
const SAME = 1e-6;

export function reachLines(world: World): ReachLine[] {
	const out: ReachLine[] = [];
	world.graphs.require(GRAPH_RIVERS).forEachEdge((id, attributes, from, to) => {
		const geometry = world.geometries.get(attributes.geometryId as string) as {
			coordinates: Position[];
		};
		out.push({ id, from, to, line: geometry.coordinates });
	});
	return out;
}

/** The meetings of a world's stored rivers. */
export function riverMeetings(world: World): Meeting[] {
	const { extent } = world.metadata;
	const span = extent.maxX - extent.minX;
	return findMeetings(reachLines(world), 0.25, spansGlobe(extent) ? span : 0);
}

const gap = (p: Position, q: Position): number => Math.hypot(p[0] - q[0], p[1] - q[1]);

function fromSegment(p: Position, a: Position, b: Position): number {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const length = dx * dx + dy * dy;
	const t =
		length > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
	return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

const side = (p: Position, q: Position, r: Position): number =>
	Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));

/**
 * Every pair of reaches whose lines cross, touch or share a stretch away
 * from a node they share, and every line that meets itself. Two reaches that
 * only end at the same place are left out: two mouths may share a shore.
 *
 * Written apart from the code it checks, on purpose: it compares every two
 * segments that share a bucket.
 *
 * @param bucket bucket size, in degrees
 * @param turn the world's width where it wraps round, 0 where it does not
 */
export function findMeetings(reaches: ReachLine[], bucket: number, turn = 0): Meeting[] {
	const segments: { r: number; i: number; a: Position; b: Position }[] = [];
	reaches.forEach(({ line }, r) => {
		for (let i = 1; i < line.length; i++) segments.push({ r, i, a: line[i - 1]!, b: line[i]! });
	});
	const columns = turn > 0 ? Math.max(1, Math.floor(turn / bucket)) : 0;
	const width = turn > 0 ? turn / columns : bucket;
	const found = new Map<string, Meeting>();
	const buckets = new Map<string, number[]>();
	segments.forEach((s, k) => {
		const [u0, u1] = [Math.min(s.a[0], s.b[0]), Math.max(s.a[0], s.b[0])];
		const [v0, v1] = [Math.min(s.a[1], s.b[1]), Math.max(s.a[1], s.b[1])];
		for (let u = Math.floor(u0 / width); u <= Math.floor(u1 / width); u++) {
			for (let v = Math.floor(v0 / bucket); v <= Math.floor(v1 / bucket); v++) {
				const key = `${turn > 0 ? ((u % columns) + columns) % columns : u},${v}`;
				const list = buckets.get(key);
				if (!list) {
					buckets.set(key, [k]);
					continue;
				}
				for (const m of list) compare(s, segments[m]!);
				if (list[list.length - 1] !== k) list.push(k);
			}
		}
	});

	function compare(s: (typeof segments)[number], o: (typeof segments)[number]): void {
		const own = s.r === o.r;
		if (own && Math.abs(s.i - o.i) <= 1) return;
		// The other segment, moved by whole turns to lie by this one.
		const by = turn > 0 ? turn * Math.round((s.a[0] - o.a[0]) / turn) : 0;
		const { a, b } = s;
		const c: Position = [o.a[0] + by, o.a[1]];
		const d: Position = [o.b[0] + by, o.b[1]];
		const one = reaches[s.r]!;
		const other = reaches[o.r]!;
		const ends = [one.line[0]!, one.line[one.line.length - 1]!];
		const shared: Position[] = [];
		if (one.from === other.from || one.from === other.to) shared.push(ends[0]!);
		if (one.to === other.from || one.to === other.to) shared.push(ends[1]!);
		const otherEnds = [other.line[0]!, other.line[other.line.length - 1]!].map(
			([x, y]): Position => [turn > 0 ? x + turn * Math.round((a[0] - x) / turn) : x, y]
		);
		const atNode = (p: Position): boolean => !own && shared.some((n) => gap(n, p) < 2 * SAME);
		const atEnds = (p: Position): boolean =>
			!own && ends.some((e) => gap(e, p) < 2 * SAME) && otherEnds.some((e) => gap(e, p) < 2 * SAME);
		const record = (at: Position, crossing: boolean): void => {
			const [i, j] = s.r < o.r ? [one.id, other.id] : [other.id, one.id];
			const key = `${i}|${j}`;
			const before = found.get(key);
			if (before) before.crossing ||= crossing;
			else found.set(key, { a: i, b: j, at, crossing });
		};
		if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) {
			const across = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
			const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / across;
			const p: Position = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
			if (!atNode(p)) record(p, true);
		}
		for (const [p, from, to] of [
			[a, c, d],
			[b, c, d],
			[c, a, b],
			[d, a, b]
		] as const) {
			if (fromSegment(p, from, to) < SAME && !atNode(p) && !atEnds(p)) record(p, false);
		}
	}
	return [...found.values()];
}
