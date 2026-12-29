import type { Position } from '$world/geometry/geometry.js';
import type { Feature, FeatureCollection } from '../geojson.js';
import { CAP_LATITUDE, POLES, fromCapPlane, toCapPlane } from './capPlane.js';
import type { Pole } from './capPlane.js';

/** Longitudes further apart than this are joined round the pole, not straight over the ground. */
export const WIDEST_STEP = 20;

/**
 * A planet's shapes as the map's tiles can draw them: ending at the rims of
 * the caps, which draw the rest.
 *
 * MapLibre brings a place past its limit down to it along the meridian. That
 * bends the last stretch of a line that leaves the map, so that it reaches the
 * rim elsewhere than the cap draws it, and lays the rest along the rim, for
 * labels to stand on. And it lays the top of a continent, a hole in the sea,
 * along the top of the sea itself: a hole that touches its area's edge so is
 * lost, and the continent painted over.
 */
export function cutAtRims(collection: FeatureCollection): FeatureCollection {
	let cut = false;
	const features: Feature[] = [];
	for (const feature of collection.features) {
		const geometry = cutGeometry(feature.geometry);
		if (geometry !== feature.geometry) cut = true;
		if (geometry === feature.geometry) features.push(feature);
		else if (geometry) features.push({ ...feature, geometry });
	}
	return cut ? { ...collection, features } : collection;
}

type Ring = readonly Position[];

/** The same geometry where it crosses no rim; none where nothing of it is left. */
function cutGeometry(geometry: Feature['geometry']): Feature['geometry'] | undefined {
	switch (geometry.type) {
		case 'LineString':
		case 'MultiLineString': {
			const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
			if (!lines.some((line) => line.some(([, lat]) => capOf(lat) !== 0))) return geometry;
			const left = lines.flatMap(cutLineAtRims);
			if (left.length === 0) return undefined;
			return left.length === 1
				? { type: 'LineString', coordinates: left[0]! }
				: { type: 'MultiLineString', coordinates: left };
		}
		case 'Polygon':
		case 'MultiPolygon': {
			const areas = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
			let left: Position[][][] = areas;
			for (const pole of POLES) {
				if (left.some((rings) => rings[0]!.some(([, lat]) => capOf(lat) === pole)))
					left = left.flatMap((rings) => cutArea(rings, pole));
			}
			if (left === areas) return geometry;
			if (left.length === 0) return undefined;
			return left.length === 1
				? { type: 'Polygon', coordinates: left[0]! }
				: { type: 'MultiPolygon', coordinates: left };
		}
		default:
			return geometry;
	}
}

/** Which cap a latitude is in: 0 for neither. */
const capOf = (lat: number): Pole | 0 => (lat > CAP_LATITUDE ? 1 : lat < -CAP_LATITUDE ? -1 : 0);

/** The stretches of a line outside the caps. */
export function cutLineAtRims(line: Ring): Position[][] {
	const out: Position[][] = [];
	let stretch: Position[] = [];
	line.forEach((to, i) => {
		const from = line[i - 1];
		const cap = capOf(to[1]);
		const before = from ? capOf(from[1]) : cap;
		if (from && before !== cap) {
			if (before !== 0) stretch.push(crossing(from, to, before));
			if (cap !== 0) stretch.push(crossing(from, to, cap));
		}
		if (cap === 0) stretch.push(to);
		else {
			if (stretch.length > 1) out.push(stretch);
			stretch = [];
		}
	});
	if (stretch.length > 1) out.push(stretch);
	return out;
}

/** Where the line between two places, one of them in a pole's cap, crosses its rim as the cap draws it. */
function crossing(from: Position, to: Position, pole: Pole): Position {
	const rim = pole * CAP_LATITUDE;
	if (Math.abs(to[0] - from[0]) > WIDEST_STEP) {
		const t = (rim - from[1]) / (to[1] - from[1]);
		return [from[0] + (to[0] - from[0]) * t, rim];
	}
	const [ax, ay] = toCapPlane(pole, from[0], from[1]);
	const [bx, by] = toCapPlane(pole, to[0], to[1]);
	const at = (t: number): Position => fromCapPlane(pole, ax + (bx - ax) * t, ay + (by - ay) * t);
	let inside = capOf(from[1]) === pole ? 0 : 1;
	let outside = 1 - inside;
	for (let n = 0; n < 30; n++) {
		const middle = (inside + outside) / 2;
		if (capOf(at(middle)[1]) === pole) inside = middle;
		else outside = middle;
	}
	const [lon] = at(outside);
	return [lon + 360 * Math.round((from[0] - lon) / 360), rim];
}

/**
 * What is left of an area without a pole's cap, in as many parts as that
 * leaves. Its rings are taken apart at the rim, all with the area on their
 * left, and each stretch that ends there goes on along the rim to where the
 * next begins.
 */
function cutArea(rings: readonly Ring[], pole: Pole): Position[][][] {
	const whole: Position[][] = [];
	const stretches: Position[][] = [];
	let outerIsWhole = false;
	rings.forEach((ring, n) => {
		const open = ring.slice(0, -1);
		if (signedArea(ring) > 0 !== (n === 0)) open.reverse();
		const inCap = open.map(([, lat]) => capOf(lat) === pole);
		const begin = open.findIndex((_, i) => !inCap[i] && inCap[(i || open.length) - 1]);
		if (begin < 0) {
			if (inCap[0]) return;
			whole.push([...ring]);
			if (n === 0) outerIsWhole = true;
			return;
		}
		let stretch: Position[] | undefined;
		for (let k = 0; k < open.length; k++) {
			const i = (begin + k) % open.length;
			if (inCap[i]) continue;
			const [before, after] = [(i || open.length) - 1, (i + 1) % open.length];
			if (inCap[before]) stretch = [crossing(open[before]!, open[i]!, pole)];
			stretch!.push(open[i]!);
			if (inCap[after]) {
				stretch!.push(crossing(open[i]!, open[after]!, pole));
				stretches.push(stretch!);
			}
		}
	});
	if (outerIsWhole) return [whole];

	const parts: Position[][] = [];
	const left = new Set(stretches);
	for (const first of stretches) {
		if (!left.delete(first)) continue;
		const part = [...first];
		for (;;) {
			// The area lies to the left of a line that leaves over the rim: to
			// the west of it in the north, and to the east in the south.
			const [end] = part[part.length - 1]!;
			let next: Position[] | undefined;
			let nearest = pole * (end - first[0]![0]);
			if (!(nearest > 0)) nearest = Infinity;
			for (const other of left) {
				const along = pole * (end - other[0]![0]);
				if (along > 0 && along < nearest) [next, nearest] = [other, along];
			}
			if (!next) break;
			left.delete(next);
			part.push(...next);
		}
		part.push(part[0]!);
		parts.push(part);
	}
	const areas = parts.map((part) => [part]);
	for (const hole of whole) {
		const around = parts.findIndex((part) => holds(part, hole[0]!));
		if (around >= 0) areas[around]!.push(hole);
	}
	return areas;
}

/** Twice the area of a ring in square degrees, positive where it runs anticlockwise. */
function signedArea(ring: Ring): number {
	let sum = 0;
	for (let i = 1; i < ring.length; i++) {
		const [ax, ay] = ring[i - 1]!;
		const [bx, by] = ring[i]!;
		sum += ax * by - bx * ay;
	}
	return sum;
}

function holds(ring: Ring, [x, y]: Position): boolean {
	let inside = false;
	for (let i = 1; i < ring.length; i++) {
		const [ax, ay] = ring[i - 1]!;
		const [bx, by] = ring[i]!;
		if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
	}
	return inside;
}
