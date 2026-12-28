import type { Position } from '../geometry/geometry.js';
import type { WorldExtent } from '../model/types.js';
import { spansGlobe } from '../model/types.js';
import { mapOf, RADIUS, vectorsOf } from '../generation/rivers/onSphere.js';
import type { Point, Vector } from '../generation/rivers/lines.js';
import { directionAt } from './onCube.js';

/**
 * What the detail of a line - a river's meanders, a border's wiggles - is
 * worked out on. On a map its points are longitudes and latitudes. On a
 * planet they are places in space, in degrees of arc from its middle, so a
 * line's detail is as large near a pole as anywhere, whichever way it runs.
 */
export interface Surface {
	readonly inSpace: boolean;
	/** The points of a stored line. */
	places(line: Position[]): Point[];
	/** A point as longitude and latitude, the longitude the one nearest `near` on a planet. */
	position(p: Point, near: number): Position;
	/** The same point as near as it comes to another: a planet's map repeats itself. */
	beside(p: Point, to: Point): Point;
	/** What lies to the left of a unit direction at a point: as long, and along the ground. */
	left(direction: Point, at: Point): Point;
}

const pointsOf = new WeakMap<Position[], Vector[]>();

export const inSpace: Surface = {
	inSpace: true,
	places(line) {
		let made = pointsOf.get(line);
		if (!made) {
			const at = vectorsOf(line);
			made = line.map((_, i) => [at[3 * i]!, at[3 * i + 1]!, at[3 * i + 2]!]);
			pointsOf.set(line, made);
		}
		return made;
	},
	position: (p, near) => mapOf(p as Vector, near),
	beside: (p) => p,
	left(direction, at) {
		const [dx, dy, dz] = direction as Vector;
		const [x, y, z] = at as Vector;
		return [(y * dz - z * dy) / RADIUS, (z * dx - x * dz) / RADIUS, (x * dy - y * dx) / RADIUS];
	}
};

export function onMap(extent: WorldExtent): Surface {
	const turn = spansGlobe(extent) ? extent.maxX - extent.minX : 0;
	return {
		inSpace: false,
		places: (line) => line,
		position: (p) => p as Position,
		beside: (p, to) => (turn > 0 ? [p[0] + Math.round((to[0] - p[0]) / turn) * turn, p[1]] : p),
		left: ([dx, dy]) => [-dy!, dx!]
	};
}

/** A place in space, in degrees of arc. */
export function placeAt(x: number, y: number): Vector {
	const [dx, dy, dz] = directionAt(x, y);
	return [dx * RADIUS, dy * RADIUS, dz * RADIUS];
}

/** The length of a difference between two points. */
export const length = (d: Point): number =>
	d.length === 2 ? Math.hypot(d[0], d[1]) : Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);

/** `b` less `a`. */
export const from = (a: Point, b: Point): Point =>
	a.length === 2 ? [b[0] - a[0], b[1] - a[1]] : [b[0] - a[0], b[1] - a[1], (b as Vector)[2] - a[2]];

/** A difference as long as 1, or `none` when it has no length to speak of. */
export function unit(d: Point, none: Point): Point {
	const n = length(d);
	return n > 1e-9 ? (d.map((v) => v / n) as Point) : none;
}

/** The distance in space from a point to a segment, squared. */
export function segmentDistanceSq(
	px: number,
	py: number,
	pz: number,
	ax: number,
	ay: number,
	az: number,
	bx: number,
	by: number,
	bz: number
): number {
	const dx = bx - ax;
	const dy = by - ay;
	const dz = bz - az;
	const ex = px - ax;
	const ey = py - ay;
	const ez = pz - az;
	const long = dx * dx + dy * dy + dz * dz;
	let t = long > 0 ? (ex * dx + ey * dy + ez * dz) / long : 0;
	t = t < 0 ? 0 : t > 1 ? 1 : t;
	const ox = ex - t * dx;
	const oy = ey - t * dy;
	const oz = ez - t * dz;
	return ox * ox + oy * oy + oz * oz;
}

/**
 * Segments in space, to find those within `reach` of a place: kept in cubes
 * twice as wide, so that a place needs at most eight of them.
 */
export class SegmentsInSpace {
	/** Both ends of each segment, six numbers. */
	readonly ends: number[] = [];
	readonly #cubes = new Map<number, number[]>();
	readonly #width: number;
	readonly #across: number;

	constructor(readonly reach: number) {
		this.#width = 2.1 * reach;
		this.#across = 2 * Math.ceil(RADIUS / this.#width + 1) + 1;
	}

	#line(v: number): number {
		return Math.floor(v / this.#width) + (this.#across >> 1);
	}

	/** Adds a segment, numbered from 0 on. */
	add(a: Vector, b: Vector): void {
		const id = this.ends.length / 6;
		this.ends.push(...a, ...b);
		// Every cube it comes within a fortieth of the width of, by places along it.
		const long = length(from(a, b));
		const pieces = Math.max(1, Math.ceil(long / (0.05 * this.#width)));
		let last = -1;
		for (let k = 0; k <= pieces; k++) {
			const t = k / pieces;
			const key = this.#key(
				this.#line(a[0] + (b[0] - a[0]) * t),
				this.#line(a[1] + (b[1] - a[1]) * t),
				this.#line(a[2] + (b[2] - a[2]) * t)
			);
			if (key === last) continue;
			last = key;
			const list = this.#cubes.get(key);
			if (!list) this.#cubes.set(key, [id]);
			else if (list[list.length - 1] !== id) list.push(id);
		}
	}

	#key(i: number, j: number, k: number): number {
		return (i * this.#across + j) * this.#across + k;
	}

	/** Calls `visit` for every segment within reach of a place, and some others; some twice. */
	near(x: number, y: number, z: number, visit: (segment: number) => void): void {
		// Half the width, a little more than the reach: the place of a segment
		// noted in a cube may lie that much further than its nearest.
		const r = this.#width / 2;
		const [i0, i1] = [this.#line(x - r), this.#line(x + r)];
		const [j0, j1] = [this.#line(y - r), this.#line(y + r)];
		const [k0, k1] = [this.#line(z - r), this.#line(z + r)];
		for (let i = i0; i <= i1; i++) {
			for (let j = j0; j <= j1; j++) {
				for (let k = k0; k <= k1; k++) {
					const list = this.#cubes.get(this.#key(i, j, k));
					if (list) for (const id of list) visit(id);
				}
			}
		}
	}

	/** How far a place is from a segment. */
	distance(segment: number, x: number, y: number, z: number): number {
		const e = this.ends;
		const k = 6 * segment;
		return Math.sqrt(
			segmentDistanceSq(x, y, z, e[k]!, e[k + 1]!, e[k + 2]!, e[k + 3]!, e[k + 4]!, e[k + 5]!)
		);
	}
}
