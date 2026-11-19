import type { WorldExtent } from '../model/types.js';
import { spansGlobe } from '../model/types.js';
import type { Position } from '../geometry/geometry.js';
import { pointInRing } from '../geometry/geometry.js';
import { sharedRuns } from '../geometry/sharedRuns.js';
import { createSurfaceNoise } from '../generation/surfaceNoise.js';
import { createNoise2D } from '../generation/noise.js';
import { hashString, rngFromString } from '../generation/rng.js';
import { sampleBicubic, sampleBSpline } from './bicubic.js';
import { createValleys } from './valleys.js';
import type { Valleys, ValleySample } from './valleys.js';
import type { DetailField, DetailSnapshot } from './snapshot.js';

/** A stored cell is drawn as is until it spans this many screen pixels. */
export const DETAIL_THRESHOLD_PX = 8;
/** No detail is added past this zoom: the map only magnifies. */
export const MAX_DETAIL_ZOOM = 18;
/** Width of the whole world in pixels at zoom 0, as MapLibre draws it. */
const WORLD_PX = 512;

/**
 * The land mask's coast detail, which detail continues: three octaves at a
 * base wavelength of five mask cells, `coastRoughness * 0.3` in all,
 * normalised by the sum of their amplitudes (see `landMask.ts`).
 */
const COAST_WAVELENGTH_CELLS = 5;
const COAST_AMPLITUDE = 0.3;
const COAST_OCTAVES = 3;
const COAST_NORM = 1 + 0.5 + 0.25;

/**
 * Fine relief: each octave weighs this much of the one before. Under a half,
 * so each adds less slope than the last (0.42 x 2 = 0.84) and the shading
 * converges as levels are added instead of being ruled by the finest octave.
 */
const RELIEF_PERSISTENCE = 0.42;
/** Relief amplitude from which ground counts as mountainous, and over how much it becomes fully so. */
const MOUNTAIN_FROM = 120;
const MOUNTAIN_OVER = 400;
/** How far the broadest octave leans towards ridges in mountains, and how fast finer ones lean less. */
const RIDGE_SHARE = 0.6;
const RIDGE_DECAY = 0.55;
/** How round ridge crests are: larger is rounder. */
const RIDGE_SOFTNESS = 0.1;
const RIDGE_ROOT = Math.sqrt(RIDGE_SOFTNESS);
const RIDGE_SPAN = Math.sqrt(1 + RIDGE_SOFTNESS) - RIDGE_ROOT;
/** Levels over which valleys deepen to their full depth. */
const VALLEY_FADE_LEVELS = 3;
/** Share of the ground's height a valley may cut away. */
const VALLEY_MAX_CUT = 0.7;
/** Share of the fine relief left on a valley floor. */
const VALLEY_FLOOR_RELIEF = 0.3;

/** How tall a border wiggle is against its wavelength. */
const BORDER_STEEPNESS = 0.06;
/** Share of a border's room - its distance to the rest of both outlines - a wiggle may use. */
const WIGGLE_ROOM = 0.3;
/** Samples per wavelength along a detailed border. */
const BORDER_SAMPLES_PER_WAVE = 6;

export interface Bounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export interface WorldDetail {
	/** The level of detail at an integer map zoom (MapLibre's 512-pixel tiles). */
	levelForZoom(zoom: number): number;
	/** Zoom from which the level of detail is above 0: where close-zoom drawing starts. */
	readonly thresholdZoom: number;
	/** Land potential: positive on land, negative at sea. */
	potential(x: number, y: number, level: number): number;
	isLand(x: number, y: number, level: number): boolean;
	/**
	 * Elevation in metres, at least 1 m on land and below 0 at sea at the same
	 * level. The relief - fine octaves and river valleys - may be taken at a
	 * coarser `reliefLevel`, for generalised contours, while the coast stays at
	 * `level`.
	 */
	elevation(x: number, y: number, level: number, reliefLevel?: number): number;
	/**
	 * A region's outline at a level, its shared borders detailed. Only the
	 * stretches near `near` are detailed when it is given; the rest keep their
	 * stored points, which is all that matters to anything clipped to it.
	 */
	regionRing(regionId: string, level: number, near?: Bounds): Position[] | undefined;
	/** The region containing a point at a level, judged by detailed outlines. */
	regionAt(x: number, y: number, level: number): string | undefined;
	/** Ids of regions whose stored outline reaches into `bounds`. */
	regionsIn(bounds: Bounds): string[];
	/**
	 * The same detail, faster for many points inside `bounds` - what a map
	 * tile samples: the rivers that can reach them are gathered once. Answers
	 * are identical everywhere.
	 */
	within(bounds: Bounds): WorldDetail;
	readonly extent: WorldExtent;
}

