import type { Position } from '../geometry/geometry.js';
import type { WorldExtent } from '../model/types.js';
import { spansGlobe } from '../model/types.js';
import { createNoise2D } from '../generation/noise.js';
import { hashString, rngFromString } from '../generation/rng.js';
import type { DetailRiver } from './snapshot.js';

/** Samples per wavelength of the finest meanders, as along a detailed border. */
const SAMPLES_PER_WAVE = 6;
/** How far a meander swings against its wavelength, where its valley leaves it room. */
const MEANDER_STEEPNESS = 0.05;
/** Where its valley is narrower, meanders of every size tend to this share of the bound. */
const MEANDER_SHARE = 0.4;
/** Share of its swing a meander has at the first level that adds it. */
const NEW_MEANDER_SHARE = 0.5;
/** Cells from a reach's ends over which its meanders grow to full size. */
const END_FADE_CELLS = 2;
/** Share of a valley's half-width a detailed river may stray from its stored line. */
const VALLEY_SHARE = 0.25;
/** The most it may stray in any valley, in stored cells. */
const MAX_STRAY_CELLS = 0.09;
/** Share of its room - the distance to other water - a river may stray. */
const ROOM_SHARE = 0.3;
/** Room is measured at least this often along a river, in stored cells. */
const ROOM_STEP_CELLS = 1 / 32;
/**
 * Room beside the next reach of the same stem, against its distance: the two
 * run on into each other, so each may use more of it - still under half, so
 * they never touch.
 */
const STEM_ROOM = 1.5;
/** A river folds back on itself where it comes nearer than this share of the way round. */
const FOLD_SHARE = 0.5;
/** Ends are found to this, in degrees. */
const END_TOLERANCE = 1e-9;
/** Points of detailed lines kept per level before starting afresh. */
const CACHE_POINTS = 1_000_000;
/** Segments in a stretch's smallest blocks, and blocks in its larger ones. */
const BLOCK = 16;

/** What an end of a river runs into: the sea, or a lake by its index. */
export type RiverWater = 'sea' | number;

/**
 * One stored segment of a river, detailed: its points from the segment's
 * first vertex to its last, and blocks of them bounded by their chords, so
 * the distance to it is found without measuring all of it.
 */
export interface Stretch {
	x: Float64Array;
	y: Float64Array;
	/** For each block: its first and last point, and how far its points lie from their chord. */
	blocks: { from: Int32Array; to: Int32Array; radius: Float64Array }[];
}

export interface RiverOptions {
	seed: string;
	extent: WorldExtent;
	/** Stored cell, degrees. */
	cell: number;
	/** Half-width in degrees of a valley of a stream order. */
	halfWidth: (order: number) => number;
	/** The relief skeleton's share of the ground, 0 without one. */
	share?: (x: number, y: number) => number;
	/**
	 * How far a river drawn down a skeleton valley must keep to its stored
	 * line, the valley's channel: 1 wherever the skeleton shapes the ground,
	 * falling to 0 within a stored cell outside.
	 */
	channel?: (x: number, y: number) => number;
	/** Whether a place is in the water a river runs into, at a level. */
	inWater?: (water: RiverWater, x: number, y: number, level: number) => boolean;
	/** False when no place in a box can be in that water: skips looking for it there. */
	mayBeWater?: (
		water: RiverWater,
		box: { minX: number; minY: number; maxX: number; maxY: number },
		level: number
	) => boolean;
}

export interface RiverLines {
	/**
	 * A river's line at a level, from its first point to its last. Only the
	 * stretches near `near` are detailed when it is given; elsewhere it keeps
	 * its stored vertices. Empty where the detailed water covers all of it.
	 */
	line(river: number, level: number, near?: Bounds): Position[];
	/**
	 * A river's stored segment `segment`, detailed, as `line` draws it; -1 and
	 * the number of segments are its lengthenings into the water it leaves and
	 * reaches. Undefined where the line does not run.
	 */
	stretch(river: number, segment: number, level: number): Stretch | undefined;
	/** How far a river of a stream order may stray from its stored line, degrees. */
	stray(order: number): number;
	/** The node a river may be lengthened from into water, by up to a stored cell. */
	waterNode(river: number, end: 'head' | 'tail'): Position | undefined;
}

interface Bounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

/** What detailing a reach needs, worked out once from the stored lines. */
interface Prepared {
	/** Distance along the stored line at each vertex. */
	along: Float64Array;
	/** For each segment, the smoothing curve's tangents at its two ends: [ax, ay, bx, by]. */
	tangents: Float64Array;
	/** Unit normals at each vertex. */
	normals: Position[];
	/** Room at evenly spaced places along each segment, `rooms[i]` of them from vertex i to i + 1. */
	rooms: Float64Array[];
	bound: number;
	offset: number;
}

