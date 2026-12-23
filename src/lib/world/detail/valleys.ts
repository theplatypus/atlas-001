import type { Position } from '../geometry/geometry.js';
import type { WorldExtent } from '../model/types.js';
import { spansGlobe } from '../model/types.js';
import { hypot } from '../geometry/hypot.js';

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
/** Longitude is scaled by cos(latitude), no less than this near the poles. */
const MIN_LON_SCALE = 0.2;

/** What a valley does at a point. */
export interface ValleySample {
	/** Metres the ground is lowered, before any cap. */
	carve: number;
	/** Distance to the nearest valley's axis over its half-width, 1 when outside every valley. */
	near: number;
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
}

/**
 * Valleys carved along the stored rivers, wider and deeper the higher the
 * stream order: V-shaped for small streams, flat-floored for large rivers.
 * Where `glacial` says glaciers ran (0 to 1, at a segment's middle), a valley
 * shifts towards a trough: wider, with a broad flat floor and steep walls.
 *
 * River segments are kept in a grid of buckets one valley half-width at the
 * highest order across, so a point only measures the segments of the buckets
 * around it. Columns wrap on a planet.
 */
export function createValleys(
	rivers: { points: Position[]; order: number }[],
	extent: WorldExtent,
	cell: number,
	glacial?: (x: number, y: number) => number
): Valleys {
	const planet = spansGlobe(extent);
	const turn = extent.maxX - extent.minX;
	const halfWidth = (order: number) => cell * (WIDTH_BASE + WIDTH_PER_ORDER * order);

	let segments = 0;
	let maxOrder = 1;
	for (const river of rivers) {
		segments += river.points.length - 1;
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
	let n = 0;
	for (const river of rivers) {
		for (let i = 1; i < river.points.length; i++) {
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
			ice[n] = glacial ? Math.min(1, Math.max(0, glacial((x0! + x1!) / 2, (y0! + y1) / 2))) : 0;
			width[n] = halfWidth(order[n]!) * (1 + TROUGH_WIDENING * ice[n]!);
			n++;
		}
	}

	// Buckets, compressed: the segments of bucket b are entries[starts[b]] to entries[starts[b + 1]].
	let size = halfWidth(maxOrder);
	for (let k = 0; k < n; k++) size = Math.max(size, width[k]!);
	const columns = Math.max(1, Math.ceil(turn / size));
	const rows = Math.max(1, Math.ceil((extent.maxY - extent.minY) / size));
	const column = (x: number) => {
		const c = Math.floor((x - extent.minX) / size);
		return planet ? ((c % columns) + columns) % columns : Math.min(columns - 1, Math.max(0, c));
	};
	const row = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor((y - extent.minY) / size)));
	const counts = new Uint32Array(columns * rows + 1);
	const visit = (k: number, f: (bucket: number) => void) => {
		const r0 = row(Math.min(ay[k]!, by[k]!));
		const r1 = row(Math.max(ay[k]!, by[k]!));
		const x0 = Math.min(ax[k]!, bx[k]!);
		const span = Math.min(columns, Math.floor((Math.max(ax[k]!, bx[k]!) - x0) / size) + 2);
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

	// Each segment is measured once per query even if it sits in several buckets.
	const seen = new Uint32Array(n);
	let stamp = 0;

	// Candidates of a query and their distances, reused: queries run for every pixel of a tile.
	const found = new Uint32Array(n);
	const distances = new Float64Array(n);

	/** Distance from a point to segment k, from the copy of the point nearest it on a planet. */
	const measure = (k: number, x: number, y: number, scale: number) => {
		let px = x;
		if (planet) px += Math.round(((ax[k]! + bx[k]!) / 2 - px) / turn) * turn;
		return segmentDistance(px, y, ax[k]!, ay[k]!, bx[k]!, by[k]!, scale);
	};

	/** The segments within one bucket of the point, with their distances; returns how many. */
	const around = (x: number, y: number): number => {
		stamp++;
		if (stamp === 0xffffffff) {
			seen.fill(0);
			stamp = 1;
		}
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
					found[count] = k;
					distances[count++] = measure(k, x, y, scale);
				}
			}
		}
		return count;
	};

	/** The segments of a list, with their distances; returns how many. */
	const among = (list: Uint32Array, x: number, y: number): number => {
		const scale = Math.max(MIN_LON_SCALE, Math.cos((y * Math.PI) / 180));
		for (let e = 0; e < list.length; e++) {
			const k = list[e]!;
			found[e] = k;
			distances[e] = measure(k, x, y, scale);
		}
		return list.length;
	};

	const valleysFrom = (search: (x: number, y: number) => number): Omit<Valleys, 'within'> => ({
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
			const count = search(x, y);
			for (let e = 0; e < count; e++) {
				const k = found[e]!;
				const o = order[k]!;
				const g = ice[k]!;
				const t = distances[e]! / width[k]!;
				if (t >= 1) continue;
				if (t < near) near = t;
				const riverFloor = Math.min(FLOOR_CAP, Math.max(0, (o - 2) * FLOOR_PER_ORDER));
				const floor = riverFloor + (TROUGH_FLOOR - riverFloor) * g;
				const u = Math.max(0, (t - floor) / (1 - floor));
				const river = o <= 2 ? (1 - u) ** 1.4 : 1 - u * u * (3 - 2 * u);
				const shape = g > 0 ? river + (1 - u ** TROUGH_WALL - river) * g : river;
				const depth = Math.min(DEPTH_CAP, DEPTH_BASE + DEPTH_PER_ORDER * o) * amplitude;
				if (depth * shape > carve) carve = depth * shape;
			}
			out.carve = carve;
			out.near = near;
			return out;
		}
	});

	const whole = valleysFrom(around);
	return {
		...whole,
		within(bounds) {
			// Segments whose box, grown by their own valley's half-width (wider in
			// longitude towards the poles), meets the bounds: every segment that can
			// carve inside them. `distance` inside them is exact only that close.
			const lat = Math.max(Math.abs(bounds.minY), Math.abs(bounds.maxY));
			const scale = Math.max(MIN_LON_SCALE, Math.cos((Math.min(90, lat + size) * Math.PI) / 180));
			const picked: number[] = [];
			for (let k = 0; k < n; k++) {
				const grow = width[k]!;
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
			const list = Uint32Array.from(picked);
			const inside = (x: number, y: number) =>
				y >= bounds.minY &&
				y <= bounds.maxY &&
				(planet
					? (((x - bounds.minX) % turn) + turn) % turn <= bounds.maxX - bounds.minX
					: x >= bounds.minX && x <= bounds.maxX);
			const restricted = valleysFrom((x, y) => (inside(x, y) ? among(list, x, y) : around(x, y)));
			return { ...restricted, within: this.within };
		}
	};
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
	return hypot(qx - t * dx, qy - t * dy);
}
