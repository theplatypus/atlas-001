import type { Position } from '$world/geometry/geometry.js';

/** Steps facing is rounded to: nine classes from -1 to 1. */
const FACING_STEP = 0.25;

/** A stretch of a contour line whose slope faces the light alike all along. */
export interface FacingRun {
	/**
	 * How squarely the slope the line runs along faces the light from the
	 * north-west: 1 facing it, -1 turned away, 0 side-on; rounded to quarters.
	 */
	facing: number;
	points: Position[];
}

/**
 * A contour line cut into runs by which way its slope faces the light, for
 * illuminated (Tanaka) contours: light where the ground falls towards the
 * north-west, dark where it falls away from it.
 *
 * `gradient` gives the rise of the ground east and north at a point of the
 * line, in any one unit both ways. Each segment is judged at its middle;
 * consecutive segments of the same class make one run, and neighbouring runs
 * share their end point, so the line is drawn unbroken.
 */
export function splitByFacing(
	line: Position[],
	gradient: (x: number, y: number) => [east: number, north: number]
): FacingRun[] {
	const runs: FacingRun[] = [];
	let current: FacingRun | undefined;
	for (let i = 1; i < line.length; i++) {
		const a = line[i - 1]!;
		const b = line[i]!;
		const facing = facingOf(gradient((a[0] + b[0]) / 2, (a[1] + b[1]) / 2));
		if (current && current.facing === facing) {
			current.points.push(b);
		} else {
			current = { facing, points: [a, b] };
			runs.push(current);
		}
	}
	return runs;
}

/** The facing class of a slope from its rise east and north. */
export function facingOf([east, north]: [number, number]): number {
	const length = Math.hypot(east, north);
	if (!(length > 0)) return 0;
	// Downhill, dotted with the direction of the light (north-west).
	const dot = (-east * -Math.SQRT1_2 + -north * Math.SQRT1_2) / length;
	return Math.round(dot / FACING_STEP) * FACING_STEP || 0;
}
