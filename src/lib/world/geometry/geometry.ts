import type { GeometryId } from '../model/ids.js';

/**
 * Internal geometry representation.
 *
 * Coordinate arrays are GeoJSON-compatible (`[x, y]` positions, rings in
 * outer-first order) so the rendering adapters are trivial, but geometries are
 * NOT wrapped in GeoJSON Features: properties live on graph nodes instead.
 */
export type Position = [number, number];

export interface PointGeometry {
	type: 'Point';
	coordinates: Position;
}

export interface LineStringGeometry {
	type: 'LineString';
	coordinates: Position[];
}

export interface MultiLineStringGeometry {
	type: 'MultiLineString';
	coordinates: Position[][];
}

export interface PolygonGeometry {
	type: 'Polygon';
	coordinates: Position[][];
}

export interface MultiPolygonGeometry {
	type: 'MultiPolygon';
	coordinates: Position[][][];
}

export type Geometry =
	| PointGeometry
	| LineStringGeometry
	| MultiLineStringGeometry
	| PolygonGeometry
	| MultiPolygonGeometry;

export interface GeometryEntry {
	id: GeometryId;
	geometry: Geometry;
}

/** Signed area of a closed ring (positive = counter-clockwise). */
export function ringSignedArea(ring: Position[]): number {
	let sum = 0;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const a = ring[j]!;
		const b = ring[i]!;
		sum += a[0] * b[1] - b[0] * a[1];
	}
	return sum / 2;
}

export function ringCentroid(ring: Position[]): Position {
	const area = ringSignedArea(ring);
	if (Math.abs(area) < 1e-12) {
		// Degenerate ring: fall back to the vertex mean.
		let sx = 0;
		let sy = 0;
		for (const p of ring) {
			sx += p[0];
			sy += p[1];
		}
		const n = Math.max(ring.length, 1);
		return [sx / n, sy / n];
	}
	let cx = 0;
	let cy = 0;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const a = ring[j]!;
		const b = ring[i]!;
		const cross = a[0] * b[1] - b[0] * a[1];
		cx += (a[0] + b[0]) * cross;
		cy += (a[1] + b[1]) * cross;
	}
	return [cx / (6 * area), cy / (6 * area)];
}

export function polygonArea(polygon: PolygonGeometry): number {
	let area = Math.abs(ringSignedArea(polygon.coordinates[0] ?? []));
	for (let i = 1; i < polygon.coordinates.length; i++) {
		area -= Math.abs(ringSignedArea(polygon.coordinates[i]!));
	}
	return area;
}

export function polygonCentroid(polygon: PolygonGeometry): Position {
	return ringCentroid(polygon.coordinates[0] ?? []);
}

/**
 * Area of a ring interpreted as a spherical polygon, in square degrees.
 *
 * The planar area of a lon/lat ring is a projection artifact: the same number
 * of square degrees covers far less ground near the poles. This is the exact
 * spherical formula, scaled so that a small polygon at the equator matches its
 * planar area.
 *
 * The ring must be continuous - vertices may run past +-180 - rather than split
 * at the antimeridian.
 */
export function ringSphericalArea(ring: Position[]): number {
	const toRad = Math.PI / 180;
	let total = 0;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const a = ring[j]!;
		const b = ring[i]!;
		total += (b[0] - a[0]) * toRad * (2 + Math.sin(a[1] * toRad) + Math.sin(b[1] * toRad));
	}
	// Steradians, converted to square degrees of arc.
	return (Math.abs(total) / 2) * (180 / Math.PI) ** 2;
}

/** Even-odd point-in-ring test. Points exactly on an edge are not guaranteed. */
export function pointInRing(ring: Position[], x: number, y: number): boolean {
	let inside = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const a = ring[i]!;
		const b = ring[j]!;
		if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) {
			inside = !inside;
		}
	}
	return inside;
}

export function ringBounds(ring: Position[]): {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
} {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const [x, y] of ring) {
		if (x < minX) minX = x;
		if (y < minY) minY = y;
		if (x > maxX) maxX = x;
		if (y > maxY) maxY = y;
	}
	return { minX, minY, maxX, maxY };
}

/** Closes a ring if the last position does not repeat the first. */
export function closeRing(ring: Position[]): Position[] {
	if (ring.length === 0) return ring;
	const first = ring[0]!;
	const last = ring[ring.length - 1]!;
	if (first[0] === last[0] && first[1] === last[1]) return ring;
	return [...ring, [first[0], first[1]]];
}
