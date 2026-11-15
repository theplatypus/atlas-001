import { arcDistance } from '$world/model/types.js';

/** Kilometres in a degree of arc: worlds are Earth-sized. */
export const KM_PER_DEGREE = 111.19;

export type Point = [number, number];

/** Great-circle distance between two lon/lat points, in kilometres. */
export function distanceKm(a: Point, b: Point): number {
	return arcDistance(a[0], a[1], b[0], b[1]) * KM_PER_DEGREE;
}

/** A distance as a person reads it: metres when short, whole kilometres when long. */
export function formatDistance(km: number): string {
	if (km < 1) return `${Math.round(km * 1000)} m`;
	if (km < 100) return `${km.toFixed(1)} km`;
	return `${Math.round(km).toLocaleString('en-US')} km`;
}

/**
 * The shortest way between two points over the sphere, as a line of points.
 *
 * What the ruler measures is the great-circle distance, so that is what it
 * draws: on a flat map it bows towards the pole, as a flight path does.
 * Longitudes run on continuously, so a path across the antimeridian is one
 * line rather than one that crosses the whole map.
 */
export function greatCirclePath(a: Point, b: Point, segments = 64): Point[] {
	const toRad = Math.PI / 180;
	const vector = ([lon, lat]: Point) => [
		Math.cos(lat * toRad) * Math.cos(lon * toRad),
		Math.cos(lat * toRad) * Math.sin(lon * toRad),
		Math.sin(lat * toRad)
	];
	const p = vector(a);
	const q = vector(b);
	const dot = Math.min(1, Math.max(-1, p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!));
	const angle = Math.acos(dot);
	if (angle < 1e-9) return [a, b];
	const out: Point[] = [];
	let previous = a[0];
	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const s = Math.sin((1 - t) * angle) / Math.sin(angle);
		const r = Math.sin(t * angle) / Math.sin(angle);
		const x = s * p[0]! + r * q[0]!;
		const y = s * p[1]! + r * q[1]!;
		const z = s * p[2]! + r * q[2]!;
		let lon = Math.atan2(y, x) / toRad;
		const lat = Math.atan2(z, Math.hypot(x, y)) / toRad;
		while (lon - previous > 180) lon -= 360;
		while (previous - lon > 180) lon += 360;
		previous = lon;
		out.push([lon, lat]);
	}
	return out;
}
