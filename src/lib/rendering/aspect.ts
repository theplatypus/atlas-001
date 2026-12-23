import type { Position } from '$world/geometry/geometry.js';

/** Degrees an aspect is rounded to: sixteen classes round the compass. */
const ASPECT_STEP = 22.5;

/** A stretch of a contour line whose slope looks the same way all along. */
export interface AspectRun {
	/**
	 * The way the slope the line runs along falls, in degrees clockwise from
	 * north, rounded to sixteenths of the compass; none on flat ground.
	 */
	aspect?: number;
	points: Position[];
}

/**
 * A contour line cut into runs by which way its slope falls, for illuminated
 * (Tanaka) contours: light where the ground falls towards the light, dark
 * where it falls away from it. Where the light stands is left to the paint
 * (see `contourPaint`), so turning the map cuts nothing again.
 *
 * `gradient` gives the rise of the ground east and north at a point of the
 * line, in any one unit both ways. Each segment is judged at its middle;
 * consecutive segments of the same class make one run, and neighbouring runs
 * share their end point, so the line is drawn unbroken.
 */
export function splitByAspect(
	line: Position[],
	gradient: (x: number, y: number) => [east: number, north: number]
): AspectRun[] {
	const runs: AspectRun[] = [];
	let current: AspectRun | undefined;
	for (let i = 1; i < line.length; i++) {
		const a = line[i - 1]!;
		const b = line[i]!;
		const aspect = aspectOf(gradient((a[0] + b[0]) / 2, (a[1] + b[1]) / 2));
		if (current && current.aspect === aspect) {
			current.points.push(b);
		} else {
			current = { ...(aspect === undefined ? {} : { aspect }), points: [a, b] };
			runs.push(current);
		}
	}
	return runs;
}

/** The aspect class of a slope from its rise east and north; none where it is flat. */
export function aspectOf([east, north]: [number, number]): number | undefined {
	if (!(Math.hypot(east, north) > 0)) return undefined;
	const downhill = (Math.atan2(-east, -north) * 180) / Math.PI;
	return (Math.round(downhill / ASPECT_STEP) * ASPECT_STEP + 360) % 360 || 0;
}
