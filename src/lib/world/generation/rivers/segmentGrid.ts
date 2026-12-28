import { FACE_FRAMES } from '../../fields/cubeSphere.js';
import type { Position } from '../../geometry/geometry.js';
import { hypot } from '../../geometry/hypot.js';
import { bucketsInCap } from '../../skeleton/space.js';
import type { Vector } from './lines.js';
import { gnomonicAt, mapOf, RADIUS, vectorOf, vectorsOf } from './onSphere.js';

/** One segment of a line, as `SegmentGrid.near` reports it: in the frame of the place asked about. */
export interface GridSegment {
	/** Which line it belongs to. */
	owner: number;
	/** Its end's place on the line: segment `i` runs from point `i - 1` to point `i`. */
	index: number;
	ax: number;
	ay: number;
	bx: number;
	by: number;
}

/** Called for a segment near another, with the ends of that one in the same frame. */
type Visit = (segment: GridSegment, a: Position, b: Position) => void;

/** Segments of lines, to find those near a place without comparing every two. */
export interface SegmentIndex {
	add(owner: number, line: Position[]): void;
	/** Calls `visit` once for every segment that may come within `pad` of the segment from `a` to `b`. */
	near(a: Position, b: Position, pad: number, visit: Visit): void;
	/** The place `u` of the way along the segment last visited, in the frame `a` was given in. */
	placeOn(segment: GridSegment, u: number): Position;
}

/** The box a set of lines lies in: minX, minY, maxX, maxY. */
export type LineBounds = [number, number, number, number];

export function boundsOf(lines: Iterable<Position[]>): LineBounds {
	const bounds: LineBounds = [Infinity, Infinity, -Infinity, -Infinity];
	for (const line of lines) {
		for (const [x, y] of line) {
			if (x < bounds[0]) bounds[0] = x;
			if (y < bounds[1]) bounds[1] = y;
			if (x > bounds[2]) bounds[2] = x;
			if (y > bounds[3]) bounds[3] = y;
		}
	}
	return bounds[0] <= bounds[2] ? bounds : [0, 0, 0, 0];
}

/**
 * Segments of lines on a flat map, in a grid of square buckets. On a world that wraps round, the buckets do
 * too: a line running past the seam is found from either side of it.
 */
export class SegmentGrid implements SegmentIndex {
	/** The first entry of each bucket's list, -1 for none; then by entry, its segment and the next. */
	private readonly first: Int32Array;
	private readonly entries: number[] = [];
	private readonly owners: number[] = [];
	private readonly indices: number[] = [];
	private readonly coordinates: number[] = [];
	/** The last query that visited each segment. */
	private readonly visited: number[] = [];
	private query = 0;
	private readonly minX: number;
	private readonly minY: number;
	private readonly width: number;
	private readonly columns: number;
	private readonly rows: number;

	/**
	 * @param size how wide a bucket is, in world units
	 * @param bounds where the lines lie; what runs past them goes to the outermost buckets
	 * @param span the width of a world that wraps round, 0 for one that does not
	 */
	constructor(
		private readonly size: number,
		bounds: LineBounds,
		private readonly span = 0
	) {
		const [minX, minY, maxX, maxY] = bounds;
		this.minX = minX;
		this.minY = minY;
		this.columns = Math.max(
			1,
			Math.floor((span > 0 ? span : maxX - minX) / size) + (span > 0 ? 0 : 1)
		);
		this.width = span > 0 ? span / this.columns : size;
		this.rows = Math.floor((maxY - minY) / size) + 1;
		this.first = new Int32Array(this.columns * this.rows).fill(-1);
	}

	add(owner: number, line: Position[]): void {
		for (let i = 1; i < line.length; i++) {
			const [ax, ay] = line[i - 1]!;
			const [bx, by] = line[i]!;
			const id = this.owners.length;
			this.owners.push(owner);
			this.indices.push(i);
			this.visited.push(0);
			this.coordinates.push(ax, ay, bx, by);
			const u1 = this.column(Math.max(ax, bx));
			const v1 = this.row(Math.max(ay, by));
			for (let u = this.column(Math.min(ax, bx)); u <= u1; u++) {
				for (let v = this.row(Math.min(ay, by)); v <= v1; v++) {
					const bucket = this.bucket(u, v);
					this.entries.push(id, this.first[bucket]!);
					this.first[bucket] = this.entries.length - 2;
				}
			}
		}
	}

