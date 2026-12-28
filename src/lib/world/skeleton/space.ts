import { FACE_FRAMES } from '../fields/cubeSphere.js';
import { KM_PER_DEGREE } from '../fields/lonLatGrid.js';
import type { WorldExtent } from '../model/types.js';

/**
 * Where the skeleton's curves lie on a planet's cube-sphere, as places in
 * space: km from the planet's centre. A straight line between two of them is
 * within a few parts in a million of the way over the ground, as far as a
 * valley reaches, and costs no trigonometry. East, north and longitude never
 * come into it, so nothing changes at the poles or the antimeridian.
 */

const RADIANS = Math.PI / 180;
/** The planet's radius, km: a degree of arc is `KM_PER_DEGREE`. */
export const RADIUS_KM = KM_PER_DEGREE / RADIANS;

/** The places of a set of samples. */
export interface Places {
	x: Float64Array;
	y: Float64Array;
	z: Float64Array;
}

export type Place = [number, number, number];

export function placeOf(longitude: number, latitude: number, out: Place): Place {
	const lambda = longitude * RADIANS;
	const phi = latitude * RADIANS;
	const across = RADIUS_KM * Math.cos(phi);
	out[0] = across * Math.cos(lambda);
	out[1] = across * Math.sin(lambda);
	out[2] = RADIUS_KM * Math.sin(phi);
	return out;
}

/** The longitude and latitude of a place, the longitude within half a turn of `near`. */
export function onMap(x: number, y: number, z: number, near = 0): [number, number] {
	const longitude = Math.atan2(y, x) / RADIANS;
	return [
		longitude + 360 * Math.round((near - longitude) / 360),
		Math.atan2(z, Math.sqrt(x * x + y * y)) / RADIANS
	];
}

/** Brings a place back to the ground, `Places` entry `at`. */
export function setOnGround(out: Places, at: number, x: number, y: number, z: number): void {
	const share = RADIUS_KM / Math.sqrt(x * x + y * y + z * z);
	out.x[at] = x * share;
	out.y[at] = y * share;
	out.z[at] = z * share;
}

