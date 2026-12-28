import type { Position } from '../../geometry/geometry.js';
import { hypot } from '../../geometry/hypot.js';
import { quantize } from '../../geometry/simplify.js';
import { smoothstep } from '../noise.js';
import { rngFromString } from '../rng.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import type { Ground } from './ground.js';
import { along, gap } from './lines.js';
import type { Point, Vector } from './lines.js';
import { RADIUS, vectorsOf, withVectors } from './onSphere.js';
import { nearestOn, SphereSegments } from './segmentGrid.js';

/** Metres in a degree of arc, to turn a fall over a length into a gradient. */
const METRES_PER_DEGREE = 111_320;
/**
 * The gradient at which a river wanders three quarters as much as on flat
 * ground: a fall of about two metres per kilometre, the edge of lowland.
 */
const GENTLE_GRADIENT = 0.002;
/** Wavelength of a meander, in grid cells. */
const MEANDER_WAVELENGTH = 3.5;
/** How much of the way to the nearest other river a meander may swing: two that keep to it never meet. */
const MEANDER_ROOM = 0.4;
/** A reach's line from smooth to stored, with its gradient and size for the meanders. */
export interface Draft {
	key: string;
	smooth: Position[];
	drop: number;
	length: number;
	discharge: number;
	/** For a reach drawn along a valley's channel: simplified this finely, not meandered. */
	channelTolerance?: number;
	/** No segment longer than a cell: where a river meets a valley's. */
	fine: boolean;
}

export interface Drawing {
	/** The size of a grid cell, and the least width of one. */
	cellSize: number;
	finestCell: number;
	/** Water a cell needs to be a river. */
	threshold: number;
	/** How far a river wanders, and may stray to drop a vertex, in grid cells. */
	meander: number;
	simplify: number;
	noise: SurfaceNoise;
	/** How wide a degree of longitude counts on a map, against one of latitude. */
	widthAt: (latitude: number) => number;
}

/** How a line's points are measured, moved and given noise while it is bent. */
interface Way<P extends Point> {
	length(a: P, b: P): number;
	/** Reads slow noise at points of a line that starts at `start`, moved by some offset. */
	noiseFrom(start: P): (p: P, dx: number, dy: number, frequency: number) => number;
	/** How far a point may swing, up to `most`: a share of the way to the nearest other river. */
	room(p: P, most: number): number;
	/** A point moved to the left of the way from `before` to `after`. */
	aside(before: P, p: P, after: P, by: number): P;
}

/**
 * Lines from smooth to stored: meandered, simplified and rounded.
 * All at once, as each meander is held back by the rivers beside it.
 */