const cellOf = (field: DetailField) =>
	Math.max(
		(field.extent.maxX - field.extent.minX) / field.width,
		(field.extent.maxY - field.extent.minY) / field.height
	);

/**
 * Detail for a world: pure functions of its stored data, a position and a
 * level of detail, computed whenever asked and never stored.
 *
 * Each continues what generation began but the stored grid could not hold:
 * the coast's own detail noise past its three stored octaves, the terrain's
 * relief past the grid's resolution, borders' wiggles at ever smaller scales.
 * Everything rebuilds from the seed, so the same world gives the same answer
 * on any thread and in any tile.
 */
export function createWorldDetail(snapshot: DetailSnapshot): WorldDetail {
	const { extent, seed } = snapshot;
	const planet = spansGlobe(extent);
	const turn = planet ? extent.maxX - extent.minX : 0;
	const potentialField = snapshot.potential;
	const heightField = snapshot.height;
	const maskCell = potentialField ? cellOf(potentialField) : 1;
	const heightCell = heightField ? cellOf(heightField) : 1;
	const storedCell = Math.max(maskCell, heightCell);

	const levelForZoom = (zoom: number): number => {
		const z = Math.min(Math.floor(zoom), MAX_DETAIL_ZOOM);
		const cellPx = (storedCell * WORLD_PX * 2 ** z) / 360;
		if (cellPx <= DETAIL_THRESHOLD_PX) return 0;
		return Math.floor(Math.log2(cellPx / DETAIL_THRESHOLD_PX)) + 1;
	};
	let thresholdZoom = 0;
	while (thresholdZoom < MAX_DETAIL_ZOOM && levelForZoom(thresholdZoom) === 0) thresholdZoom++;

	// --- land and sea ---
	const coastNoise = createSurfaceNoise(rngFromString(`${seed}::landMask::coast`), extent);
	const coastBase = 1 / (COAST_WAVELENGTH_CELLS * maskCell);
	const coastScale = (snapshot.coastRoughness * COAST_AMPLITUDE) / COAST_NORM;
	// The coast octaves each level adds, as frequencies and weights.
	const coastOctaves = octavesByLevel((k) => {
		const octave = COAST_OCTAVES + k;
		return [coastBase * 2 ** octave, coastScale * 0.5 ** octave];
	});
	const potential = (x: number, y: number, level: number): number => {
		if (!potentialField) return -1;
		const value = sampleBicubic(potentialField, x, y);
		if (level <= 0) return value;
		const [frequencies, weights] = coastOctaves(level);
		return value + coastNoise.rawSum(x, y, frequencies, weights);
	};
	// Whether a place is land, as `potential` says, without the coast octaves
	// where they cannot change the answer: no single octave of the noise
	// exceeds 4 in size (each kernel corner adds under 1), so a place further
	// from the coast than 4 times their weights is decided by the stored field.
	const coastReach = (level: number) => 4 * coastOctaves(level)[1].reduce((a, w) => a + w, 0);
	const reachByLevel: number[] = [];
	const landAt = (x: number, y: number, level: number): boolean => {
		if (!potentialField) return false;
		const base = sampleBicubic(potentialField, x, y);
		if (level <= 0) return base > 0;
		const reach = (reachByLevel[level] ??= coastReach(level));
		if (base > reach) return true;
		if (base < -reach) return false;
		const [frequencies, weights] = coastOctaves(level);
		return base + coastNoise.rawSum(x, y, frequencies, weights) > 0;
	};

	// --- elevation ---
	// How much fine relief a place can take: a quarter of the elevation range
	// around each stored cell, plus a little, sampled as a smooth spline so no
	// crease along the stored cells shows in the shading.
	const reliefScale = heightField ? amplitudeField(heightField) : undefined;
	const reliefNoise = createSurfaceNoise(rngFromString(`${seed}::height::relief`), extent);
	const reliefOctaves = octavesByLevel((k) => [2 ** k / heightCell, 0.5 * RELIEF_PERSISTENCE ** k]);
	const octaveValues = new Float64Array(64);
	/** The fine relief's noise, -1 to 1 in all, leaning towards round ridges in mountains. */
	const fineNoise = (x: number, y: number, level: number, amplitude: number): number => {
		const [frequencies, weights] = reliefOctaves(level);
		const mountain = Math.min(1, Math.max(0, (amplitude - MOUNTAIN_FROM) / MOUNTAIN_OVER));
		if (mountain === 0) return reliefNoise.rawSum(x, y, frequencies, weights);
		reliefNoise.rawEach(x, y, frequencies, octaveValues);
		let sum = 0;
		let lean = RIDGE_SHARE * mountain;
		for (let k = 0; k < level; k++) {
			const n = octaveValues[k]!;
			// A ridge with a rounded crest where the noise crosses zero, 1 on the
			// crest to -1 where the noise peaks: blended, the octave stays within -1 to 1.
			const ridge = 1 - (2 * (Math.sqrt(n * n + RIDGE_SOFTNESS) - RIDGE_ROOT)) / RIDGE_SPAN;
			sum += weights[k]! * (n + (ridge - n) * lean);
			lean *= RIDGE_DECAY;
		}
		return sum;
	};
	const valleys = createValleys(snapshot.rivers ?? [], extent, heightCell);
	const valley: ValleySample = { carve: 0, near: 1 };
	const elevationWith =
		(valleys: Valleys) =>
		(x: number, y: number, level: number, reliefLevel = level): number => {
			if (!heightField) return 0;
			let value = sampleBicubic(heightField, x, y);
			if (reliefLevel > 0 && reliefScale) {
				const amplitude = sampleBSpline(reliefScale, x, y);
				const fine = amplitude * fineNoise(x, y, reliefLevel, amplitude);
				valleys.at(x, y, amplitude, valley);
				if (valley.near < 1) {
					// Valley floors are calm, and the valley cuts but never drowns the ground.
					value += fine * (VALLEY_FLOOR_RELIEF + (1 - VALLEY_FLOOR_RELIEF) * ease(valley.near));
					const carve = valley.carve * Math.min(1, reliefLevel / VALLEY_FADE_LEVELS);
					value -= Math.min(carve, VALLEY_MAX_CUT * Math.max(0, value));
				} else {
					value += fine;
				}
			}
			// The coast decides; elevation never contradicts it.
			return landAt(x, y, level) ? Math.max(value, 1) : Math.min(value, -1);
		};
	const elevation = elevationWith(valleys);

	// --- borders ---
	const rings = new Map(snapshot.regions.map((r) => [r.id, r.ring]));
	const neighboursOf = new Map<string, string[]>();
	for (const [a, b] of snapshot.neighbours) {
		neighboursOf.set(a, [...(neighboursOf.get(a) ?? []), b]);
		neighboursOf.set(b, [...(neighboursOf.get(b) ?? []), a]);
	}
	const bounds = new Map<string, Bounds>();
	for (const [id, ring] of rings) bounds.set(id, boundsOf(ring));
	const borderNoise = createNoise2D(rngFromString(`${seed}::detail::border`));

	/**
	 * A pair's shared runs, in the lower id's ring order and frame, each with
	 * the room at every vertex: its distance to the rest of both regions'
	 * outlines. A wiggle may use only part of it, so two borders forming a
	 * sliver of a region can never wiggle into each other. Measured on both
	 * regions, so both see the same room and the same detailed border.
	 */
	const runCache = new Map<string, { run: Position[]; room: number[] }[]>();
	const runsOf = (a: string, b: string) => {
		const key = `${a}|${b}`;
		let runs = runCache.get(key);
		if (!runs) {
			const ringA = rings.get(a);
			const ringB = rings.get(b);
			runs = [];
			if (ringA && ringB) {
				for (const run of sharedRuns(ringA, ringB, turn)) {
					const shiftB = frameShift(run[0]!, ringB, turn);
					const others = [ringA, shiftTo(ringB, -shiftB)];
					runs.push({ run, room: run.map((v) => roomAround(v, others)) });
				}
			}
			runCache.set(key, runs);
		}
		return runs;
	};

	/**
	 * A shared run, detailed: resampled along its own length on a lattice of
	 * that length - so every tile samples the same points - and pushed along
	 * a smoothly varying normal by waves keyed by the pair, each half the
	 * size of the last, faded to nothing at both ends.
	 */
	const detailRun = (
		run: Position[],
		room: number[],
		pairKey: string,
		level: number,
		near?: Bounds
	): Position[] => {
		if (level <= 0 || run.length < 2) return run;
		const along = [0];
		for (let i = 1; i < run.length; i++) {
			along.push(
				along[i - 1]! + Math.hypot(run[i]![0] - run[i - 1]![0], run[i]![1] - run[i - 1]![1])
			);
		}
		const total = along[along.length - 1]!;
		if (total <= 0) return run;
		const normals = vertexNormals(run);
		const fade = Math.min(total / 2, 2 * maskCell);
		const offset = (hashString(pairKey)[0] % 100_000) * 0.731;
		const finest = maskCell / 2 ** (level - 1);
		const spacing = finest / BORDER_SAMPLES_PER_WAVE;
		const reach = 2 * BORDER_STEEPNESS * maskCell;
		const wanted = (a: Position, b: Position) =>
			!near ||
			(Math.max(a[0], b[0]) >= near.minX - reach &&
				Math.min(a[0], b[0]) <= near.maxX + reach &&
				Math.max(a[1], b[1]) >= near.minY - reach &&
				Math.min(a[1], b[1]) <= near.maxY + reach);
		const at = (segment: number, s: number): Position => {
			const a = run[segment]!;
			const b = run[segment + 1]!;
			const length = along[segment + 1]! - along[segment]! || 1;
			const t = (s - along[segment]!) / length;
			const na = normals[segment]!;
			const nb = normals[segment + 1]!;
			let nx = na[0] + (nb[0] - na[0]) * t;
			let ny = na[1] + (nb[1] - na[1]) * t;
			const n = Math.hypot(nx, ny) || 1;
			nx /= n;
			ny /= n;
			let push = 0;
			for (let k = 1; k <= level; k++) {
				const wavelength = maskCell / 2 ** (k - 1);
				push += BORDER_STEEPNESS * wavelength * borderNoise(s / wavelength, offset + k * 17.3);
			}
			// Faded in over a couple of cells from each end, smoothly: borders can
			// meet at a junction at a sharp angle, and a wiggle growing from the
			// junction as fast as a sine would cross the border beside it.
			push *= ease(s / fade) * ease((total - s) / fade);
			const space = WIGGLE_ROOM * (room[segment]! + (room[segment + 1]! - room[segment]!) * t);
			push = Math.max(-space, Math.min(space, push));
			return [a[0] + (b[0] - a[0]) * t + nx * push, a[1] + (b[1] - a[1]) * t + ny * push];
		};
		const out: Position[] = [run[0]!];
		for (let segment = 0; segment < run.length - 1; segment++) {
			const end = along[segment + 1]!;
			if (wanted(run[segment]!, run[segment + 1]!)) {
				let m = Math.floor(along[segment]! / spacing) + 1;
				for (; m * spacing < end; m++) out.push(at(segment, m * spacing));
			}
			if (segment < run.length - 2) {
				// The stored vertex itself, on the lattice's curve when detailed.
				out.push(wanted(run[segment]!, run[segment + 1]!) ? at(segment, end) : run[segment + 1]!);
			}
		}
		out.push(run[run.length - 1]!);
		return out;
	};

	const regionRing = (regionId: string, level: number, near?: Bounds): Position[] | undefined => {
		const ring = rings.get(regionId);
		if (!ring || level <= 0) return ring;
		// Which neighbour, and which of its runs, owns each segment of this ring.
		const owner = new Map<string, { pair: string; detailed: Position[] }>();
		for (const other of neighboursOf.get(regionId) ?? []) {
			const low = regionId < other ? regionId : other;
			const high = regionId < other ? other : regionId;
			const pair = `${low}|${high}`;
			for (const { run, room } of runsOf(low, high)) {
				// The lower id's run, detailed in its frame, then turned round and
				// moved into this ring's frame when this is the higher id.
				let placed = run;
				let dx = 0;
				if (regionId !== low) {
					placed = [...run].reverse();
					dx = frameShift(placed[0]!, ring, turn);
				}
				const nearHere =
					near && dx !== 0 ? { ...near, minX: near.minX - dx, maxX: near.maxX - dx } : near;
				let detailed = detailRun(run, room, pair, level, nearHere);
				if (regionId !== low) detailed = shiftTo([...detailed].reverse(), dx);
				const key = segmentKey(shiftTo([placed[0]!], dx)[0]!, shiftTo([placed[1]!], dx)[0]!);
				owner.set(key, { pair, detailed });
			}
		}
		const n = ring.length - 1;
		const out: Position[] = [];
		let i = 0;
		// Start where a run starts, so no run is split across the ring's ends.
		let start = 0;
		for (let k = 0; k < n; k++) {
			if (owner.has(segmentKey(ring[k]!, ring[k + 1]!))) {
				start = k;
				break;
			}
		}
		const covered = new Set<number>();
		for (let step = 0; step < n; step++) {
			i = (start + step) % n;
			if (covered.has(i)) continue;
			const hit = owner.get(segmentKey(ring[i]!, ring[(i + 1) % n]!));
			if (hit) {
				// Emit the detailed run except its last point, which the next
				// stretch starts with, and skip the stored vertices it replaces.
				const runLength = countRun(ring, i, hit.detailed, n);
				for (let k = 0; k < hit.detailed.length - 1; k++) out.push(hit.detailed[k]!);
				for (let k = 0; k < runLength; k++) covered.add((i + k) % n);
			} else {
				out.push(ring[i]!);
				covered.add(i);
			}
		}
		out.push(out[0]!);
		return out;
	};

	const regionsIn = (box: Bounds): string[] => {
		const out: string[] = [];
		for (const [id, b] of bounds) {
			for (const dx of planet ? [0, turn, -turn] : [0]) {
				if (
					b.maxX + dx >= box.minX &&
					b.minX + dx <= box.maxX &&
					b.maxY >= box.minY &&
					b.minY <= box.maxY
				) {
					out.push(id);
					break;
				}
			}
		}
		return out;
	};

	const regionAt = (x: number, y: number, level: number): string | undefined => {
		const xs = planet ? [x, x + turn, x - turn] : [x];
		const inRing = (ring: Position[] | undefined) =>
			!!ring && xs.some((px) => pointInRing(ring, px, y));
		let stored: string | undefined;
		for (const [id, ring] of rings) {
			const b = bounds.get(id)!;
			if (!xs.some((px) => px >= b.minX && px <= b.maxX) || y < b.minY || y > b.maxY) continue;
			if (inRing(ring)) {
				stored = id;
				break;
			}
		}
		if (level <= 0) return stored;
		const near: Bounds = {
			minX: x - maskCell,
			maxX: x + maskCell,
			minY: y - maskCell,
			maxY: y + maskCell
		};
		const candidates = stored ? [stored, ...(neighboursOf.get(stored) ?? [])] : regionsIn(near);
		for (const id of candidates) {
			if (inRing(regionRing(id, level, near))) return id;
		}
		return stored;
	};

	const detail: WorldDetail = {
		levelForZoom,
		thresholdZoom,
		potential,
		isLand: landAt,
		elevation,
		regionRing,
		regionAt,
		regionsIn,
		extent,
		within: (bounds) => ({ ...detail, elevation: elevationWith(valleys.within(bounds)) })
	};
	return detail;
}