/** Where a line starts or ends instead of at its node: a cut, or a lengthening. */
interface End {
	/** Segment holding it: -1 or the number of segments for a lengthening. */
	segment: number;
	/** The first point kept (head), or dropped (tail), of that segment's stretch. */
	index: number;
	at: Position;
}

interface Ends {
	/** The water covers the whole reach. */
	swallowed: boolean;
	head?: End;
	tail?: End;
}

/**
 * River lines at any level of detail: each reach's stored line smoothed
 * through its vertices, with meanders of its own added at every level, each
 * half as long as the ones before. They continue what generation drew, and
 * are never stored.
 *
 * A line never strays from its stored one by more than a share of its
 * valley's width or of the room to the nearest other river, so rivers keep to
 * their valleys and never cross. It is sampled on a lattice of its own
 * length, so every tile sees the same points. Down the valleys of the relief
 * skeleton, which the ground there already follows, it is the stored line.
 */
export function createRiverLines(
	rivers: readonly DetailRiver[],
	options: RiverOptions
): RiverLines {
	const { extent, cell } = options;
	const planet = spansGlobe(extent);
	const turn = planet ? extent.maxX - extent.minX : 0;
	const noise = createNoise2D(rngFromString(`${options.seed}::detail::river`));
	const stray = (order: number) =>
		Math.min(VALLEY_SHARE * options.halfWidth(order), MAX_STRAY_CELLS * cell);
	/** A longitude moved by whole turns of the world to sit nearest another. */
	const nearest = (x: number, to: number) => (planet ? x + Math.round((to - x) / turn) * turn : x);

	const neighbours = linkReaches(rivers, nearest);
	let index: SegmentIndex | undefined;
	const prepared: (Prepared | undefined)[] = [];

	const prepare = (r: number): Prepared => {
		const done = prepared[r];
		if (done) return done;
		const river = rivers[r]!;
		const { points } = river;
		const n = points.length;
		const along = lengthsAlong(points);
		// The stem's own vertex past each end, or the end's mirror image.
		const mirrored = (end: Position, inner: Position): Position => [
			2 * end[0] - inner[0],
			2 * end[1] - inner[1]
		];
		const { previous, next } = neighbours[r]!;
		const before =
			previous >= 0
				? vertexNear(rivers[previous]!.points, -2, points[0]!, nearest)
				: mirrored(points[0]!, points[1]!);
		const after =
			next >= 0
				? vertexNear(rivers[next]!.points, 1, points[n - 1]!, nearest)
				: mirrored(points[n - 1]!, points[n - 2]!);
		const tangents = curveTangents(points, before, after);
		index ??= new SegmentIndex(rivers, (ROOM_SHARE ** -1 * MAX_STRAY_CELLS + 0.05) * cell, extent);
		const reach = index.size;
		const total = along[n - 1]!;
		/** Distance from a place on this reach, `s` along it, to other water, up to `reach`. */
		const roomAt = (x: number, y: number, s: number): number => {
			let best = reach;
			index!.around(x, y, (river, segment, distance) => {
				if (distance >= best) return;
				if (river === r) {
					// Its own bends are no other water, unless it folds back.
					const round = gapBetween(s, along[segment]!, along[segment + 1]!);
					if (distance < FOLD_SHARE * round) best = distance;
					return;
				}
				if (river === next || river === previous) {
					// The rest of the same stem: only a fold back towards it counts in full.
					const other = index!.along(river);
					const length = other[other.length - 1]!;
					const round =
						river === next ? total - s + other[segment]! : s + length - other[segment + 1]!;
					if (distance >= FOLD_SHARE * round) {
						best = Math.min(best, STEM_ROOM * distance);
						return;
					}
				}
				best = distance;
			});
			return best;
		};
		const rooms: Float64Array[] = [];
		for (let i = 0; i < n - 1; i++) {
			const [ax, ay] = points[i]!;
			const [bx, by] = points[i + 1]!;
			const length = along[i + 1]! - along[i]!;
			const steps = Math.max(1, Math.ceil(length / (ROOM_STEP_CELLS * cell)));
			const room = new Float64Array(steps + 1);
			for (let k = 0; k <= steps; k++) {
				const t = k / steps;
				room[k] = roomAt(ax + (bx - ax) * t, ay + (by - ay) * t, along[i]! + length * t);
			}
			rooms.push(room);
		}
		return (prepared[r] = {
			along,
			tangents,
			normals: vertexNormals(points),
			rooms,
			bound: stray(river.order),
			offset: (hashString(river.id)[0] % 100_000) * 0.731
		});
	};

	/** Swing of the meanders of octave `k` (from 1), for a bound on straying. */
	const swing = (k: number, bound: number): number => {
		const free = (MEANDER_STEEPNESS * cell) / 2 ** (k - 1);
		return free / (1 + free / (MEANDER_SHARE * bound));
	};

	/** The point of reach `r` at `s` along its stored line, on segment `i`, at a level from 1. */
	const pointAt = (r: number, p: Prepared, i: number, s: number, level: number): Position => {
		const { points, valley } = rivers[r]!;
		const { along, tangents, normals, rooms } = p;
		const a = points[i]!;
		const b = points[i + 1]!;
		const start = along[i]!;
		const length = along[i + 1]! - start;
		const t = length > 0 ? Math.min(1, Math.max(0, (s - start) / length)) : 0;
		const x = a[0] + (b[0] - a[0]) * t;
		const y = a[1] + (b[1] - a[1]) * t;
		const kept = valley ? ease(options.channel?.(x, y) ?? 0) : (options.share?.(x, y) ?? 0);
		const free = 1 - Math.min(1, Math.max(0, kept));
		if (free <= 0) return [x, y];
		const room = rooms[i]!;
		const at = t * (room.length - 1);
		const k0 = Math.min(room.length - 2, Math.floor(at));
		const space = room[k0]! + (room[k0 + 1]! - room[k0]!) * (at - k0);
		const bound = Math.min(p.bound, ROOM_SHARE * space);
		if (bound <= 0) return [x, y];

		// The smooth curve through the stored vertices, less the stored line.
		const t2 = t * t;
		const t3 = t2 * t;
		const h1 = t3 - 2 * t2 + t;
		const h2 = t3 - t2;
		const h3 = 3 * t2 - 2 * t3;
		let dx = a[0] + (b[0] - a[0]) * h3 + h1 * tangents[4 * i]! + h2 * tangents[4 * i + 2]! - x;
		let dy = a[1] + (b[1] - a[1]) * h3 + h1 * tangents[4 * i + 1]! + h2 * tangents[4 * i + 3]! - y;

		// Its meanders, across it, dying out towards both nodes.
		const total = along[along.length - 1]!;
		const fade = Math.min(total / 2, END_FADE_CELLS * cell);
		const grown = ease(s / fade) * ease((total - s) / fade);
		if (grown > 0) {
			let push = 0;
			for (let k = 1; k <= level; k++) {
				const wavelength = cell / 2 ** (k - 1);
				const weight = k === level ? NEW_MEANDER_SHARE : 1;
				push += weight * swing(k, p.bound) * noise(s / wavelength, p.offset + k * 17.3);
			}
			push *= grown;
			const na = normals[i]!;
			const nb = normals[i + 1]!;
			const nx = na[0] + (nb[0] - na[0]) * t;
			const ny = na[1] + (nb[1] - na[1]) * t;
			const size = Math.hypot(nx, ny) || 1;
			dx += (nx / size) * push;
			dy += (ny / size) * push;
		}
		// Held within the bound without a corner where it is met.
		const far = Math.hypot(dx, dy);
		const held = far > 0 ? (free * bound * Math.tanh(far / bound)) / far : 0;
		return [x + dx * held, y + dy * held];
	};

	/** Lattice step along rivers at a level. */
	const spacingAt = (level: number) => cell / 2 ** (level - 1) / SAMPLES_PER_WAVE;

	const cache: { stretches: Map<number, Stretch>; points: number; ends: Map<number, Ends> }[] = [];
	const firstSegment = new Int32Array(rivers.length + 1);
	rivers.forEach((river, r) => {
		firstSegment[r + 1] = firstSegment[r]! + river.points.length - 1;
	});
	const cacheAt = (level: number) =>
		(cache[level] ??= { stretches: new Map(), points: 0, ends: new Map() });

	/** A stored segment detailed from vertex to vertex, before its reach's ends are cut. */
	const whole = (r: number, i: number, level: number): Stretch => {
		const kept = cacheAt(level);
		const key = firstSegment[r]! + i;
		let stretch = kept.stretches.get(key);
		if (stretch) return stretch;
		const { points, distributary } = rivers[r]!;
		const xs: number[] = [points[i]![0]];
		const ys: number[] = [points[i]![1]];
		if (distributary) {
			// A delta's branches stay as stored.
			xs.push(points[i + 1]![0]);
			ys.push(points[i + 1]![1]);
		} else {
			const p = prepare(r);
			const put = (at: Position, k: number) => {
				xs[k] = at[0];
				ys[k] = at[1];
			};
			const from = p.along[i]!;
			const to = p.along[i + 1]!;
			// Each vertex from the segment before it, so both get the same point.
			if (i > 0) put(pointAt(r, p, i - 1, from, level), 0);
			// Lattice points of the whole reach, but none so close to a stored
			// vertex that the short step between them could turn sharply.
			const spacing = spacingAt(level);
			for (let m = Math.floor(from / spacing) + 1; m * spacing < to; m++) {
				const s = m * spacing;
				if (s - from < spacing / 4 || to - s < spacing / 4) continue;
				put(pointAt(r, p, i, s, level), xs.length);
			}
			put(i + 1 < points.length - 1 ? pointAt(r, p, i, to, level) : points[i + 1]!, xs.length);
		}
		stretch = stretchOf(Float64Array.from(xs), Float64Array.from(ys));
		if (kept.points > CACHE_POINTS) {
			kept.stretches.clear();
			kept.points = 0;
		}
		kept.stretches.set(key, stretch);
		kept.points += xs.length;
		return stretch;
	};

	/** The direction a reach leaves its last (or, backwards, its first) node in. */
	const heading = (r: number, end: 'head' | 'tail'): Position => {
		const { points } = rivers[r]!;
		const n = points.length;
		const from = end === 'tail' ? points[n - 2]! : points[1]!;
		const to = end === 'tail' ? points[n - 1]! : points[0]!;
		const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
		return [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
	};

	/** The water a reach's end meets, its own or that of a reach the water covers whole. */
	const waterOf = (r: number, end: 'head' | 'tail', level: number): RiverWater | undefined => {
		const own = rivers[r]![end];
		if (own !== undefined || !options.inWater) return own;
		const beyond = end === 'tail' ? neighbours[r]!.outflow : neighbours[r]!.previous;
		if (beyond < 0) return undefined;
		const water = waterOf(beyond, end, level);
		if (water === undefined) return undefined;
		const { points } = rivers[r]!;
		const node = end === 'tail' ? points[points.length - 1]! : points[0]!;
		if (!options.inWater(water, node[0], node[1], level)) return undefined;
		return endsOf(beyond, level).swallowed ? water : undefined;
	};

	/** The place between `dry` and `wet` where the water starts. */
	const shoreBetween = (
		water: RiverWater,
		dry: Position,
		wet: Position,
		level: number
	): Position => {
		let [ax, ay] = dry;
		let [bx, by] = wet;
		while (Math.abs(bx - ax) + Math.abs(by - ay) > END_TOLERANCE) {
			const mx = (ax + bx) / 2;
			const my = (ay + by) / 2;
			if (options.inWater!(water, mx, my, level)) {
				bx = mx;
				by = my;
			} else {
				ax = mx;
				ay = my;
			}
		}
		return [(ax + bx) / 2, (ay + by) / 2];
	};

	/** A reach's end lengthened to the water, by at most one stored cell. */
	const lengthened = (
		r: number,
		end: 'head' | 'tail',
		water: RiverWater,
		level: number
	): End | undefined => {
		const { points } = rivers[r]!;
		const node = end === 'tail' ? points[points.length - 1]! : points[0]!;
		const [hx, hy] = heading(r, end);
		const step = Math.min(cell / 64, spacingAt(level));
		// Straight on; failing that - a river that reaches the shore at a
		// slant - turned aside as little as it takes.
		for (const angle of [0, 30, -30, 60, -60, 90, -90]) {
			const c = Math.cos((angle * Math.PI) / 180);
			const s = Math.sin((angle * Math.PI) / 180);
			const ux = hx * c - hy * s;
			const uy = hx * s + hy * c;
			let last = node;
			for (let d = step; d <= cell; d += step) {
				const p: Position = [node[0] + ux * d, node[1] + uy * d];
				if (options.inWater!(water, p[0], p[1], level)) {
					return {
						segment: end === 'tail' ? points.length - 1 : -1,
						index: 0,
						at: shoreBetween(water, last, p, level)
					};
				}
				last = p;
			}
		}
		return undefined;
	};

	/** Where a reach starts and ends at a level, moved to the water's detailed shore. */
	const endsOf = (r: number, level: number): Ends => {
		const kept = cacheAt(level).ends;
		const done = kept.get(r);
		if (done) return done;
		const ends: Ends = { swallowed: false };
		// Set before looking further along the network, which never loops back.
		kept.set(r, ends);
		if (!options.inWater) return ends;
		const { points } = rivers[r]!;
		const segments = points.length - 1;
		const box = (i: number): Bounds => {
			const grow = stray(rivers[r]!.order);
			const a = points[i]!;
			const b = points[i + 1]!;
			return {
				minX: Math.min(a[0], b[0]) - grow,
				maxX: Math.max(a[0], b[0]) + grow,
				minY: Math.min(a[1], b[1]) - grow,
				maxY: Math.max(a[1], b[1]) + grow
			};
		};
		const possible = (water: RiverWater, i: number) =>
			!options.mayBeWater || options.mayBeWater(water, box(i), level);

		const source = waterOf(r, 'head', level);
		if (source !== undefined) {
			// Where it last leaves the lake it flows out of.
			let found = false;
			for (let i = segments - 1; i >= 0 && !found; i--) {
				if (!possible(source, i)) continue;
				const { x, y } = whole(r, i, level);
				for (let k = x.length - 1; k >= 0; k--) {
					if (!options.inWater(source, x[k]!, y[k]!, level)) continue;
					found = true;
					if (k === x.length - 1) {
						// Still in the lake at its very end, or cut at this vertex.
						if (i === segments - 1) ends.swallowed = true;
						else {
							const on = whole(r, i + 1, level);
							const at = shoreBetween(source, [on.x[1]!, on.y[1]!], [x[k]!, y[k]!], level);
							ends.head = { segment: i + 1, index: 1, at };
						}
					} else {
						const at = shoreBetween(source, [x[k + 1]!, y[k + 1]!], [x[k]!, y[k]!], level);
						ends.head = { segment: i, index: k + 1, at };
					}
					break;
				}
			}
			if (!found) ends.head = lengthened(r, 'head', source, level);
		}
		const mouth = ends.swallowed ? undefined : waterOf(r, 'tail', level);
		if (mouth !== undefined) {
			// Where it first reaches the water it flows into.
			let found = false;
			let last: Position | undefined;
			const first = ends.head && ends.head.segment >= 0 ? ends.head : undefined;
			if (first) last = first.at;
			for (let i = first?.segment ?? 0; i < segments && !found; i++) {
				if (!possible(mouth, i)) {
					last = undefined;
					continue;
				}
				const { x, y } = whole(r, i, level);
				for (let k = i === first?.segment ? first.index : 0; k < x.length; k++) {
					const p: Position = [x[k]!, y[k]!];
					if (options.inWater(mouth, p[0], p[1], level)) {
						found = true;
						if (last === undefined) ends.swallowed = true;
						else ends.tail = { segment: i, index: k, at: shoreBetween(mouth, last, p, level) };
						break;
					}
					last = p;
				}
			}
			if (!found) ends.tail = lengthened(r, 'tail', mouth, level);
		}
		return ends;
	};

	const stretch = (r: number, i: number, level: number): Stretch | undefined => {
		const { points } = rivers[r]!;
		const segments = points.length - 1;
		const { swallowed, head, tail } = endsOf(r, level);
		if (swallowed) return undefined;
		if (i === -1 || i === segments) {
			const end = i === -1 ? head : tail;
			if (!end || end.segment !== i) return undefined;
			const node = i === -1 ? points[0]! : points[segments]!;
			const [a, b] = i === -1 ? [end.at, node] : [node, end.at];
			return stretchOf(Float64Array.of(a[0], b[0]), Float64Array.of(a[1], b[1]));
		}
		if (head && i < head.segment) return undefined;
		if (tail && i > tail.segment) return undefined;
		const full = whole(r, i, level);
		if (head?.segment !== i && tail?.segment !== i) return full;
		// A stretch with an end of the line on it, cut there.
		const from = head?.segment === i ? head.index : 0;
		const to = tail?.segment === i ? tail.index : full.x.length;
		const x = Array.from(full.x.subarray(from, to));
		const y = Array.from(full.y.subarray(from, to));
		if (head?.segment === i) {
			x.unshift(head.at[0]);
			y.unshift(head.at[1]);
		}
		if (tail?.segment === i) {
			x.push(tail.at[0]);
			y.push(tail.at[1]);
		}
		return x.length > 1 ? stretchOf(Float64Array.from(x), Float64Array.from(y)) : undefined;
	};
	/** Cut stretches are asked for again and again by the valleys: kept too. */
	const cuts: Map<string, Stretch | undefined>[] = [];
	const keptStretch = (r: number, i: number, level: number): Stretch | undefined => {
		const { swallowed, head, tail } = endsOf(r, level);
		if (swallowed) return undefined;
		if (head?.segment !== i && tail?.segment !== i) return stretch(r, i, level);
		const kept = (cuts[level] ??= new Map());
		const key = `${r}/${i}`;
		if (!kept.has(key)) kept.set(key, stretch(r, i, level));
		return kept.get(key);
	};

	return {
		stray,
		stretch: keptStretch,
		waterNode(r, end) {
			const { points } = rivers[r]!;
			if (rivers[r]![end] === undefined) return undefined;
			return end === 'tail' ? points[points.length - 1]! : points[0]!;
		},
		line(r, level, near) {
			const { points, order } = rivers[r]!;
			if (level <= 0) return points;
			const grow = stray(order);
			const wanted = (i: number): boolean => {
				if (!near) return true;
				const a = points[i]!;
				const b = points[i + 1]!;
				return (
					Math.max(a[0], b[0]) >= near.minX - grow &&
					Math.min(a[0], b[0]) <= near.maxX + grow &&
					Math.max(a[1], b[1]) >= near.minY - grow &&
					Math.min(a[1], b[1]) <= near.maxY + grow
				);
			};
			const segments = points.length - 1;
			const { swallowed, head, tail } = endsOf(r, level);
			if (swallowed) return [];
			const out: Position[] = [];
			const add = (x: number, y: number) => {
				const last = out[out.length - 1];
				if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
			};
			for (let i = -1; i <= segments; i++) {
				const ends = head?.segment === i || tail?.segment === i;
				if (i < 0 || i === segments || ends || wanted(i)) {
					const s = keptStretch(r, i, level);
					if (s) for (let k = 0; k < s.x.length; k++) add(s.x[k]!, s.y[k]!);
				} else if (!(head && i < head.segment) && !(tail && i > tail.segment)) {
					// Far from what is drawn: straight between its neighbours.
					if (i === 0 || !wanted(i - 1)) add(points[i]![0], points[i]![1]);
					if (i === segments - 1 || !wanted(i + 1)) add(points[i + 1]![0], points[i + 1]![1]);
				}
			}
			return out;
		}
	};
}

/**
 * The squared distance from a point to a stretch, longitude scaled by
 * `scale`: exact when it is under `limit`, else some value at least `limit`.
 */
export function stretchDistanceSq(
	stretch: Stretch,
	px: number,
	py: number,
	scale: number,
	limit: number
): number {
	const { x, y, blocks } = stretch;
	const qx = px * scale;
	let best = limit;
	const chord = (i: number, j: number): number => {
		const ax = x[i]! * scale;
		const ay = y[i]!;
		const dx = x[j]! * scale - ax;
		const dy = y[j]! - ay;
		const ex = qx - ax;
		const ey = py - ay;
		const length = dx * dx + dy * dy;
		let t = length > 0 ? (ex * dx + ey * dy) / length : 0;
		t = t < 0 ? 0 : t > 1 ? 1 : t;
		const ox = ex - t * dx;
		const oy = ey - t * dy;
		return ox * ox + oy * oy;
	};
	const visit = (tier: number, first: number, last: number): void => {
		if (tier < 0) {
			for (let k = first; k < last; k++) {
				const d = chord(k, k + 1);
				if (d < best) best = d;
			}
			return;
		}
		const { from, to, radius } = blocks[tier]!;
		// The nearest block first, so the others are ruled out at once.
		let nearest = -1;
		let least = Infinity;
		for (let b = first; b < last; b++) {
			const d = chord(from[b]!, to[b]!);
			if (d < least) {
				least = d;
				nearest = b;
			}
		}
		const enter = (b: number, distance: number) => {
			const r = radius[b]!;
			// No point of the block is nearer than its chord less its radius.
			const close = Math.sqrt(distance) - r * (1 + 1e-9) - 1e-15;
			if (close > 0 && close * close >= best) return;
			if (tier === 0) visit(-1, from[b]!, to[b]!);
			else visit(tier - 1, b * BLOCK, Math.min((b + 1) * BLOCK, blocks[tier - 1]!.from.length));
		};
		if (nearest >= 0) enter(nearest, least);
		for (let b = first; b < last; b++) {
			if (b !== nearest) enter(b, chord(from[b]!, to[b]!));
		}
	};
	const top = blocks.length - 1;
	visit(top, 0, top >= 0 ? blocks[top]!.from.length : x.length - 1);
	return best;
}

/** Points as a stretch: its blocks of 16 segments, blocks of 16 of those, and so on. */
function stretchOf(x: Float64Array, y: Float64Array): Stretch {
	const segments = x.length - 1;
	const blocks: Stretch['blocks'] = [];
	for (let span = BLOCK; span < segments || (span === BLOCK && segments > 4); span *= BLOCK) {
		const count = Math.ceil(segments / span);
		const from = new Int32Array(count);
		const to = new Int32Array(count);
		const radius = new Float64Array(count);
		for (let b = 0; b < count; b++) {
			const i = b * span;
			const j = Math.min(segments, i + span);
			from[b] = i;
			to[b] = j;
			const dx = x[j]! - x[i]!;
			const dy = y[j]! - y[i]!;
			const length = dx * dx + dy * dy;
			let most = 0;
			for (let k = i + 1; k < j; k++) {
				const ex = x[k]! - x[i]!;
				const ey = y[k]! - y[i]!;
				const t = length > 0 ? Math.min(1, Math.max(0, (ex * dx + ey * dy) / length)) : 0;
				most = Math.max(most, Math.hypot(ex - t * dx, ey - t * dy));
			}
			radius[b] = most;
		}
		blocks.push({ from, to, radius });
	}
	return { x, y, blocks };
}

/** Each reach's neighbours on its stem, and the reach it flows into; -1 for none. */
interface Links {
	previous: number;
	next: number;
	outflow: number;
}

/**
 * Joins reaches into stems: through every node, the biggest river flowing in
 * goes on as the biggest flowing out - of the highest order, and of equals
 * the one that bends least.
 */
function linkReaches(
	rivers: readonly DetailRiver[],
	nearest: (x: number, to: number) => number
): Links[] {
	const links: Links[] = rivers.map(() => ({ previous: -1, next: -1, outflow: -1 }));
	const into = new Map<string, number[]>();
	const from = new Map<string, number[]>();
	rivers.forEach(({ source, target }, r) => {
		into.set(target, [...(into.get(target) ?? []), r]);
		from.set(source, [...(from.get(source) ?? []), r]);
	});
	/** How straight `a` runs on into `b`, 1 for straight on. */
	const straight = (a: number, b: number): number => {
		const p = rivers[a]!.points;
		const q = rivers[b]!.points;
		const node = p[p.length - 1]!;
		const before = p[p.length - 2]!;
		const after = vertexNear(q, 1, node, nearest);
		const ux = node[0] - before[0];
		const uy = node[1] - before[1];
		const vx = after[0] - node[0];
		const vy = after[1] - node[1];
		return (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
	};
	for (const [node, outflows] of from) {
		const inflows = into.get(node);
		if (!inflows) continue;
		let best: [number, number] | undefined;
		let score = -Infinity;
		for (const a of inflows) {
			for (const b of outflows) {
				const value = 4 * (rivers[a]!.order + rivers[b]!.order) + straight(a, b);
				if (value > score) {
					score = value;
					best = [a, b];
				}
			}
		}
		const [a, b] = best!;
		links[a]!.next = b;
		links[b]!.previous = a;
		// A delta's apex splits the river: its reach flows into the main channel.
		for (const r of inflows) links[r]!.outflow = b;
	}
	return links;
}

/** Vertex `k` of a line (from its end when negative), moved by whole turns nearest `to`. */
function vertexNear(
	points: Position[],
	k: number,
	to: Position,
	nearest: (x: number, to: number) => number
): Position {
	const [x, y] = points[k < 0 ? points.length + k : k]!;
	return [nearest(x, to[0]), y];
}

/** Distance along a line at each of its vertices. */
function lengthsAlong(points: Position[]): Float64Array {
	const along = new Float64Array(points.length);
	for (let i = 1; i < points.length; i++) {
		along[i] =
			along[i - 1]! +
			Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
	}
	return along;
}

/** How far along a line a place is from the nearer end of a segment of it, 0 on it. */
const gapBetween = (s: number, from: number, to: number) => Math.max(0, from - s, s - to);

/**
 * Tangents of the centripetal Catmull-Rom curve through a line, at both ends
 * of each segment and scaled to it: spaced by the square root of the
 * distance between vertices, it neither loops nor overshoots at short ones.
 */
function curveTangents(points: Position[], before: Position, after: Position): Float64Array {
	const all = [before, ...points, after];
	const step = (i: number) =>
		Math.max(1e-6, Math.sqrt(Math.hypot(all[i + 1]![0] - all[i]![0], all[i + 1]![1] - all[i]![1])));
	const out = new Float64Array(4 * (points.length - 1));
	for (let i = 0; i < points.length - 1; i++) {
		const d0 = step(i);
		const d1 = step(i + 1);
		const d2 = step(i + 2);
		for (const c of [0, 1] as const) {
			const p0 = all[i]![c];
			const p1 = all[i + 1]![c];
			const p2 = all[i + 2]![c];
			const p3 = all[i + 3]![c];
			out[4 * i + c] = p2 - p1 + d1 * ((p1 - p0) / d0 - (p2 - p0) / (d0 + d1));
			out[4 * i + 2 + c] = p2 - p1 + d1 * ((p3 - p2) / d2 - (p3 - p1) / (d1 + d2));
		}
	}
	return out;
}

/** Unit normals at each vertex of a line, averaged from the segments meeting there. */
function vertexNormals(line: Position[]): Position[] {
	const segment = (i: number): Position => {
		const dx = line[i + 1]![0] - line[i]![0];
		const dy = line[i + 1]![1] - line[i]![1];
		const n = Math.hypot(dx, dy) || 1;
		return [-dy / n, dx / n];
	};
	return line.map((_p, i) => {
		const a = i > 0 ? segment(i - 1) : segment(i);
		const b = i < line.length - 1 ? segment(i) : a;
		const n = Math.hypot(a[0] + b[0], a[1] + b[1]);
		return n > 1e-9 ? [(a[0] + b[0]) / n, (a[1] + b[1]) / n] : a;
	});
}

/** 0 at 0, 1 from 1 on, with zero slope at both ends. */
function ease(t: number): number {
	const c = Math.min(1, Math.max(0, t));
	return c * c * (3 - 2 * c);
}

/** Every stored river segment in a grid of buckets, to find other rivers near a place. */
class SegmentIndex {
	readonly size: number;
	#buckets = new Map<number, number[]>();
	#along: Float64Array[] = [];
	#columns: number;
	#turn: number;

	constructor(
		private rivers: readonly DetailRiver[],
		size: number,
		private extent: WorldExtent
	) {
		this.#turn = spansGlobe(extent) ? extent.maxX - extent.minX : 0;
		// A whole number of buckets round a planet.
		const span = extent.maxX - extent.minX;
		this.size = this.#turn ? span / Math.floor(span / size) : size;
		this.#columns = Math.round(span / this.size) + 4;
		if (this.#turn) this.#columns -= 4;
		rivers.forEach(({ points }, r) => {
			for (let i = 0; i < points.length - 1; i++) {
				const a = points[i]!;
				const b = points[i + 1]!;
				const c0 = this.#cell(Math.min(a[0], b[0]) - extent.minX);
				const c1 = this.#cell(Math.max(a[0], b[0]) - extent.minX);
				const r0 = this.#cell(Math.min(a[1], b[1]) - extent.minY);
				const r1 = this.#cell(Math.max(a[1], b[1]) - extent.minY);
				for (let row = r0; row <= r1; row++) {
					for (let c = c0; c <= c1; c++) {
						const key = this.#key(row, c);
						const list = this.#buckets.get(key);
						if (list) list.push(r, i);
						else this.#buckets.set(key, [r, i]);
					}
				}
			}
		});
	}

	#cell(offset: number): number {
		return Math.floor(offset / this.size);
	}

	#key(row: number, column: number): number {
		const c = this.#turn
			? ((column % this.#columns) + this.#columns) % this.#columns
			: Math.min(this.#columns, Math.max(-1, column)) + 1;
		return (row + 2) * (this.#columns + 4) + c;
	}

	along(river: number): Float64Array {
		return (this.#along[river] ??= lengthsAlong(this.rivers[river]!.points));
	}

	/** Visits every segment within a bucket of a place, some twice, with its distance in degrees. */
	around(
		x: number,
		y: number,
		visit: (river: number, segment: number, distance: number) => void
	): void {
		const c0 = this.#cell(x - this.extent.minX);
		const r0 = this.#cell(y - this.extent.minY);
		for (let row = r0 - 1; row <= r0 + 1; row++) {
			for (let c = c0 - 1; c <= c0 + 1; c++) {
				const list = this.#buckets.get(this.#key(row, c));
				if (!list) continue;
				for (let e = 0; e < list.length; e += 2) {
					const a = this.rivers[list[e]!]!.points[list[e + 1]!]!;
					const b = this.rivers[list[e]!]!.points[list[e + 1]! + 1]!;
					let px = x;
					if (this.#turn) px += Math.round(((a[0] + b[0]) / 2 - x) / this.#turn) * this.#turn;
					const dx = b[0] - a[0];
					const dy = b[1] - a[1];
					const length = dx * dx + dy * dy;
					const t =
						length > 0
							? Math.max(0, Math.min(1, ((px - a[0]) * dx + (y - a[1]) * dy) / length))
							: 0;
					visit(list[e]!, list[e + 1]!, Math.hypot(px - a[0] - t * dx, y - a[1] - t * dy));
				}
			}
		}
	}
}