	near(a: Position, b: Position, pad: number, visit: Visit): void {
		const query = ++this.query;
		const { span, coordinates } = this;
		const u1 = this.column(Math.max(a[0], b[0]) + pad);
		const v0 = this.row(Math.min(a[1], b[1]) - pad);
		const v1 = this.row(Math.max(a[1], b[1]) + pad);
		for (let u = this.column(Math.min(a[0], b[0]) - pad); u <= u1; u++) {
			for (let v = v0; v <= v1; v++) {
				for (let e = this.first[this.bucket(u, v)]!; e >= 0; e = this.entries[e + 1]!) {
					const id = this.entries[e]!;
					if (this.visited[id] === query) continue;
					this.visited[id] = query;
					const x = coordinates[4 * id]!;
					const turn = span > 0 ? span * Math.round((a[0] - x) / span) : 0;
					const segment = {
						owner: this.owners[id]!,
						index: this.indices[id]!,
						ax: x + turn,
						ay: coordinates[4 * id + 1]!,
						bx: coordinates[4 * id + 2]! + turn,
						by: coordinates[4 * id + 3]!
					};
					visit(segment, a, b);
				}
			}
		}
	}

	placeOn(s: GridSegment, u: number): Position {
		return [s.ax + (s.bx - s.ax) * u, s.ay + (s.by - s.ay) * u];
	}

	/** Not yet brought into the world where it wraps round. */
	private column(x: number): number {
		const u = Math.floor((x - this.minX) / this.width);
		return this.span > 0 ? u : Math.min(this.columns - 1, Math.max(0, u));
	}

	private row(y: number): number {
		return Math.min(this.rows - 1, Math.max(0, Math.floor((y - this.minY) / this.size)));
	}

	private bucket(u: number, v: number): number {
		const { columns } = this;
		return v * columns + (u >= 0 && u < columns ? u : ((u % columns) + columns) % columns);
	}
}

/** How far along the segment from `a` to `b`, 0 to 1, the place nearest (x, y) lies. */
export function nearestOn(
	x: number,
	y: number,
	ax: number,
	ay: number,
	bx: number,
	by: number
): number {
	const dx = bx - ax;
	const dy = by - ay;
	const length2 = dx * dx + dy * dy;
	if (length2 === 0) return 0;
	return Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length2));
}

/**
 * Where segment a-b meets segment c-d, as shares of each: at `a`, if that is
 * already within `pad`, or where they cross, or else where an end of one
 * comes within `pad` of the other.
 */