/** The straight distance between two places of a set, km. */
export function chordKm(places: Places, i: number, j: number): number {
	const dx = places.x[j]! - places.x[i]!;
	const dy = places.y[j]! - places.y[i]!;
	const dz = places.z[j]! - places.z[i]!;
	return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// --- The plane round a place ------------------------------------------------

/**
 * A plane touching the ground at a place, its axes pointing east and north
 * there. Positions on it are counted in degrees of `KM_PER_DEGREE` km, as if
 * the place lay on the equator: within the few tens of km it is used for,
 * what is written for a map holds on it as it stands.
 */
export interface Plane {
	/** The unit vectors up, east (level, so its third number is 0) and north. */
	ux: number;
	uy: number;
	uz: number;
	ex: number;
	ey: number;
	nx: number;
	ny: number;
	nz: number;
}

export function planeAt(places: Places, j: number): Plane {
	const ux = places.x[j]! / RADIUS_KM;
	const uy = places.y[j]! / RADIUS_KM;
	const uz = places.z[j]! / RADIUS_KM;
	const across = Math.sqrt(ux * ux + uy * uy);
	// Over a pole every way is level: any will do for east.
	const ex = across > 1e-9 ? -uy / across : 0;
	const ey = across > 1e-9 ? ux / across : 1;
	return { ux, uy, uz, ex, ey, nx: -uz * ey, ny: uz * ex, nz: ux * ey - uy * ex };
}

/** East of the plane's middle, in its degrees. */
export function eastOn(plane: Plane, x: number, y: number): number {
	return (x * plane.ex + y * plane.ey) / KM_PER_DEGREE;
}

/** North of the plane's middle, in its degrees. */
export function northOn(plane: Plane, x: number, y: number, z: number): number {
	return (x * plane.nx + y * plane.ny + z * plane.nz) / KM_PER_DEGREE;
}

/** The place on the ground under a position on the plane. */
export function underPlane(plane: Plane, east: number, north: number, out: Place): Place {
	const e = east * KM_PER_DEGREE;
	const n = north * KM_PER_DEGREE;
	const up = Math.sqrt(RADIUS_KM * RADIUS_KM - e * e - n * n);
	out[0] = up * plane.ux + e * plane.ex + n * plane.nx;
	out[1] = up * plane.uy + e * plane.ey + n * plane.ny;
	out[2] = up * plane.uz + n * plane.nz;
	return out;
}

// --- The index ----------------------------------------------------------------

/**
 * Buckets on the faces of a cube: `size` a side, at even angles from each
 * face's middle, numbered as the cells of a cube-sphere are.
 */
export interface FaceIndex {
	size: number;
	/** Bucket `b` holds `items` from `starts[b]` to `starts[b + 1] - 1`. */
	starts: Int32Array;
	items: Int32Array;
	/** Per item, in the same order, its span's ball and reach: x, y, z, radius, reach. */
	itemBoxes: Float64Array;
}

const QUARTER = Math.PI / 4;

// The valleys and the ridges round a place are looked up one after the other,
// in buckets of one size: the last place's is kept.
let bucketX = NaN;
let bucketY = NaN;
let bucketZ = NaN;
let bucketSize = 0;
let lastBucket = 0;

/** The bucket a place falls in. */
export function faceBucket(size: number, x: number, y: number, z: number): number {
	if (x === bucketX && y === bucketY && z === bucketZ && size === bucketSize) return lastBucket;
	bucketX = x;
	bucketY = y;
	bucketZ = z;
	bucketSize = size;
	const ax = Math.abs(x);
	const ay = Math.abs(y);
	const az = Math.abs(z);
	let face: number;
	if (az > ax && az > ay) face = z > 0 ? 4 : 5;
	else if (ax >= ay) face = x > 0 ? 0 : 2;
	else face = y > 0 ? 1 : 3;
	const f = FACE_FRAMES[face]!;
	const depth = x * f[0] + y * f[1] + z * f[2];
	const scale = size / (2 * QUARTER);
	const u = (Math.atan((x * f[3] + y * f[4] + z * f[5]) / depth) + QUARTER) * scale;
	const v = (Math.atan((x * f[6] + y * f[7] + z * f[8]) / depth) + QUARTER) * scale;
	const column = Math.min(size - 1, Math.max(0, Math.floor(u)));
	const row = Math.min(size - 1, Math.max(0, Math.floor(v)));
	return (lastBucket = (face * size + row) * size + column);
}

/**
 * Calls `visit` with each run of buckets, first and last, that a cap of the
 * ground may reach: every one it does reach, and a few round it. The cap is
 * the places within `angle`, under a quarter turn, of the unit vector given.
 */
export function bucketsInCap(
	size: number,
	x: number,
	y: number,
	z: number,
	angle: number,
	visit: (first: number, last: number) => void
): void {
	const sine = Math.sin(angle);
	const scale = size / (2 * QUARTER);
	// A face reaches this far from its middle, at its corners.
	const outside = Math.cos(Math.min(Math.PI, Math.acos(1 / Math.sqrt(3)) + angle));
	for (let face = 0; face < 6; face++) {
		const f = FACE_FRAMES[face]!;
		const depth = x * f[0] + y * f[1] + z * f[2];
		if (depth < outside - 1e-12) continue;
		const u = x * f[3] + y * f[4] + z * f[5];
		const v = x * f[6] + y * f[7] + z * f[8];
		// Columns are turns about the axis the rows run along, and rows the
		// other way round: a cap spans the more turns the nearer it is to it.
		const spread = (aside: number): number => {
			const level = Math.sqrt(Math.max(0, 1 - aside * aside));
			return level > sine ? Math.asin(sine / level) : Math.PI;
		};
		const alongU = Math.atan2(u, depth);
		const alongV = Math.atan2(v, depth);
		const wideU = spread(v) + 1e-9;
		const wideV = spread(u) + 1e-9;
		const c0 = Math.max(0, Math.floor((alongU - wideU + QUARTER) * scale));
		const c1 = Math.min(size - 1, Math.floor((alongU + wideU + QUARTER) * scale));
		const r0 = Math.max(0, Math.floor((alongV - wideV + QUARTER) * scale));
		const r1 = Math.min(size - 1, Math.floor((alongV + wideV + QUARTER) * scale));
		if (c0 > c1) continue;
		for (let r = r0; r <= r1; r++) {
			const start = (face * size + r) * size;
			visit(start + c0, start + c1);
		}
	}
}

/**
 * The index of spans whose samples lie in balls (x, y, z, radius: four
 * numbers each), with how far each is to be found from, km.
 */
export function buildFaceIndex(
	balls: Float64Array,
	reach: Float32Array,
	bucketKm: number
): FaceIndex {
	const count = reach.length;
	const size = Math.max(1, Math.ceil((90 * KM_PER_DEGREE) / bucketKm));
	const counts = new Int32Array(6 * size * size);
	const bucketEnd = new Int32Array(count);
	let buckets = new Int32Array(Math.max(64, count * 8));
	let total = 0;
	const add = (first: number, last: number): void => {
		if (total + last - first + 1 > buckets.length) {
			const grown = new Int32Array(Math.max(buckets.length * 2, total + last - first + 1));
			grown.set(buckets);
			buckets = grown;
		}
		for (let b = first; b <= last; b++) {
			counts[b] = counts[b]! + 1;
			buckets[total++] = b;
		}
	};
	for (let s = 0; s < count; s++) {
		const x = balls[4 * s]!;
		const y = balls[4 * s + 1]!;
		const z = balls[4 * s + 2]!;
		// The ball's middle lies a little under the ground: the angle within
		// which the ground is this near to it.
		const depth = Math.sqrt(x * x + y * y + z * z);
		const within = (balls[4 * s + 3]! + reach[s]!) * (1 + 1e-9);
		const angle = 2 * Math.asin(Math.min(1, within / (2 * Math.sqrt(RADIUS_KM * depth))));
		bucketsInCap(size, x / depth, y / depth, z / depth, angle, add);
		bucketEnd[s] = total;
	}
	const starts = new Int32Array(counts.length + 1);
	for (let b = 0; b < counts.length; b++) starts[b + 1] = starts[b]! + counts[b]!;
	const items = new Int32Array(total);
	// Read in turn for every query in a bucket, so kept together.
	const itemBoxes = new Float64Array(total * 5);
	const fill = starts.slice(0, counts.length);
	for (let s = 0, k = 0; s < count; s++) {
		for (; k < bucketEnd[s]!; k++) {
			const b = buckets[k]!;
			const at = fill[b]!;
			fill[b] = at + 1;
			items[at] = s;
			for (let n = 0; n < 4; n++) itemBoxes[at * 5 + n] = balls[4 * s + n]!;
			itemBoxes[at * 5 + 4] = reach[s]!;
		}
	}
	return { size, starts, items, itemBoxes };
}

/** Whether any bucket the bounds may reach holds something. */
export function anyInBounds(index: FaceIndex, bounds: WorldExtent): boolean {
	if (index.items.length === 0) return false;
	const middle = placeOf(
		(bounds.minX + bounds.maxX) / 2,
		(bounds.minY + bounds.maxY) / 2,
		[0, 0, 0]
	);
	// The farthest of the bounds is one of their corners, unless they are very wide.
	let nearest = bounds.maxX - bounds.minX > 180 ? -1 : 1;
	for (const x of [bounds.minX, bounds.maxX]) {
		for (const y of [bounds.minY, bounds.maxY]) {
			const corner = placeOf(x, Math.max(-90, Math.min(90, y)), [0, 0, 0]);
			const dot = corner[0] * middle[0] + corner[1] * middle[1] + corner[2] * middle[2];
			nearest = Math.min(nearest, dot / (RADIUS_KM * RADIUS_KM));
		}
	}
	if (nearest < 0.5) return true;
	let found = false;
	const [x, y, z] = middle;
	const angle = Math.acos(Math.min(1, nearest)) + 1e-6;
	bucketsInCap(index.size, x / RADIUS_KM, y / RADIUS_KM, z / RADIUS_KM, angle, (first, last) => {
		found ||= index.starts[last + 1]! > index.starts[first]!;
	});
	return found;
}
