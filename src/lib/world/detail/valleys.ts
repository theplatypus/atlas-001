import type { Position } from '../geometry/geometry.js';
import type { WorldExtent } from '../model/types.js';
import { spansGlobe } from '../model/types.js';
import type { Vector } from '../generation/rivers/lines.js';
import { stretchDistanceInSpaceSq, stretchDistanceSq } from './rivers.js';
import type { RiverLines, Stretch } from './rivers.js';
import { inSpace, length, placeAt, segmentDistanceSq, SegmentsInSpace } from './surface.js';

/** Half-width of a valley against the stored cell: a share for every stream order. */
const WIDTH_BASE = 0.06;
const WIDTH_PER_ORDER = 0.05;
/** Depth against the local relief amplitude, growing with order up to a cap. */
const DEPTH_BASE = 0.6;
const DEPTH_PER_ORDER = 0.15;
const DEPTH_CAP = 1.5;
/** Share of a big river's valley that is flat floor, by order past 2. */
const FLOOR_PER_ORDER = 0.12;
const FLOOR_CAP = 0.45;
/**
 * Where glaciers ran, a valley is a trough: this much wider (times its
 * glacial weight), with this share of its half-width flat floor, and walls
 * that rise late and steeply.
 */
const TROUGH_WIDENING = 0.8;
const TROUGH_FLOOR = 0.6;
const TROUGH_WALL = 4;
/**
 * The river's own channel along the valley's axis: this many metres to either
 * side per stream order, at least the first; and this deep against the relief
 * amplitude, at least the last in metres. Deeper than the relief left on the
 * valley's floor (`VALLEY_FLOOR_RELIEF` in `detail.ts`), so the river is the
 * lowest ground across it.
 */
const CHANNEL_MIN_HALF_WIDTH = 30;
const CHANNEL_HALF_WIDTH_PER_ORDER = 10;
const CHANNEL_DEPTH = 0.45;
const CHANNEL_MIN_DEPTH = 2;
/** At levels too coarse to show it, the channel is a pixel wide - but no more than this share of its valley. */
const CHANNEL_VALLEY_SHARE = 0.3;
/** Pixels a stored cell spans at least at level 1, twice as many each level on. */
const CELL_PIXELS = 8;
const METRES_PER_DEGREE = 111_195;
/** Parts across the grid an area's segments are shared out over. */
const AREA_GRID = 16;
/** Longitude is scaled by cos(latitude), no less than this near the poles. */
const MIN_LON_SCALE = 0.2;

/** What a valley does at a point. */
export interface ValleySample {
	/** Metres the ground is lowered, before any cap. */
	carve: number;
	/** Distance to the nearest valley's axis over its half-width, 1 when outside every valley. */
	near: number;
	/** Metres the river's own channel is cut below that; 0 along stored lines. */
	channel?: number;
}

export interface Valleys {
	/** Carving and closeness at a point, for a local relief amplitude in metres. */
	at(x: number, y: number, amplitude: number, out: ValleySample): ValleySample;
	/** Distance in degrees (longitude scaled by latitude) to the nearest river line within reach, or Infinity. */
	distance(x: number, y: number): number;
	/** Half-width in degrees of a valley of a stream order. */
	halfWidth(order: number): number;
	/**
	 * The same valleys, measured only from the segments that can reach into
	 * `bounds`: identical answers inside them, much faster for many points -
	 * a map tile gathers its rivers once. Points outside fall back to the whole.
	 */
	within(bounds: { minX: number; minY: number; maxX: number; maxY: number }): Valleys;
	/**
	 * The valleys along the rivers' detailed lines at a level, each with its
	 * river's channel: these ones, along the stored lines, at level 0 or when
	 * made without detailed lines.
	 */
	along(level: number): Valleys;
}