export function drawLines(drafts: Draft[], ground: Ground, drawing: Drawing): Position[][] {
	const { cellSize, finestCell, noise } = drawing;
	const beside = ground.segments(
		cellSize,
		drafts.map((draft) => draft.smooth)
	);
	drafts.forEach((draft, k) => beside.add(k, draft.smooth));
	return drafts.map((draft, k) => {
		// Flow routing moves water one cell at a time in eight directions,
		// so the path it finds runs dead straight wherever the ground does
		// not turn it - which, for the smallest streams, is most of the way.
		// Real channels wander. Gentle ground lets them wander most: the
		// gradient here is metres of fall per metre of run.
		const gradient = draft.length > 0 ? draft.drop / (draft.length * METRES_PER_DEGREE) : 0;
		// Meanders scale with the channel: a big lowland river swings in wide
		// loops, a brook barely bends. Sizing every stream alike drew each
		// tiny one on a plain as the same bold zigzag.
		const size = Math.min(
			1,
			Math.max(0.25, 0.25 + 0.25 * Math.log2(Math.max(1, draft.discharge / drawing.threshold)))
		);
		const wander =
			size *
			Math.max(0, drawing.meander) *
			cellSize *
			(0.5 + 0.5 / (1 + gradient / GENTLE_GRADIENT));
		const bends = cellSize * (0.6 + 0.4 * size);
		// Smoothed, then simplified: Chaikin on a path that runs
		// straight through most cells leaves long runs of collinear
		// points, which were 86% of the vertices and nearly all of
		// the 24 MB a planet's rivers used to take.
		const tolerance = draft.channelTolerance ?? Math.max(0, drawing.simplify) * cellSize;
		// Meandered after smoothing, not before: smoothing a wiggle a few
		// cells long flattens it to a fraction of its size, and that is
		// exactly the wiggle a small stream needs.
		const still = draft.channelTolerance !== undefined;

		if (beside instanceof SphereSegments) {
			const at = vectorsOf(draft.smooth);
			let places = draft.smooth.map((_p, i): Vector => [
				at[3 * i]!,
				at[3 * i + 1]!,
				at[3 * i + 2]!
			]);
			if (!still) places = meander(places, wander, bends, draft.key, overGround(beside, k, noise));
			const line = ground.simplify(withVectors(places, draft.smooth[0]!), tolerance);
			return quantize(draft.fine ? ground.subdivide(line, finestCell) : line);
		}

		const { widthAt } = drawing;
		const onMap: Way<Position> = {
			length: ([ax, ay], [bx, by]) => hypot((bx - ax) * widthAt((ay + by) / 2), by - ay),
			noiseFrom: ([startX]) => {
				return ([x, y], dx, dy, frequency) => {
					const scale = widthAt(y);
					// Its place for the noise, as far from the start as on the ground.
					return noise.raw(
						(scale === 1 ? x : startX + (x - startX) * scale) + dx,
						y + dy,
						frequency
					);
				};
			},
			// Both distances as `widthAt` measures them.
			room: ([x, y], most) => {
				let nearest = most / MEANDER_ROOM;
				const scale = widthAt(y);
				// As far to either side, in longitude, as up and down.
				const aside = nearest / scale - nearest;
				beside.near([x - aside, y], [x + aside, y], nearest, (s) => {
					if (s.owner === k) return;
					const t = nearestOn(x * scale, y, s.ax * scale, s.ay, s.bx * scale, s.by);
					const away = hypot((s.ax + (s.bx - s.ax) * t - x) * scale, s.ay + (s.by - s.ay) * t - y);
					if (away < nearest) nearest = away;
				});
				return nearest * MEANDER_ROOM;
			},
			aside: (before, p, after, by) => {
				const scale = widthAt(p[1]);
				const tx = (after[0] - before[0]) * scale;
				const ty = after[1] - before[1];
				const length = hypot(tx, ty) || 1;
				return [p[0] - ((ty / length) * by) / scale, p[1] + (tx / length) * by];
			}
		};
		const course = still ? draft.smooth : meander(draft.smooth, wander, bends, draft.key, onMap);
		const line = ground.simplify(course, tolerance);
		return quantize(draft.fine ? ground.subdivide(line, finestCell) : line);
	});
}

/** The way a line of owner `own` is bent over the ground of a planet. */
function overGround(beside: SphereSegments, own: number, noise: SurfaceNoise): Way<Vector> {
	return {
		length: gap,
		noiseFrom: () => (p, dx, dy, frequency) =>
			noise.rawAt((p[0] + dx) / RADIUS, (p[1] + dy) / RADIUS, p[2] / RADIUS, frequency),
		room: (p, most) => {
			let nearest = most / MEANDER_ROOM;
			beside.nearPlaces(p, p, nearest, (s) => {
				if (s.owner === own) return;
				const t = nearestOn(0, 0, s.ax, s.ay, s.bx, s.by);
				const away = hypot(s.ax + (s.bx - s.ax) * t, s.ay + (s.by - s.ay) * t);
				if (away < nearest) nearest = away;
			});
			return nearest * MEANDER_ROOM;
		},
		aside: (before, [x, y, z], after, by) => {
			const tx = after[0] - before[0];
			const ty = after[1] - before[1];
			const tz = after[2] - before[2];
			// Up, turned onto the way it runs: level, to its left.
			const lx = y * tz - z * ty;
			const ly = z * tx - x * tz;
			const lz = x * ty - y * tx;
			const share = by / (Math.sqrt(lx * lx + ly * ly + lz * lz) || 1);
			return [x + lx * share, y + ly * share, z + lz * share];
		}
	};
}