/**
 * The octaves detail adds at each level - the first `level` of an endless
 * series, each given as its frequency and weight - built once per level.
 */
function octavesByLevel(
	octave: (k: number) => [frequency: number, weight: number]
): (level: number) => [Float64Array, Float64Array] {
	const byLevel: [Float64Array, Float64Array][] = [];
	return (level) => {
		let octaves = byLevel[level];
		if (!octaves) {
			const frequencies = new Float64Array(level);
			const weights = new Float64Array(level);
			for (let k = 0; k < level; k++) [frequencies[k], weights[k]] = octave(k);
			octaves = byLevel[level] = [frequencies, weights];
		}
		return octaves;
	};
}

/** 0 at 0, 1 from 1 on, with zero slope at both ends. */
function ease(t: number): number {
	const c = Math.min(1, Math.max(0, t));
	return c * c * (3 - 2 * c);
}

/** A quarter of the elevation range around each cell, plus 20 m. */
function amplitudeField(field: DetailField): DetailField {
	const { width, height, data } = field;
	const out = new Float32Array(width * height);
	for (let r = 0; r < height; r++) {
		for (let c = 0; c < width; c++) {
			let lo = Infinity;
			let hi = -Infinity;
			for (let dr = -1; dr <= 1; dr++) {
				const rr = Math.min(height - 1, Math.max(0, r + dr));
				for (let dc = -1; dc <= 1; dc++) {
					const cc = Math.min(width - 1, Math.max(0, c + dc));
					const v = data[rr * width + cc]!;
					if (v < lo) lo = v;
					if (v > hi) hi = v;
				}
			}
			out[r * width + c] = 0.25 * (hi - lo) + 20;
		}
	}
	return { ...field, data: out };
}