export function segmentsMeet(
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

/** Half the angle a face spans. */
const QUARTER = Math.PI / 4;
/** The most a step over the ground turns either angle of a face by, for each radian of it. */
const STRETCH = Math.SQRT2 * 1.0001;

/**
 * Segments of lines on a planet, in buckets that are the cells of a cube-sphere.
 * They are handed over on a map of the ground round the start of the segment
 * asked about, as if that were at 0, 0.
 */
export class SphereSegments implements SegmentIndex {
	private readonly first: Int32Array;
	private readonly entries: number[] = [];
	private readonly owners: number[] = [];
	private readonly indices: number[] = [];
	/** Both ends of each segment as places in space. */
	private readonly ends: number[] = [];
	private readonly visited: number[] = [];
	private query = 0;
	/** Buckets along the side of a face. */
	private readonly size: number;
	/** The segment last handed over, and the longitude of the place asked about. */
	private last = 0;
	private near0 = 0;
	/** Face and angles on it of the places last put on one. */
	private readonly from = { face: 0, u: 0, v: 0 };
	private readonly to = { face: 0, u: 0, v: 0 };

	/** @param bucket how wide a bucket is, in degrees of arc */
	constructor(bucket: number) {
		this.size = Math.max(1, Math.ceil(90 / bucket));
		this.first = new Int32Array(6 * this.size * this.size).fill(-1);
	}

	add(owner: number, line: Position[]): void {
		const at = vectorsOf(line);
		for (let i = 1; i < line.length; i++) {
			const id = this.owners.length;
			this.owners.push(owner);
			this.indices.push(i);
			this.visited.push(0);
			const k = 3 * i;
			const [ax, ay, az] = [at[k - 3]!, at[k - 2]!, at[k - 1]!];
			const [bx, by, bz] = [at[k]!, at[k + 1]!, at[k + 2]!];
			this.ends.push(ax, ay, az, bx, by, bz);
			this.buckets(ax, ay, az, bx, by, bz, 0, (first, last) => {
				for (let bucket = first; bucket <= last; bucket++) {
					this.entries.push(id, this.first[bucket]!);
					this.first[bucket] = this.entries.length - 2;
				}
			});
		}
	}

	near(a: Position, b: Position, pad: number, visit: Visit): void {
		this.near0 = a[0];
		this.nearPlaces(vectorOf(a), vectorOf(b), pad, visit);
	}

	/** The same for the way between two places in space. */
	nearPlaces([ax, ay, az]: Vector, [bx, by, bz]: Vector, pad: number, visit: Visit): void {
		const query = ++this.query;
		const { ends } = this;
		const map = gnomonicAt(ax, ay, az);
		let a: Position | undefined;
		let b: Position | undefined;
		this.buckets(ax, ay, az, bx, by, bz, pad / RADIUS, (first, last) => {
			for (let bucket = first; bucket <= last; bucket++) {
				for (let e = this.first[bucket]!; e >= 0; e = this.entries[e + 1]!) {
					const id = this.entries[e]!;
					if (this.visited[id] === query) continue;
					this.visited[id] = query;
					a ??= [0, 0];
					b ??= map.to(bx, by, bz);
					const k = 6 * id;
					const p = map.to(ends[k]!, ends[k + 1]!, ends[k + 2]!);
					const q = map.to(ends[k + 3]!, ends[k + 4]!, ends[k + 5]!);
					this.last = id;
					const segment = {
						owner: this.owners[id]!,
						index: this.indices[id]!,
						ax: p[0],
						ay: p[1],
						bx: q[0],
						by: q[1]
					};
					visit(segment, a, b);
				}
			}
		});
	}

	placeOn(_segment: GridSegment, u: number): Position {
		const k = 6 * this.last;
		const { ends } = this;
		const at = (c: number): number => ends[k + c]! + (ends[k + 3 + c]! - ends[k + c]!) * u;
		return mapOf([at(0), at(1), at(2)], this.near0);
	}

	/** Calls `visit` with runs of buckets, first and last: all that may hold ground within `pad` radians of a segment. */
	private buckets(
		ax: number,
		ay: number,
		az: number,
		bx: number,
		by: number,
		bz: number,
		pad: number,
		visit: (first: number, last: number) => void
	): void {
		const { size, from, to } = this;
		const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2) / RADIUS;
		onFace(ax, ay, az, from);
		onFace(bx, by, bz, to);
		if (from.face === to.face && length < 0.1) {
			// The way over the ground bends off the straight one between the
			// angles of its ends by less than the square of its own.
			const wide = pad * STRETCH + length * length + 1e-12;
			const scale = size / (2 * QUARTER);
			const c0 = Math.floor((Math.min(from.u, to.u) - wide + QUARTER) * scale);
			const c1 = Math.floor((Math.max(from.u, to.u) + wide + QUARTER) * scale);
			const r0 = Math.floor((Math.min(from.v, to.v) - wide + QUARTER) * scale);
			const r1 = Math.floor((Math.max(from.v, to.v) + wide + QUARTER) * scale);
			if (c0 >= 0 && r0 >= 0 && c1 < size && r1 < size) {
				for (let r = r0; r <= r1; r++) {
					const start = (from.face * size + r) * size;
					visit(start + c0, start + c1);
				}
				return;
			}
		}
		// Near the edge of a face, or long: every bucket within reach of its middle.
		const x = ax + bx;
		const y = ay + by;
		const z = az + bz;
		const share = 1 / Math.sqrt(x * x + y * y + z * z);
		const angle = Math.asin(Math.min(1, length / 2)) + pad + 1e-9;
		bucketsInCap(size, x * share, y * share, z * share, angle, visit);
	}
}

/** The face a place lies on, and the angles from the face's middle along its rows and columns. */
function onFace(
	x: number,
	y: number,
	z: number,
	out: { face: number; u: number; v: number }
): void {
	const ax = Math.abs(x);
	const ay = Math.abs(y);
	const az = Math.abs(z);
	if (az > ax && az > ay) out.face = z > 0 ? 4 : 5;
	else if (ax >= ay) out.face = x > 0 ? 0 : 2;
	else out.face = y > 0 ? 1 : 3;
	const f = FACE_FRAMES[out.face]!;
	const depth = x * f[0] + y * f[1] + z * f[2];
	out.u = Math.atan((x * f[3] + y * f[4] + z * f[5]) / depth);
	out.v = Math.atan((x * f[6] + y * f[7] + z * f[8]) / depth);
}