interface Box {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

/** Notes the segments near a place, and returns how many. */
type Finder = (x: number, y: number) => number;

/** The segments near places, and their distances from the last place `from` was given. */
interface Search {
	at: Finder;
	from(x: number, y: number): void;
	measure(k: number): number;
	/** The same from only the segments that can reach into `bounds`. */
	within(bounds: Box): Search;
}

/**
 * Valleys carved along the stored rivers, wider and deeper the higher the
 * stream order: V-shaped for small streams, flat-floored for large rivers.
 * Where `glacial` says glaciers ran (0 to 1, at a segment's middle), a valley
 * shifts towards a trough: wider, with a broad flat floor and steep walls.
 *
 * River segments are kept in a grid of buckets one valley half-width at the
 * highest order across, so a point only measures the segments of the buckets
 * around it. Columns wrap on a planet. With `space`, for a planet on its own
 * grid, distances are taken in space instead, right up to the poles.
 */
export function createValleys(
	rivers: readonly { points: Position[]; order: number; distributary?: boolean }[],
	extent: WorldExtent,
	cell: number,
	glacial?: (x: number, y: number) => number,
	lines?: RiverLines,
	space = false
): Valleys {
	const planet = spansGlobe(extent);
	const turn = extent.maxX - extent.minX;
	const halfWidth = (order: number) => valleyHalfWidth(cell, order);

	let segments = 0;
	let maxOrder = 1;
	for (const river of rivers) {
		if (river.distributary) continue;
		// Past the stored segments, the two it may be lengthened by into water.
		segments += river.points.length + 1;
		maxOrder = Math.max(maxOrder, river.order);
	}
	const ax = new Float64Array(segments);
	const ay = new Float64Array(segments);
	const bx = new Float64Array(segments);
	const by = new Float64Array(segments);
	const order = new Uint8Array(segments);
	// Each segment's glacial weight, and its valley's half-width with it.
	const ice = new Float32Array(segments);
	const width = new Float64Array(segments);
	// Which river each is part of, and which of its segments: -1 and past the
	// last are its lengthenings, held as the node they start from.
	const riverOf = new Int32Array(segments);
	const segmentOf = new Int32Array(segments);
	const extra = new Uint8Array(segments);
	// Both ends of each as places in space, six numbers.
	const ends = new Float64Array(space ? 6 * segments : 0);
	let n = 0;
	for (const [r, river] of rivers.entries()) {
		// Deltas stay flat.
		if (river.distributary) continue;
		for (const [end, i] of [
			['head', -1],
			['tail', river.points.length - 1]
		] as const) {
			const node = lines?.waterNode(r, end);
			if (!node) continue;
			ax[n] = bx[n] = node[0];
			ay[n] = by[n] = node[1];
			order[n] = Math.min(255, river.order);
			ice[n] = glacial ? Math.min(1, Math.max(0, glacial(node[0], node[1]))) : 0;
			width[n] = halfWidth(order[n]!) * (1 + TROUGH_WIDENING * ice[n]!);
			riverOf[n] = r;
			segmentOf[n] = i;
			extra[n] = 1;
			if (space) {
				const at = placeAt(node[0], node[1]);
				ends.set(at, 6 * n);
				ends.set(at, 6 * n + 3);
			}
			n++;
		}
		const places = space ? (inSpace.places(river.points) as Vector[]) : undefined;
		for (let i = 1; i < river.points.length; i++) {
			riverOf[n] = r;
			segmentOf[n] = i - 1;
			const [x0, y0] = river.points[i - 1]!;
			let x1 = river.points[i]![0];
			const y1 = river.points[i]![1];
			// A segment crossing the antimeridian is kept whole on the near side.
			if (planet && Math.abs(x1! - x0!) > turn / 2) x1 = x1! - Math.sign(x1! - x0!) * turn;
			ax[n] = x0!;
			ay[n] = y0!;
			bx[n] = x1!;
			by[n] = y1!;
			order[n] = Math.min(255, river.order);
			let middle: Position = [(x0! + x1!) / 2, (y0! + y1) / 2];
			if (places) {
				const a = places[i - 1]!;
				const b = places[i]!;
				ends.set(a, 6 * n);
				ends.set(b, 6 * n + 3);
				middle = inSpace.position([a[0] + b[0], a[1] + b[1], a[2] + b[2]], x0!);
			}
			ice[n] = glacial ? Math.min(1, Math.max(0, glacial(middle[0], middle[1]))) : 0;
			width[n] = halfWidth(order[n]!) * (1 + TROUGH_WIDENING * ice[n]!);
			n++;
		}
	}

	// Each segment is measured once per query even if it sits in several buckets.
	const seen = new Uint32Array(n);
	let stamp = 0;

	// Candidates of a query and their distances, reused: queries run for every pixel of a tile.
	const found = new Uint32Array(n);
	const distances = new Float64Array(n);
	const newQuery = (): void => {
		stamp++;
		if (stamp === 0xffffffff) {
			seen.fill(0);
			stamp = 1;
		}
	};

	// Buckets, compressed: the segments of bucket b are entries[starts[b]] to entries[starts[b + 1]].
	// Large enough that a segment whose valley reaches a point, its line astray
	// as far as it may be, is in a bucket next to the point's.
	const stray = new Float64Array(segments);
	if (lines) for (let k = 0; k < n; k++) stray[k] = lines.stray(order[k]!);
	// How near a point must be to a stored segment for its valley to reach it.
	const reaches = new Float64Array(segments);
	for (let k = 0; k < n; k++) reaches[k] = width[k]! + (extra[k] ? cell : stray[k]!);
	let size = halfWidth(maxOrder);
	for (let k = 0; k < n; k++) size = Math.max(size, width[k]! + stray[k]!);
	/** The segments of a list, in `found`; returns how many. */
	const among = (list: Uint32Array): number => {
		found.set(list);
		return list.length;
	};

	/** The place a query measures from, in space. */
	let query: Vector = [0, 0, 0];
	if (space) return valleysOf(searchInSpace(), stretchInSpace);

	const columns = Math.max(1, Math.ceil(turn / size));
	const rows = Math.max(1, Math.ceil((extent.maxY - extent.minY) / size));
	const column = (x: number) => {
		const c = Math.floor((x - extent.minX) / size);
		return planet ? ((c % columns) + columns) % columns : Math.min(columns - 1, Math.max(0, c));
	};
	const row = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor((y - extent.minY) / size)));
	const counts = new Uint32Array(columns * rows + 1);
	const visit = (k: number, f: (bucket: number) => void) => {
		// A lengthening may run up to a cell from its node, any way.
		const grow = extra[k] ? cell : 0;
		const r0 = row(Math.min(ay[k]!, by[k]!) - grow);
		const r1 = row(Math.max(ay[k]!, by[k]!) + grow);
		const x0 = Math.min(ax[k]!, bx[k]!) - grow;
		const span = Math.min(columns, Math.floor((Math.max(ax[k]!, bx[k]!) + grow - x0) / size) + 2);
		const c0 = column(x0);
		for (let r = r0; r <= r1; r++) {
			for (let d = 0; d < span; d++) {
				const c = planet ? (c0 + d) % columns : Math.min(columns - 1, c0 + d);
				f(r * columns + c);
			}
		}
	};
	for (let k = 0; k < n; k++) visit(k, (b) => counts[b + 1]!++);
	const starts = new Uint32Array(columns * rows + 1);
	for (let b = 0; b < columns * rows; b++) starts[b + 1] = starts[b]! + counts[b + 1]!;
	const fill = starts.slice();
	const entries = new Uint32Array(starts[columns * rows]!);
	for (let k = 0; k < n; k++) {
		let last = -1;
		visit(k, (b) => {
			if (b !== last) entries[fill[b]!++] = k;
			last = b;
		});
	}

	/** Distance from a point to segment k, from the copy of the point nearest it on a planet. */
	const measure = (k: number, x: number, y: number, scale: number) => {
		let px = x;
		if (planet) px += Math.round(((ax[k]! + bx[k]!) / 2 - px) / turn) * turn;
		return segmentDistance(px, y, ax[k]!, ay[k]!, bx[k]!, by[k]!, scale);
	};

	/** The segments within one bucket of the point, in `found`; returns how many. */
	const around = (x: number, y: number): number => {
		newQuery();
		const scale = Math.max(MIN_LON_SCALE, Math.cos((y * Math.PI) / 180));
		const reach = Math.ceil(1 / scale);
		const c0 = Math.floor((x - extent.minX) / size);
		const r0 = row(y);
		let count = 0;
		for (let dr = -1; dr <= 1; dr++) {
			const r = r0 + dr;
			if (r < 0 || r >= rows) continue;
			for (let dc = -reach; dc <= reach; dc++) {
				let c = c0 + dc;
				if (planet) c = ((c % columns) + columns) % columns;
				else if (c < 0 || c >= columns) continue;
				const b = r * columns + c;
				for (let e = starts[b]!; e < starts[b + 1]!; e++) {
					const k = entries[e]!;
					if (seen[k] === stamp) continue;
					seen[k] = stamp;
					found[count++] = k;
				}
			}
		}
		return count;
	};

	// The place a query measures from on the map.
	let queryX = 0;
	let queryY = 0;
	let queryScale = 1;
	const fromMap = (x: number, y: number): void => {
		queryX = x;
		queryY = y;
		queryScale = Math.max(MIN_LON_SCALE, Math.cos((y * Math.PI) / 180));
	};
	const stretchOnMap = (stretch: Stretch, k: number, limit: number): number => {
		let px = queryX;
		if (planet) px += Math.round(((ax[k]! + bx[k]!) / 2 - px) / turn) * turn;
		return stretchDistanceSq(stretch, px, queryY, queryScale, limit);
	};

	/** A search answering inside `bounds` from the segments that can reach into them. */
	const near = (bounds: Box, elsewhere: Finder): Search => {
		// Segments whose box, grown by their own valley's half-width (wider in
		// longitude towards the poles), meets the bounds: every segment that can
		// carve inside them. `distance` inside them is exact only that close.
		const lat = Math.max(Math.abs(bounds.minY), Math.abs(bounds.maxY));
		const scale = Math.max(MIN_LON_SCALE, Math.cos((Math.min(90, lat + size) * Math.PI) / 180));
		const picked: number[] = [];
		for (let k = 0; k < n; k++) {
			const grow = reaches[k]!;
			if (Math.min(ay[k]!, by[k]!) - grow > bounds.maxY) continue;
			if (Math.max(ay[k]!, by[k]!) + grow < bounds.minY) continue;
			let x0 = Math.min(ax[k]!, bx[k]!) - grow / scale;
			let x1 = Math.max(ax[k]!, bx[k]!) + grow / scale;
			if (planet) {
				const shift = Math.round(((bounds.minX + bounds.maxX) / 2 - (x0 + x1) / 2) / turn) * turn;
				x0 += shift;
				x1 += shift;
			}
			if (x0 > bounds.maxX || x1 < bounds.minX) continue;
			picked.push(k);
		}
		// Shared out over a grid across the bounds, each part of it listing only
		// those that reach into it, when first asked.
		const across = (bounds.maxX - bounds.minX) / AREA_GRID;
		const down = (bounds.maxY - bounds.minY) / AREA_GRID;
		const parts: (Uint32Array | undefined)[] = [];
		const partAt = (x: number, y: number): Uint32Array => {
			const dx = planet ? (((x - bounds.minX) % turn) + turn) % turn : x - bounds.minX;
			const c = Math.min(AREA_GRID - 1, Math.floor(dx / across) || 0);
			const r = Math.min(AREA_GRID - 1, Math.floor((y - bounds.minY) / down) || 0);
			return (parts[r * AREA_GRID + c] ??= Uint32Array.from(
				picked.filter(
					(k) =>
						// The smallest longitude scale of the area measures short, never long.
						measure(k, bounds.minX + (c + 0.5) * across, bounds.minY + (r + 0.5) * down, scale) <
						reaches[k]! + 0.51 * Math.hypot(across, down)
				)
			));
		};
		const inside = (x: number, y: number) =>
			y >= bounds.minY &&
			y <= bounds.maxY &&
			(planet
				? (((x - bounds.minX) % turn) + turn) % turn <= bounds.maxX - bounds.minX
				: x >= bounds.minX && x <= bounds.maxX);
		const at: Finder = (x, y) => (inside(x, y) ? among(partAt(x, y)) : elsewhere(x, y));
		return {
			at,
			from: fromMap,
			measure: (k) => measure(k, queryX, queryY, queryScale),
			within: (inner) => near(inner, at)
		};
	};

	return valleysOf(
		{
			at: around,
			from: fromMap,
			measure: (k) => measure(k, queryX, queryY, queryScale),
			within: (bounds) => near(bounds, around)
		},
		stretchOnMap
	);

	/** Valleys from a way to find the segments near a place, and to measure their detailed lines. */
	function valleysOf(
		everywhere: Search,
		stretchDistance: (stretch: Stretch, k: number, limit: number) => number
	): Valleys {
		/** Keeps, of the segments a search finds, those of stored lines, with their distances. */
		const onStored =
			(search: Search): Finder =>
			(x, y) => {
				const all = search.at(x, y);
				search.from(x, y);
				let count = 0;
				for (let e = 0; e < all; e++) {
					const k = found[e]!;
					if (extra[k]) continue;
					found[count] = k;
					distances[count++] = search.measure(k);
				}
				return count;
			};

		/** The same on detailed lines: only those whose valley the point is in, by the distance to them. */
		const onDetailed = (search: Search, level: number, area: boolean): Finder => {
			// A tile asks for the same few stretches at every sample: kept at hand
			// for as long as the view of its area lives.
			const held: (Stretch | null | undefined)[] = [];
			const stretchOf = (k: number): Stretch | null => {
				if (!area) return stretchAt(k, level) ?? null;
				let stretch = held[k];
				if (stretch === undefined) stretch = held[k] = stretchAt(k, level) ?? null;
				return stretch;
			};
			return (x, y) => {
				const all = search.at(x, y);
				search.from(x, y);
				let count = 0;
				for (let e = 0; e < all; e++) {
					const k = found[e]!;
					const w = width[k]!;
					// The detailed line is no further from the stored one than it may stray.
					if (search.measure(k) >= reaches[k]!) continue;
					const stretch = stretchOf(k);
					if (!stretch) continue;
					const near = stretchDistance(stretch, k, w * w);
					if (near >= w * w) continue;
					found[count] = k;
					distances[count++] = Math.sqrt(near);
				}
				return count;
			};
		};
		const stretchAt = (k: number, level: number): Stretch | undefined =>
			lines!.stretch(riverOf[k]!, segmentOf[k]!, level);

		const measured = (search: Finder, channels?: number): Omit<Valleys, 'within' | 'along'> => ({
			halfWidth,
			distance(x, y) {
				let best = Infinity;
				const count = search(x, y);
				for (let e = 0; e < count; e++) if (distances[e]! < best) best = distances[e]!;
				return best;
			},
			at(x, y, amplitude, out) {
				let carve = 0;
				let near = 1;
				let channel = 0;
				const count = search(x, y);
				for (let e = 0; e < count; e++) {
					const k = found[e]!;
					const o = order[k]!;
					const g = ice[k]!;
					const w = width[k]!;
					const t = distances[e]! / w;
					if (t >= 1) continue;
					if (t < near) near = t;
					const riverFloor = Math.min(FLOOR_CAP, Math.max(0, (o - 2) * FLOOR_PER_ORDER));
					const floor = riverFloor + (TROUGH_FLOOR - riverFloor) * g;
					const u = Math.max(0, (t - floor) / (1 - floor));
					const river = o <= 2 ? (1 - u) ** 1.4 : 1 - u * u * (3 - 2 * u);
					const shape = g > 0 ? river + (1 - u ** TROUGH_WALL - river) * g : river;
					const depth = Math.min(DEPTH_CAP, DEPTH_BASE + DEPTH_PER_ORDER * o) * amplitude;
					if (depth * shape > carve) carve = depth * shape;
					if (channels !== undefined) {
						const half = Math.max(
							Math.max(CHANNEL_MIN_HALF_WIDTH, CHANNEL_HALF_WIDTH_PER_ORDER * o) /
								METRES_PER_DEGREE,
							Math.min(CHANNEL_VALLEY_SHARE * w, channels)
						);
						const c = distances[e]! / half;
						if (c < 1) {
							const cut =
								Math.max(CHANNEL_MIN_DEPTH, CHANNEL_DEPTH * amplitude) * (1 - c * c * (3 - 2 * c));
							if (cut > channel) channel = cut;
						}
					}
				}
				out.carve = carve;
				out.near = near;
				out.channel = channel;
				return out;
			}
		});

		/** Valleys from a search of the segments: along stored lines, or detailed ones at a level. */
		const from = (search: Search, level: number, area: boolean): Valleys => {
			const valleys: Valleys = {
				...(level > 0
					? measured(onDetailed(search, level, area), cell / (2 * CELL_PIXELS * 2 ** (level - 1)))
					: measured(onStored(search))),
				within: (bounds) => from(search.within(bounds), level, true),
				along: (at) => (lines && at > 0 ? byLevel(at) : stored)
			};
			const levels: Valleys[] = [];
			const stored = level > 0 ? from(search, 0, area) : valleys;
			const byLevel = (at: number) => (levels[at] ??= from(search, at, area));
			return valleys;
		};

		return from(everywhere, 0, false);
	}

	/** The segments of a planet, found and measured in space. */
	function searchInSpace(): Search {
		let reach = size;
		for (let k = 0; k < n; k++) reach = Math.max(reach, reaches[k]!);
		let index: SegmentsInSpace | undefined;
		const place = (k: number, c: number): Vector => [
			ends[6 * k + c]!,
			ends[6 * k + c + 1]!,
			ends[6 * k + c + 2]!
		];
		const indexed = (): SegmentsInSpace => {
			if (index) return index;
			index = new SegmentsInSpace(reach);
			for (let k = 0; k < n; k++) index.add(place(k, 0), place(k, 3));
			return index;
		};
		const everywhere: Finder = (x, y) => {
			newQuery();
			let count = 0;
			const at = placeAt(x, y);
			indexed().near(at[0], at[1], at[2], (k) => {
				if (seen[k] === stamp) return;
				seen[k] = stamp;
				found[count++] = k;
			});
			return count;
		};
		const measureFrom = (k: number, at: Vector): number =>
			Math.sqrt(
				segmentDistanceSq(
					at[0],
					at[1],
					at[2],
					ends[6 * k]!,
					ends[6 * k + 1]!,
					ends[6 * k + 2]!,
					ends[6 * k + 3]!,
					ends[6 * k + 4]!,
					ends[6 * k + 5]!
				)
			);
		const measureHere = (k: number): number => measureFrom(k, query);

		const within = (bounds: Box, elsewhere: Finder): Search => {
			const across = (bounds.maxX - bounds.minX) / AREA_GRID;
			const down = (bounds.maxY - bounds.minY) / AREA_GRID;
			/** The middle of a box, and a distance from it that no place of the box passes. */
			const ball = (x0: number, y0: number, wide: number, high: number): [Vector, number] => {
				const centre = placeAt(x0 + wide / 2, y0 + high / 2);
				if (wide > 90) return [centre, Infinity];
				let radius = 0;
				// Furthest at a corner, or half way along the side nearest the equator.
				for (const u of [0, 0.5, 1]) {
					for (const v of [0, 1]) {
						const p = placeAt(x0 + u * wide, y0 + v * high);
						radius = Math.max(
							radius,
							length([p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]])
						);
					}
				}
				return [centre, 1.01 * radius];
			};
			const [middle, around] = ball(bounds.minX, bounds.minY, AREA_GRID * across, AREA_GRID * down);
			const picked: number[] = [];
			for (let k = 0; k < n; k++) {
				if (measureFrom(k, middle) < reaches[k]! + around) picked.push(k);
			}
			const parts: (Uint32Array | undefined)[] = [];
			const partAt = (x: number, y: number): Uint32Array => {
				const c = Math.min(AREA_GRID - 1, Math.floor(eastOf(bounds, x) / across) || 0);
				const r = Math.min(AREA_GRID - 1, Math.floor((y - bounds.minY) / down) || 0);
				let part = parts[r * AREA_GRID + c];
				if (!part) {
					const [centre, wide] = ball(
						bounds.minX + c * across,
						bounds.minY + r * down,
						across,
						down
					);
					part = Uint32Array.from(
						picked.filter((k) => measureFrom(k, centre) < reaches[k]! + wide)
					);
					parts[r * AREA_GRID + c] = part;
				}
				return part;
			};
			const at: Finder = (x, y) =>
				y >= bounds.minY && y <= bounds.maxY && eastOf(bounds, x) <= bounds.maxX - bounds.minX
					? among(partAt(x, y))
					: elsewhere(x, y);
			return { at, from: fromSpace, measure: measureHere, within: (inner) => within(inner, at) };
		};
		return {
			at: everywhere,
			from: fromSpace,
			measure: measureHere,
			within: (bounds) => within(bounds, everywhere)
		};
	}
	function eastOf(bounds: Box, x: number): number {
		return (((x - bounds.minX) % turn) + turn) % turn;
	}
	function fromSpace(x: number, y: number): void {
		query = placeAt(x, y);
	}
	function stretchInSpace(stretch: Stretch, _k: number, limit: number): number {
		return stretchDistanceInSpaceSq(stretch, query[0], query[1], query[2], limit);
	}
}

/** Half-width in degrees of a valley of a stream order, on stored cells of `cell` degrees. */
export function valleyHalfWidth(cell: number, order: number): number {
	return cell * (WIDTH_BASE + WIDTH_PER_ORDER * order);
}

/** Distance from a point to a segment, longitude scaled by `scale`. */
function segmentDistance(
	px: number,
	py: number,
	ax: number,
	ay: number,
	bx: number,
	by: number,
	scale: number
): number {
	const x0 = ax * scale;
	const dx = (bx - ax) * scale;
	const dy = by - ay;
	const qx = px * scale - x0;
	const qy = py - ay;
	const length = dx * dx + dy * dy;
	const t = length > 0 ? Math.max(0, Math.min(1, (qx * dx + qy * dy) / length)) : 0;
	const ex = qx - t * dx;
	const ey = qy - t * dy;
	return Math.sqrt(ex * ex + ey * ey);
}