function boundsOf(ring: Position[]): Bounds {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const [x, y] of ring) {
		if (x < minX) minX = x;
		if (x > maxX) maxX = x;
		if (y < minY) minY = y;
		if (y > maxY) maxY = y;
	}
	return { minX, minY, maxX, maxY };
}

/** Unit normals at each vertex of a line, averaged from the segments meeting there. */
function vertexNormals(line: Position[]): Position[] {
	const segment = (i: number): Position => {
		const dx = line[i + 1]![0] - line[i]![0];
		const dy = line[i + 1]![1] - line[i]![1];
		const n = Math.hypot(dx, dy) || 1;
		return [-dy / n, dx / n];
	};
	return line.map((_p, i) => {
		const before = i > 0 ? segment(i - 1) : undefined;
		const after = i < line.length - 1 ? segment(i) : undefined;
		const nx = (before?.[0] ?? 0) + (after?.[0] ?? 0);
		const ny = (before?.[1] ?? 0) + (after?.[1] ?? 0);
		const n = Math.hypot(nx, ny) || 1;
		return [nx / n, ny / n];
	});
}

/** Points moved by `dx` degrees of longitude: whole turns of the world, on a planet. */
function shiftTo(points: Position[], dx: number): Position[] {
	return dx === 0 ? points : points.map(([x, y]) => [x + dx, y] as Position);
}

