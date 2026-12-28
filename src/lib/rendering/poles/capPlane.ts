import type { Position } from '$world/geometry/geometry.js';

/**
 * The plane a pole's cap is drawn on: the ground above the latitude Web
 * Mercator stops at, seen from over the pole. Distances from the pole are
 * true, and those round it are within a part in a thousand.
 */

/** 1 for the north pole, -1 for the south pole. */
export type Pole = 1 | -1;
export const POLES: readonly Pole[] = [1, -1];

/** Where Web Mercator, and every map tile, stops. */
export const CAP_LATITUDE = 85.0511287798066;
/** The most degrees a cap laps over the map beside it. */
export const MOST_OVERLAP = 0.4;
/**
 * Degrees from the pole to each side of the square the plane is drawn on: past
 * all a cap covers, so that nothing is cut short along its rim.
 */
export const CAP_REACH = 5.5;
/** Places further from the pole than this are drawn as if they were this far. */
const FARTHEST = 3 * CAP_REACH;
const RADIANS = Math.PI / 180;

/** Where a place lies on the plane, from 0 to 1 across the square and down it. */
export function toCapPlane(pole: Pole, lon: number, lat: number): Position {
	const r = Math.min(FARTHEST, 90 - pole * lat) / (2 * CAP_REACH);
	const turn = lon * RADIANS;
	return [0.5 + r * Math.cos(turn), 0.5 + r * Math.sin(turn)];
}

/** The place under a point of the plane. */
export function fromCapPlane(pole: Pole, u: number, v: number): Position {
	const x = u - 0.5;
	const y = v - 0.5;
	return [Math.atan2(y, x) / RADIANS, pole * (90 - Math.hypot(x, y) * 2 * CAP_REACH)];
}

/**
 * A slope on the plane, rising so much along it and down it, as rising so
 * much east and north at the point it is at.
 */
export function capSlope(
	pole: Pole,
	u: number,
	v: number,
	along: number,
	down: number
): [east: number, north: number] {
	const x = u - 0.5;
	const y = v - 0.5;
	const r = Math.hypot(x, y) || 1;
	return [(-y * along + x * down) / r, (-pole * (x * along + y * down)) / r];
}

/** Longitudes and latitudes that hold the whole square. */
export function capBounds(pole: Pole): { minX: number; maxX: number; minY: number; maxY: number } {
	const edge = 90 - CAP_REACH * Math.SQRT2;
	return pole > 0
		? { minX: -180, maxX: 180, minY: edge, maxY: 90 }
		: { minX: -180, maxX: 180, minY: -90, maxY: -edge };
}
