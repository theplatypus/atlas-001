import type { Position } from '../../geometry/geometry.js';
import type { Vector } from './lines.js';

/**
 * Lines on a planet as places in space, in degrees of arc from its middle: a
 * degree is as long there as on the ground, whichever way it runs.
 */

const RADIANS = Math.PI / 180;
/** The planet's radius, in degrees of arc. */
export const RADIUS = 180 / Math.PI;

const place = (p: Position): Vector => {
	const lambda = p[0] * RADIANS;
	const phi = p[1] * RADIANS;
	const across = RADIUS * Math.cos(phi);
	return [across * Math.cos(lambda), across * Math.sin(lambda), RADIUS * Math.sin(phi)];
};

// The last two positions asked for: a walk along a line asks for each twice.
let lastPosition: Position | undefined;
let lastVector: Vector = [0, 0, 0];
let formerPosition: Position | undefined;
let formerVector: Vector = [0, 0, 0];

/** The place of a position. */
export function vectorOf(p: Position): Vector {
	if (p === lastPosition) return lastVector;
	if (p === formerPosition) return formerVector;
	formerPosition = lastPosition;
	formerVector = lastVector;
	lastPosition = p;
	lastVector = place(p);
	return lastVector;
}

/** The position of a place, or of any on the line up through it, its longitude nearest `near`. */
export function mapOf([x, y, z]: Vector, near: number): Position {
	const longitude = Math.atan2(y, x) / RADIANS;
	return [
		longitude + 360 * Math.round((near - longitude) / 360),
		Math.atan2(z, Math.sqrt(x * x + y * y)) / RADIANS
	];
}

const known = new WeakMap<Position[], Float64Array>();

/** The places of a line's points, three numbers each. The line must not change after. */
export function vectorsOf(line: Position[]): Float64Array {
	let at = known.get(line);
	if (at) return at;
	at = new Float64Array(3 * line.length);
	for (let i = 0; i < line.length; i++) {
		const [x, y, z] = vectorOf(line[i]!);
		at[3 * i] = x;
		at[3 * i + 1] = y;
		at[3 * i + 2] = z;
	}
	known.set(line, at);
	return at;
}

/** The line through places in space, its longitudes running on from `start`'s. */
export function withVectors(places: Vector[], start: Position): Position[] {
	const line: Position[] = [];
	const at = new Float64Array(3 * places.length);
	let near = start[0];
	for (let i = 0; i < places.length; i++) {
		const [x, y, z] = places[i]!;
		const p = mapOf(places[i]!, near);
		line.push(p);
		near = p[0];
		// Up to the ground: what is worked out between two places lies under it.
		const share = RADIUS / Math.sqrt(x * x + y * y + z * z);
		at[3 * i] = x * share;
		at[3 * i + 1] = y * share;
		at[3 * i + 2] = z * share;
	}
	known.set(line, at);
	return line;
}

/**
 * The map of the ground seen from the planet's middle on a plane touching it
 * at a place. The shortest way between any two places is a straight line on
 * it, so whether two lines cross does not depend on the place; and near it,
 * within some tens of cells, lengths are true.
 */
export function gnomonicAt(
	x: number,
	y: number,
	z: number
): { to(px: number, py: number, pz: number): Position; from(east: number, north: number): Vector } {
	const ux = x / RADIUS;
	const uy = y / RADIUS;
	const uz = z / RADIUS;
	const across = Math.sqrt(ux * ux + uy * uy);
	// Over a pole every way is level: any will do for east.
	const ex = across > 1e-9 ? -uy / across : 0;
	const ey = across > 1e-9 ? ux / across : 1;
	const nx = -uz * ey;
	const ny = uz * ex;
	const nz = ux * ey - uy * ex;
	return {
		to: (px, py, pz) => {
			const scale = RADIUS / (px * ux + py * uy + pz * uz);
			return [(px * ex + py * ey) * scale, (px * nx + py * ny + pz * nz) * scale];
		},
		from: (east, north) => {
			const px = x + east * ex + north * nx;
			const py = y + east * ey + north * ny;
			const pz = z + north * nz;
			const share = RADIUS / Math.sqrt(px * px + py * py + pz * pz);
			return [px * share, py * share, pz * share];
		}
	};
}