/**
 * Distance from a vertex of a run to the nearest segment of the outlines that
 * does not end at it: another border, or the run itself folding back on
 * itself in a hairpin. Zero where another border leaves from the vertex.
 */
function roomAround(vertex: Position, rings: Position[][]): number {
	let best = Infinity;
	for (const ring of rings) {
		for (let i = 0; i < ring.length - 1; i++) {
			const a = ring[i]!;
			const b = ring[i + 1]!;
			const touches =
				(a[0] === vertex[0] && a[1] === vertex[1]) || (b[0] === vertex[0] && b[1] === vertex[1]);
			if (touches) continue;
			best = Math.min(best, distanceToSegment(vertex, a, b));
		}
	}
	return Number.isFinite(best) ? best : 0;
}

function distanceToSegment(p: Position, a: Position, b: Position): number {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const length = dx * dx + dy * dy;
	const t =
		length > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
	return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

const segmentKey = (a: Position, b: Position) => `${a[0]},${a[1]}|${b[0]},${b[1]}`;

/** How many ring segments, from `start`, a run spans: until the ring reaches the run's last point. */
function countRun(ring: Position[], start: number, detailed: Position[], n: number): number {
	const last = detailed[detailed.length - 1]!;
	for (let k = 1; k <= n; k++) {
		const p = ring[(start + k) % n]!;
		if (p[0] === last[0] && p[1] === last[1]) return k;
	}
	return 1;
}

/** The whole turns of the world that bring `point` onto a vertex of `ring`. */
function frameShift(point: Position, ring: Position[], turn: number): number {
	if (turn <= 0) return 0;
	for (const dx of [0, turn, -turn]) {
		if (ring.some(([x, y]) => x === point[0] + dx && y === point[1])) return dx;
	}
	return 0;
}