/**
 * A river bent into meanders.
 *
 * The swing is a wave along the river's length rather than raw noise: noise
 * spends most of its time near zero, so a channel pushed by it barely moves,
 * where a wave swings fully every half wavelength. Noise instead varies the
 * wave - its height, its phase and, along the reach, how fast it advances -
 * so no two bends are alike and no stretch is a regular zigzag.
 *
 * Lengths are measured along the ground, as `way` does: in plain degrees,
 * bends of a river running east near a pole would be squeezed along it into
 * spikes, and those of one running north flattened.
 *
 * The line is first resampled every quarter of a cell, so each bend has the
 * points to be a curve. The swing fades to nothing within three quarters of a
 * cell of either end, so every reach still starts and ends exactly on its
 * node and joins its neighbours where it did. Each reach draws its own offsets,
 * so two streams running side by side do not swing in step, and `room` holds
 * each swing back where another river runs close by.
 */
function meander<P extends Point>(
	points: P[],
	amplitude: number,
	cellSize: number,
	key: string,
	way: Way<P>
): P[] {
	if (amplitude <= 0 || points.length < 2) return points;
	const reached = [0];
	for (let i = 1; i < points.length; i++) {
		reached.push(reached[i - 1]! + way.length(points[i - 1]!, points[i]!));
	}
	const total = reached[reached.length - 1]!;
	const spacing = cellSize / 4;
	if (total < spacing * 3) return points;

	// Evenly spaced points along the smoothed line.
	const samples: P[] = [];
	for (let k = 0, segment = 1; k * spacing <= total; k++) {
		const s = k * spacing;
		while (segment < points.length - 1 && reached[segment]! < s) segment += 1;
		const t = (s - reached[segment - 1]!) / (reached[segment]! - reached[segment - 1]! || 1);
		samples.push(along(points[segment - 1]!, points[segment]!, t));
	}
	samples.push(points[points.length - 1]!);

	const random = rngFromString(`meander::${key}`);
	const wavelength = MEANDER_WAVELENGTH * cellSize * random.range(0.8, 1.25);
	const phase = random.range(0, Math.PI * 2);
	const ox = random.range(-1000, 1000) * cellSize;
	const oy = random.range(-1000, 1000) * cellSize;
	// Slow noise: it changes over several bends, not within one.
	const slow = 1 / (wavelength * 3);
	const taper = 0.75 * cellSize;
	const last = samples.length - 1;
	const noiseAt = way.noiseFrom(samples[0]!);
	// The phase advances at a rate the slow noise speeds up and slows down,
	// so bends come at uneven intervals instead of one regular wave.
	let angle = phase;
	return samples.map((p, i) => {
		if (i > 0) {
			angle += (2 * Math.PI * spacing) / (wavelength * (1 + 0.45 * noiseAt(p, -ox, -oy, slow)));
		}
		if (i === 0 || i === last) return p;
		const s = Math.min(i * spacing, total);
		const fade = smoothstep(0, taper, Math.min(s, total - s));
		const height = amplitude * (0.55 + 0.45 * noiseAt(p, ox, oy, slow));
		const swing = height * fade * Math.sin(angle + 0.9 * noiseAt(p, oy, ox, slow));
		const push = Math.sign(swing) * way.room(p, Math.abs(swing));
		return way.aside(samples[i - 1]!, p, samples[i + 1]!, push);
	});
}
