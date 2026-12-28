import { runInline } from '../parallel/rows.js';
import type { RowKernel, RowOutput, RowSteps } from '../parallel/rows.js';
import { hashString } from '../generation/rng.js';
import { spansGlobe } from '../model/types.js';
import type { WorldExtent } from '../model/types.js';
import { KM_PER_DEGREE as KM_PER_DEGREE_SHARED } from '../fields/lonLatGrid.js';
import { MIN_SPACING_KM } from './points.js';
import { smoothstep as sharedSmoothstep } from '../generation/noise.js';
import type { CurveSet, SkeletonCurves } from './curves.js';
import { valueNoise2 as sharedNoise2, valueNoise3 as sharedNoise3 } from './valueNoise.js';
import { hashInts } from './hash.js';
import { groundKm } from './graph.js';
import { hypot as sharedHypot } from '../geometry/hypot.js';
import { onCubeSphere } from '../model/planetGrid.js';
import {
	anyInBounds,
	buildFaceIndex,
	chordKm,
	eastOn,
	faceBucket,
	northOn,
	onMap,
	placeOf,
	planeAt,
	RADIUS_KM as RADIUS_KM_SHARED,
	setOnGround,
	underPlane
} from './space.js';
import type { FaceIndex, Place, Places, Plane } from './space.js';

/**
 * Elevation from the skeleton: the mountain-lab model in world units.
 *
 * Each curve is a Catmull–Rom spline through its anchors, bent between them
 * by seeded noise. The high ground rises to the ridges; every valley carves
 * it down to its bed with the lab's cross-section, and the lowest result
 * wins. All lengths are in km. The lab's square is about 47 km across: its
 * trunk, a 0.022-wide floor and 0.19-wide walls, is a valley draining about
 * 2,000 km² with a 1 km floor half-width and 9 km walls.
 *
 * On a map, distances are taken in the plane, a degree of longitude as long
 * as it is at the query. On a planet's cube-sphere they are taken in space
 * instead (`space.ts`), and every span's finer tributaries grow on a plane
 * of their own that touches the ground there.
 */

// Imports read once into module constants: hot loops then do not go through
// the live bindings a module loader may implement as property reads.
const KM_PER_DEGREE = KM_PER_DEGREE_SHARED;
const valueNoise2 = sharedNoise2;
const valueNoise3 = sharedNoise3;
const smoothstep = sharedSmoothstep;
const hypot = sharedHypot;
const RADIUS_KM = RADIUS_KM_SHARED;

/** The lab's unit square, in km. */
export const LAB_KM = 47;
const EARTH_RADIUS_KM = 6371;
/** From where noise is read to where distances are taken. */
const POINT_TO_PLACE = RADIUS_KM / EARTH_RADIUS_KM;

/**
 * Hydraulic geometry: floor half-width and wall width of a valley draining
 * `TRUNK_AREA`, km. Floors any wider leave too much ground flatter than 5°
 * (it was 1 km). Walls stay wide enough to meet at the crests, which keeps
 * the crests sharp. See docs/relief-skeleton/calibration.md.
 */
const TRUNK_AREA = 2000;
const FLOOR_HALF_WIDTH = 0.45;
const WALL_WIDTH = 9;
const MAX_FLOOR_HALF_WIDTH = 6;
const MAX_WALL_WIDTH = 30;
/**
 * How floors and walls narrow up the tree, as powers of the area drained. The
 * lab's side valleys keep 0.26–0.8 of its trunk's floor and 0.4–0.8 of its
 * walls while draining a tenth or less of its area: they narrow more slowly
 * than a river's channel would. The floors' exponent is set lower than the
 * lab's 0.35 so the floors measured across the valleys, which the fuller
 * flanks widen at the foot, widen as real floors do: as the area to about
 * 0.4. See docs/relief-skeleton/calibration.md.
 */
const FLOOR_EXPONENT = 0.22;
const WALL_EXPONENT = 0.2;
/**
 * Valleys are sampled at an eighth of the floor's half-width, or this,
 * whichever is larger; on a coarser skeleton, this times as much coarser.
 */
const MIN_STEP_KM = 0.5;
/** Ridges only shape the broad high ground round them: they are sampled more coarsely. */
const RIDGE_STEP_KM = 2;

/** The share of a crest's relief the ground keeps far from any ridge (the lab's was 0.4). */
export const HIGH_SHARE = 0.65;
/** From this share of a crest's relief, the high ground eases towards the crest. */
const CREST_KNEE = 0.8;
/** The spread of the high ground round a ridge and the farthest a ridge is looked for, in lab units. */
const RIDGE_SPREAD = 0.012;
const RIDGE_REACH = 0.27;
/** A valley's floor rises this much (m) to its edges, and its inner channel is this deep. */
const FLOOR_RISE = 20;
const FLOOR_NOISE = 22;
export const CHANNEL_DEPTH = 22;
/**
 * Glaciers widen the floor and the walls by up to these shares, and raise
 * the flank exponent by up to this: a trough half as wide again as the
 * river's valley, its ground a third of the way out barely risen.
 */
const GLACIAL_WIDENING = 0.8;
const GLACIAL_WALL_WIDENING = 0.5;
const GLACIAL_EXPONENT = 3;
/**
 * The flank rises as 1 - (1 - a)^FLANK_POWER, to the power of its exponent,
 * a share a of the way up the wall. The lab's square (2) left a trunk
 * valley's surroundings low: a hypsometry of 0.32 against real ranges'
 * 0.35–0.6, and a fifth of the ground flatter than 5°. A higher power fills
 * the middle of the wall, rising sooner and easing towards the crest, and
 * keeps the lab's exponents at the foot. Glaciers take it back to the
 * square, for troughs whose ground a third of the way out has barely risen.
 * See docs/relief-skeleton/calibration.md.
 */
const FLANK_POWER = 6;

/**
 * A query's place along a valley is the mean of its places on the segments
 * near it, weighted by (1 - u)³, where u is how much farther than the
 * nearest they are, over this share of that distance plus this many km:
 * segments farther still count for nothing.
 */
const PLACE_EASE = 0.15;
const PLACE_EASE_MIN_KM = 0.08;

/** The weight of a stretch `dj` km from the query, the nearest being `d` km away, over `span` km. */
function easeWeight(dj: number, d: number, span: number): number {
	const u = 1 - (dj - d) / span;
	return u <= 0 ? 0 : u * u * u;
}

/** Index buckets this wide, times as much as the skeleton is coarser. */
const BUCKET_KM = 8;
/** Segments per run the index holds. */
const CHUNK_SEGMENTS = 8;

export interface EvaluateOptions {
	extent: WorldExtent;
	seed: string;
	/** How far curves bend between their anchors, 0 to 1. */
	variation: number;
	/**
	 * The terrain the skeleton shapes: writes the elevation the ranges rise
	 * to and the uplands' below them at (x, y) into `out`. Finer tributaries
	 * need it, to know where their heads lie; without it there are none.
	 */
	terrain?: (x: number, y: number, out: Float64Array) => void;
}

/** The skeleton, ready to answer elevations. */
export interface PreparedSkeleton {
	extent: WorldExtent;
	globe: boolean;
	seedWord: number;
	variation: number;
	/** The lab's unit square for this world: wider where the skeleton is coarser. */
	labKm: number;
	valleys: Polylines;
	ridges: Polylines;
	/** Per valley: Strahler order, a seeded basin shape and a salt. */
	valleyOrder: Int32Array;
	valleyBasin: Float32Array;
	valleySalt: Int32Array;
	/** Per valley sample: how many finer tributaries join each bank below it. */
	valleyMouths: Float32Array;
	/** Per valley: the farthest its walls reach anywhere along it, km. */
	valleyWalls: Float32Array;
	terrain?: (x: number, y: number, out: Float64Array) => void;
	/** Finer tributaries, by the span of valley they join: grown on first use. */
	tributaries: Map<number, Tributaries>;
	/** Curves held in `tributaries` and their families, all generations. */
	tributaryCurves: number;
	/** See `generationSpacings`: measured on first use, a generation at a time. */
	spacing?: SpacingState;
	scratch: Scratch;
}

export interface Polylines {
	count: number;
	/** Curve `c` holds samples `curveFirst[c]` to `curveFirst[c + 1] - 1`. */
	curveFirst: Int32Array;
	x: Float64Array;
	y: Float64Array;
	z: Float32Array;
	/** Distance from the curve's start (a valley's mouth), km. */
	along: Float32Array;
	/** Valleys only: share of the way to the head, floor half-width, wall width, ice. */
	head?: Float32Array;
	floor?: Float32Array;
	wall?: Float32Array;
	glacial?: Float32Array;
	/** On a cube-sphere: the samples' places in space. */
	space?: Places;
	spans: Spans;
	/** By rows of latitude, or on a cube-sphere by its faces. */
	index: BucketIndex | FaceIndex;
	/** Valleys only: per span, the range of what its cross-section is read from. */
	spanBounds?: SpanBounds;
}

/**
 * Per span of a valley, the lowest and highest bed, and the widest floor and
 * walls, the most of the way to the head and the most ice among its
 * samples: a valley's cross-section anywhere along the span is bounded by
 * them, so the valleys that cannot lower a place can be passed over.
 */
type SpanBounds = Float32Array;
/** What `SpanBounds` holds per span, in this order. */
const BOUND_MIN_Z = 0;
const BOUND_MAX_Z = 1;
const BOUND_FLOOR = 2;
const BOUND_WALL = 3;
const BOUND_HEAD = 4;
const BOUND_GLACIAL = 5;
const BOUND_FIELDS = 6;

/** Runs of a few samples along a curve: what the index holds. */
interface Spans {
	count: number;
	first: Int32Array;
	last: Int32Array;
	curve: Int32Array;
	/** Their boxes on the map; empty on a cube-sphere. */
	minX: Float64Array;
	maxX: Float64Array;
	minY: Float64Array;
	maxY: Float64Array;
	/** On a cube-sphere, balls round the samples instead: x, y, z and radius, km. */
	balls?: Float64Array;
	/** How far from the span its curve reaches, km. */
	reach: Float32Array;
}

interface Scratch {
	/** Spans near the query, and their boxes' squared distances. */
	candidates: Int32Array;
	candidateBox: Float64Array;
	stamp: Int32Array;
	query: number;
	touched: Int32Array;
	bestD2: Float64Array;
	bestSegment: Int32Array;
	bestT: Float64Array;
	bestQx: Float64Array;
	/** The spans whose finer tributaries may reach the query, and the query among each one's. */
	tributarySpans: Int32Array;
	tributaryX: Float64Array;
	tributaryY: Float64Array;
	/** The valleys within reach, nearest first, by their place in `touched`. */
	order: Int32Array;
	/** Per valley, its first candidate span; per candidate, the valley's next one (-1: none). */
	firstCandidate: Int32Array;
	nextCandidate: Int32Array;
	/** The same lists in the order the spans were found: per valley its first and last, per candidate the next. */
	headCandidate: Int32Array;
	tailCandidate: Int32Array;
	laterCandidate: Int32Array;
	/** Per valley: the nearest of its candidate spans' boxes, squared, and its first and last candidate span. */
	nearBox: Float64Array;
	lowSpan: Int32Array;
	highSpan: Int32Array;
}

/** Prepares the stored skeleton: once per world, or after an edit. */
export function prepareSkeleton(
	curves: SkeletonCurves,
	options: EvaluateOptions
): PreparedSkeleton {
	return runInline(prepareSkeletonSteps(curves, options));
}

/** The same, sampling the curves by bands on a pool of threads where there is one. */
export function* prepareSkeletonSteps(
	curves: SkeletonCurves,
	options: EvaluateOptions
): RowSteps<PreparedSkeleton> {
	const { extent, variation } = options;
	const globe = spansGlobe(extent);
	const seedWord = hashString(`${options.seed}::skeleton-relief`)[0] | 0;
	const labKm = LAB_KM * Math.max(1, curves.spacingKm / MIN_SPACING_KM);
	const v = curves.valleys;
	const valleyCount = v.offsets.length - 1;
	const valleyBasin = new Float32Array(valleyCount);
	for (let c = 0; c < valleyCount; c++) {
		valleyBasin[c] = 0.5 + 0.5 * valueNoise2(0.37, 2.1, v.salt[c]! ^ seedWord);
	}
	const look = { globe, onSphere: onCubeSphere(extent), seedWord, variation, labKm };
	const valleys = yield* samplePolylines(plainSet(v), extent, look, {
		area: v.area,
		glacial: v.glacial,
		order: v.order
	});
	const ridges = yield* samplePolylines(plainSet(curves.ridges), extent, look);
	const largest = Math.max(1, valleyCount);
	const largestBucket = Math.max(1, fullestBucket(valleys.index), fullestBucket(ridges.index));
	return {
		valleyMouths: mouthsAlong(valleys),
		valleyWalls: wallsOf(valleys),
		...(options.terrain ? { terrain: options.terrain } : {}),
		tributaries: new Map(),
		tributaryCurves: 0,
		extent,
		globe,
		seedWord,
		variation,
		labKm,
		valleys,
		ridges,
		valleyOrder: v.order,
		valleyBasin,
		valleySalt: v.salt,
		scratch: {
			candidates: new Int32Array(largestBucket),
			candidateBox: new Float64Array(largestBucket),
			stamp: new Int32Array(largest),
			query: 0,
			touched: new Int32Array(largest),
			bestD2: new Float64Array(largest),
			bestSegment: new Int32Array(largest),
			bestT: new Float64Array(largest),
			bestQx: new Float64Array(largest),
			tributarySpans: new Int32Array(largestBucket),
			tributaryX: new Float64Array(largestBucket),
			tributaryY: new Float64Array(largestBucket),
			order: new Int32Array(largest),
			firstCandidate: new Int32Array(largest),
			nextCandidate: new Int32Array(largestBucket),
			headCandidate: new Int32Array(largest),
			tailCandidate: new Int32Array(largest),
			laterCandidate: new Int32Array(largestBucket),
			nearBox: new Float64Array(largest),
			lowSpan: new Int32Array(largest),
			highSpan: new Int32Array(largest)
		}
	};
}

/**
 * The prepared skeleton for another thread: the same curves and indexes, with
 * scratch buffers and a tributary cache of its own, since every query writes
 * to them. The curves may then be shared between threads, never the scratch.
 */
export function forThread(prepared: PreparedSkeleton): PreparedSkeleton {
	const scratch = { ...prepared.scratch, query: 0 } as Record<string, unknown>;
	for (const [key, value] of Object.entries(prepared.scratch)) {
		if (ArrayBuffer.isView(value)) {
			const Type = value.constructor as new (length: number) => Int32Array;
			scratch[key] = new Type((value as Int32Array).length);
		}
	}
	return {
		...prepared,
		scratch: scratch as unknown as Scratch,
		tributaries: new Map(),
		tributaryCurves: 0,
		spacing: undefined
	};
}

/** What makes a curve a valley: what it drains, its ice and its order. */
interface ValleyTraits {
	/** Per anchor. */
	area: Float32Array;
	glacial: Float32Array;
	/** Per curve. */
	order: Int32Array;
}

/** What every curve is drawn with. */
interface CurveLook {
	globe: boolean;
	/** Whether they are drawn in space, on a cube-sphere, instead of on the map. */
	onSphere: boolean;
	seedWord: number;
	variation: number;
	labKm: number;
}

/** What `sampleCurves` works from. */
export interface SampleCurvesShared extends CurveLook {
	set: CurveSet;
	/** Per curve, its first sample; per anchor, the samples of the span it starts, and its unwrapped longitude. */
	curveFirst: Int32Array;
	spanSamples: Int32Array;
	px: Float64Array;
	/** For valleys, not ridges. */
	traits?: ValleyTraits;
}

/** The set without its ids, which no thread needs. */
function plainSet({ offsets, x, y, z, salt }: CurveSet): CurveSet {
	return { offsets, x, y, z, salt };
}

/** Floor half-width and wall width of a valley draining `area` km². */
export function valleyWidths(area: number): { floor: number; wall: number } {
	const share = Math.max(0, area) / TRUNK_AREA;
	return {
		floor: Math.min(MAX_FLOOR_HALF_WIDTH, FLOOR_HALF_WIDTH * Math.pow(share, FLOOR_EXPONENT)),
		wall: Math.min(MAX_WALL_WIDTH, WALL_WIDTH * Math.pow(share, WALL_EXPONENT))
	};
}

/** How much a valley of this order is a trunk rather than a tributary, 0 to 1. */
function trunkness(order: number): number {
	const t = Math.min(1, Math.max(0, (order - 2) / 2));
	return t * t * (3 - 2 * t);
}

/**
 * A row kernel whose rows are curves: the samples of curves `from` to
 * `to - 1`, with the bends between their anchors and, for valleys, their
 * cross-section at each.
 */
export function sampleCurves(shared: SampleCurvesShared, from: number, to: number): RowOutput {
	const { set, px, spanSamples, traits, variation, seedWord, labKm } = shared;
	const base = shared.curveFirst[from]!;
	const count = shared.curveFirst[to]! - base;
	// Module bindings the loops below read at every sample.
	const wave = valueNoise2;
	const x = new Float64Array(count);
	const y = new Float64Array(count);
	const z = new Float32Array(count);
	const along = new Float32Array(count);
	const reach = new Float32Array(count);
	const valley = traits && {
		head: new Float32Array(count),
		floor: new Float32Array(count),
		wall: new Float32Array(count),
		glacial: new Float32Array(count)
	};
	if (!valley) reach.fill(RIDGE_REACH * labKm);
	const space: Places | undefined = shared.onSphere
		? { x: new Float64Array(count), y: new Float64Array(count), z: new Float64Array(count) }
		: undefined;
	const p = [0, 0, 0];
	for (let c = from; c < to; c++) {
		const head = set.offsets[c]!;
		const tail = set.offsets[c + 1]! - 1;
		if (tail - head < 1) continue;
		const first = shared.curveFirst[c]! - base;
		const last = shared.curveFirst[c + 1]! - base - 1;
		let at = first;
		for (let a = head; a < tail; a++) {
			const before = Math.max(head, a - 1);
			const after = Math.min(tail, a + 2);
			const m = spanSamples[a]!;
			const rise = set.z[a + 1]! - set.z[a]!;
			for (let k = 0; k < m; k++, at++) {
				const t = k / m;
				if (!space) {
					x[at] = catmullRom(px[before]!, px[a]!, px[a + 1]!, px[after]!, t);
					y[at] = catmullRom(set.y[before]!, set.y[a]!, set.y[a + 1]!, set.y[after]!, t);
				}
				z[at] = set.z[a]! + rise * t;
			}
		}
		z[last] = set.z[tail]!;
		if (space) {
			drawInSpace(shared, c, space, first);
			let near = set.x[head]!;
			for (let j = first; j <= last; j++) {
				[x[j], y[j]] = onMap(space.x[j]!, space.y[j]!, space.z[j]!, near);
				near = x[j]!;
			}
		} else {
			x[last] = px[tail]!;
			y[last] = set.y[tail]!;
		}

		// Bends: along the normal, tapering to nothing at every anchor (lab §4).
		if (variation > 0 && !space) {
			const salt = set.salt[c]! ^ seedWord;
			let distance = 0;
			// The place before the bend of the sample before, and of this one.
			let wx = x[first]!;
			let wy = y[first]!;
			at = first;
			for (let a = head; a < tail; a++) {
				const m = spanSamples[a]!;
				const turned = 360 * Math.round((set.x[a + 1]! - set.x[a]!) / 360);
				const spanX = set.x[a + 1]! - set.x[a]! - turned;
				const spanY = (set.y[a + 1]! - set.y[a]!) * KM_PER_DEGREE;
				for (let k = 0; k < m; k++, at++) {
					const cx = x[at]!;
					const cy = y[at]!;
					const kx = KM_PER_DEGREE * Math.cos((cy * Math.PI) / 180);
					if (at > first) distance += hypot((cx - wx) * kx, (cy - wy) * KM_PER_DEGREE);
					if (k > 0) {
						const scale = Math.min(0.23 * labKm, hypot(spanX * kx, spanY));
						const tx = (x[at + 1]! - wx) * kx;
						const ty = (y[at + 1]! - wy) * KM_PER_DEGREE;
						const tangent = hypot(tx, ty);
						if (!(tangent < 1e-9)) {
							const taper = Math.sin((Math.PI * k) / m) ** 2;
							const d = distance / labKm;
							const bends =
								0.13 * wave(d * 13, 1.3, salt) +
								0.04 * wave(d * 33, 3.8, salt) +
								0.012 * wave(d * 69, 6.1, salt);
							const offset = (variation * taper * scale * bends) / tangent;
							x[at] = cx + (-ty * offset) / kx;
							y[at] = cy + (tx * offset) / KM_PER_DEGREE;
						}
					}
					wx = cx;
					wy = cy;
				}
			}
		}

		let distance = 0;
		for (let j = first + 1; j <= last; j++) {
			if (space) {
				distance += chordKm(space, j - 1, j);
			} else {
				const kx = KM_PER_DEGREE * Math.cos((((y[j]! + y[j - 1]!) / 2) * Math.PI) / 180);
				distance += hypot((x[j]! - x[j - 1]!) * kx, (y[j]! - y[j - 1]!) * KM_PER_DEGREE);
			}
			along[j] = distance;
		}
		if (!valley) continue;

		const length = Math.fround(distance) || 1;
		const narrowing = 0.93 - 0.53 * trunkness(traits.order[c]!);
		at = first;
		for (let a = head; a < tail; a++) {
			const m = spanSamples[a]!;
			// Area grows geometrically downstream; beds and ice linearly.
			const logArea = Math.log(Math.max(1e-3, traits.area[a]!));
			const logGrowth = Math.log(Math.max(1e-3, traits.area[a + 1]!)) - logArea;
			const iceGrowth = traits.glacial[a + 1]! - traits.glacial[a]!;
			// The curve's last sample closes its last span.
			const samples = a === tail - 1 ? m + 1 : m;
			for (let k = 0; k < samples; k++, at++) {
				const t = k / m;
				const ice = traits.glacial[a]! + iceGrowth * t;
				const widths = valleyWidths(Math.exp(logArea + logGrowth * t));
				valley.head[at] = along[at]! / length;
				sphere(x[at]!, y[at]!, p);
				const taper = 1 - narrowing * valley.head[at]!;
				const f =
					widths.floor *
					taper *
					(1 + GLACIAL_WIDENING * ice) *
					(1 + variation * 0.7 * noiseAt(p, 8 / LAB_KM, seedWord + 57));
				const w =
					widths.wall *
					(1 + GLACIAL_WALL_WIDENING * ice) *
					(1 + variation * 0.32 * noiseAt(p, 7 / LAB_KM, seedWord + 83));
				valley.floor[at] = Math.max(0.01, f);
				valley.wall[at] = Math.max(0.05, w);
				valley.glacial[at] = ice;
				// The lab's reach, with room for roughness and the walls' side noise.
				reach[at] = valley.floor[at]! * 1.22 * 1.22 + valley.wall[at]! * 1.25 * 1.21;
			}
		}
	}
	return {
		x,
		y,
		z,
		along,
		reach,
		...valley,
		...(space && { spaceX: space.x, spaceY: space.y, spaceZ: space.z })
	};
}

/**
 * Curve `c`'s samples in space, from entry `first` of `out` on: the spline
 * through its anchors' places, bent as on the map, along the ground.
 */
function drawInSpace(shared: SampleCurvesShared, c: number, out: Places, first: number): void {
	const { set, spanSamples, variation, seedWord, labKm } = shared;
	const head = set.offsets[c]!;
	const tail = set.offsets[c + 1]! - 1;
	const anchors: Places = {
		x: new Float64Array(tail - head + 1),
		y: new Float64Array(tail - head + 1),
		z: new Float64Array(tail - head + 1)
	};
	const place: Place = [0, 0, 0];
	for (let a = head; a <= tail; a++) {
		[anchors.x[a - head], anchors.y[a - head], anchors.z[a - head]] = placeOf(
			set.x[a]!,
			set.y[a]!,
			place
		);
	}
	const spline = (values: Float64Array, a: number, t: number): number =>
		catmullRom(
			values[Math.max(0, a - 1)]!,
			values[a]!,
			values[a + 1]!,
			values[Math.min(tail - head, a + 2)]!,
			t
		);
	let at = first;
	for (let a = 0; a < tail - head; a++) {
		const m = spanSamples[head + a]!;
		for (let k = 0; k < m; k++, at++) {
			const t = k / m;
			setOnGround(
				out,
				at,
				spline(anchors.x, a, t),
				spline(anchors.y, a, t),
				spline(anchors.z, a, t)
			);
		}
	}
	const end = tail - head;
	setOnGround(out, at, anchors.x[end]!, anchors.y[end]!, anchors.z[end]!);
	if (!(variation > 0)) return;

	// Bends: along the normal, tapering to nothing at every anchor (lab §4).
	const salt = set.salt[c]! ^ seedWord;
	let distance = 0;
	// The place before the bend of the sample before, and of this one.
	let wx = out.x[first]!;
	let wy = out.y[first]!;
	let wz = out.z[first]!;
	at = first;
	for (let a = 0; a < tail - head; a++) {
		const m = spanSamples[head + a]!;
		const scale = Math.min(0.23 * labKm, chordKm(anchors, a, a + 1));
		for (let k = 0; k < m; k++, at++) {
			const cx = out.x[at]!;
			const cy = out.y[at]!;
			const cz = out.z[at]!;
			distance += Math.sqrt((cx - wx) ** 2 + (cy - wy) ** 2 + (cz - wz) ** 2);
			if (k > 0) {
				const tx = out.x[at + 1]! - wx;
				const ty = out.y[at + 1]! - wy;
				const tz = out.z[at + 1]! - wz;
				// To the left along the ground: up times the way it runs.
				const nx = cy * tz - cz * ty;
				const ny = cz * tx - cx * tz;
				const nz = cx * ty - cy * tx;
				const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
				if (!(length < 1e-9 * RADIUS_KM)) {
					const taper = Math.sin((Math.PI * k) / m) ** 2;
					const d = distance / labKm;
					const bends =
						0.13 * valueNoise2(d * 13, 1.3, salt) +
						0.04 * valueNoise2(d * 33, 3.8, salt) +
						0.012 * valueNoise2(d * 69, 6.1, salt);
					const offset = (variation * taper * scale * bends) / length;
					setOnGround(out, at, cx + nx * offset, cy + ny * offset, cz + nz * offset);
				}
			}
			wx = cx;
			wy = cy;
			wz = cz;
		}
	}
}

function* samplePolylines(
	set: CurveSet,
	extent: WorldExtent,
	look: CurveLook,
	traits?: ValleyTraits
): RowSteps<Polylines> {
	const { globe, onSphere, labKm } = look;
	const ends: [Place, Place] = [
		[0, 0, 0],
		[0, 0, 0]
	];
	const curveCount = set.offsets.length - 1;
	const curveFirst = new Int32Array(curveCount + 1);
	// How many samples each span between two anchors takes.
	const anchorCount = set.offsets[curveCount]!;
	// Unwrapped longitudes, so a curve crossing the antimeridian stays whole.
	const px = new Float64Array(anchorCount);
	const spanSamples = new Int32Array(anchorCount);
	const leastStep = (traits ? MIN_STEP_KM : RIDGE_STEP_KM) * (labKm / LAB_KM);
	let count = 0;
	let segments = 0;
	for (let c = 0; c < curveCount; c++) {
		curveFirst[c] = count;
		const from = set.offsets[c]!;
		const to = set.offsets[c + 1]!;
		if (to - from < 2) continue;
		px[from] = set.x[from]!;
		for (let a = from + 1; a < to; a++) {
			const x = set.x[a]!;
			px[a] = globe ? x - 360 * Math.round((x - px[a - 1]!) / 360) : x;
		}
		for (let a = from; a < to - 1; a++) {
			const by = set.y[a]!;
			const cy = set.y[a + 1]!;
			const kx = KM_PER_DEGREE * Math.cos((((by + cy) / 2) * Math.PI) / 180);
			let spanKm = hypot((px[a + 1]! - px[a]!) * kx, (cy - by) * KM_PER_DEGREE);
			if (onSphere) {
				const [from, to] = ends;
				placeOf(set.x[a]!, by, from);
				placeOf(set.x[a + 1]!, cy, to);
				spanKm = Math.sqrt(
					(to[0] - from[0]) ** 2 + (to[1] - from[1]) ** 2 + (to[2] - from[2]) ** 2
				);
			}
			let step = leastStep;
			if (traits) {
				const area = Math.exp(Math.log(Math.max(1e-3, traits.area[a]!)));
				step = Math.max(step, valleyWidths(area).floor / 8);
			}
			const m = Math.max(1, Math.ceil(spanKm / step));
			spanSamples[a] = m;
			count += m;
			segments++;
		}
		count++;
	}
	curveFirst[curveCount] = count;
	const shared: SampleCurvesShared = {
		...look,
		set,
		curveFirst,
		spanSamples,
		px,
		...(traits ? { traits } : {})
	};
	const samples = yield {
		name: 'sampleCurves',
		kernel: sampleCurves as RowKernel<never>,
		shared,
		rows: curveCount,
		width: 1,
		starts: curveFirst
	};
	const x = samples.x as Float64Array;
	const y = samples.y as Float64Array;
	const z = samples.z as Float32Array;
	const reachOfSample = samples.reach as Float32Array;
	const polylines: Polylines = {
		count,
		curveFirst,
		x,
		y,
		z,
		along: samples.along as Float32Array,
		...(onSphere
			? {
					space: {
						x: samples.spaceX as Float64Array,
						y: samples.spaceY as Float64Array,
						z: samples.spaceZ as Float64Array
					}
				}
			: {}),
		spans: undefined as unknown as Spans,
		index: undefined as unknown as Polylines['index']
	};
	if (traits) {
		polylines.head = samples.head as Float32Array;
		polylines.floor = samples.floor as Float32Array;
		polylines.wall = samples.wall as Float32Array;
		polylines.glacial = samples.glacial as Float32Array;
	}
	const spanFirst = new Int32Array(segments);
	const spanLast = new Int32Array(segments);
	const spanCurve = new Int32Array(segments);
	let segment = 0;
	for (let c = 0; c < curveCount; c++) {
		let at = curveFirst[c]!;
		for (let a = set.offsets[c]!; a < set.offsets[c + 1]! - 1; a++) {
			spanFirst[segment] = at;
			spanCurve[segment] = c;
			at += spanSamples[a]!;
			spanLast[segment++] = at;
		}
	}

	// What the index holds: runs of a few segments, so that the box of the
	// run nearest a query rules out most of the others.
	let spanCount = 0;
	for (let k = 0; k < segments; k++) {
		spanCount += Math.ceil((spanLast[k]! - spanFirst[k]!) / CHUNK_SEGMENTS);
	}
	const chunkFirst = new Int32Array(spanCount);
	const chunkLast = new Int32Array(spanCount);
	const chunkCurve = new Int32Array(spanCount);
	let chunk = 0;
	for (let k = 0; k < segments; k++) {
		for (let j = spanFirst[k]!; j < spanLast[k]!; j += CHUNK_SEGMENTS) {
			chunkFirst[chunk] = j;
			chunkLast[chunk] = Math.min(spanLast[k]!, j + CHUNK_SEGMENTS);
			chunkCurve[chunk++] = spanCurve[k]!;
		}
	}
	const spans: Spans = {
		count: spanCount,
		first: chunkFirst,
		last: chunkLast,
		curve: chunkCurve,
		minX: new Float64Array(onSphere ? 0 : spanCount),
		maxX: new Float64Array(onSphere ? 0 : spanCount),
		minY: new Float64Array(onSphere ? 0 : spanCount),
		maxY: new Float64Array(onSphere ? 0 : spanCount),
		reach: new Float32Array(spanCount)
	};
	const { space } = polylines;
	if (space) {
		spans.balls = ballsRound(space, spans);
		for (let s = 0; s < spanCount; s++) {
			let reach = 0;
			for (let j = spans.first[s]!; j <= spans.last[s]!; j++) {
				reach = Math.max(reach, reachOfSample[j]!);
			}
			spans.reach[s] = reach;
		}
	}
	for (let s = 0; s < spanCount && !space; s++) {
		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		let reach = 0;
		for (let j = spans.first[s]!; j <= spans.last[s]!; j++) {
			const xj = x[j]!;
			const yj = y[j]!;
			if (xj < minX) minX = xj;
			if (xj > maxX) maxX = xj;
			if (yj < minY) minY = yj;
			if (yj > maxY) maxY = yj;
			if (reachOfSample[j]! > reach) reach = reachOfSample[j]!;
		}
		spans.minX[s] = minX;
		spans.maxX[s] = maxX;
		spans.minY[s] = minY;
		spans.maxY[s] = maxY;
		spans.reach[s] = reach;
	}
	polylines.spans = spans;
	if (traits) {
		const bounds: SpanBounds = new Float32Array(spanCount * BOUND_FIELDS);
		for (let s = 0; s < spanCount; s++) {
			let minZ = Infinity;
			let maxZ = -Infinity;
			let floor = 0;
			let wall = 0;
			let head = -Infinity;
			let glacial = -Infinity;
			for (let j = spans.first[s]!; j <= spans.last[s]!; j++) {
				minZ = Math.min(minZ, z[j]!);
				maxZ = Math.max(maxZ, z[j]!);
				floor = Math.max(floor, polylines.floor![j]!);
				wall = Math.max(wall, polylines.wall![j]!);
				head = Math.max(head, polylines.head![j]!);
				glacial = Math.max(glacial, polylines.glacial![j]!);
			}
			const at = s * BOUND_FIELDS;
			bounds[at + BOUND_MIN_Z] = minZ;
			bounds[at + BOUND_MAX_Z] = maxZ;
			bounds[at + BOUND_FLOOR] = floor;
			bounds[at + BOUND_WALL] = wall;
			bounds[at + BOUND_HEAD] = head;
			bounds[at + BOUND_GLACIAL] = glacial;
		}
		polylines.spanBounds = bounds;
	}
	const bucketKm = BUCKET_KM * (labKm / LAB_KM);
	polylines.index = spans.balls
		? buildFaceIndex(spans.balls, spans.reach, bucketKm)
		: buildIndex(extent, globe, spans, bucketKm);
	return polylines;
}

/** A ball round each span's samples: `Spans.balls`. */
function ballsRound(space: Places, spans: Spans): Float64Array {
	const balls = new Float64Array(4 * spans.count);
	for (let s = 0; s < spans.count; s++) {
		const first = spans.first[s]!;
		const last = spans.last[s]!;
		const x = (space.x[first]! + space.x[last]!) / 2;
		const y = (space.y[first]! + space.y[last]!) / 2;
		const z = (space.z[first]! + space.z[last]!) / 2;
		let radius2 = 0;
		for (let j = first; j <= last; j++) {
			radius2 = Math.max(
				radius2,
				(space.x[j]! - x) ** 2 + (space.y[j]! - y) ** 2 + (space.z[j]! - z) ** 2
			);
		}
		balls[4 * s] = x;
		balls[4 * s + 1] = y;
		balls[4 * s + 2] = z;
		// A millimetre wider, so that no rounding puts a sample outside it.
		balls[4 * s + 3] = Math.sqrt(radius2) + 1e-6;
	}
	return balls;
}

function interpolate(data: Float32Array, j: number, t: number): number {
	return data[j]! + (data[j + 1]! - data[j]!) * t;
}

function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
	return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (-a + 3 * b - 3 * c + d)));
}

/** A point on the sphere, km: noise read there has no seam and no pole. */
function sphere(x: number, y: number, out: number[]): void {
	const lon = (x * Math.PI) / 180;
	const lat = (y * Math.PI) / 180;
	const r = EARTH_RADIUS_KM * Math.cos(lat);
	out[0] = r * Math.cos(lon);
	out[1] = r * Math.sin(lon);
	out[2] = EARTH_RADIUS_KM * Math.sin(lat);
}

function noiseAt(p: number[], frequency: number, seed: number): number {
	return valueNoise3(p[0]! * frequency, p[1]! * frequency, p[2]! * frequency, seed);
}

// --- The bucket index -------------------------------------------------------

interface BucketIndex {
	minX: number;
	minY: number;
	spanX: number;
	rowHeight: number;
	rows: number;
	columns: Int32Array;
	columnWidth: Float64Array;
	rowStart: Int32Array;
	wrap: boolean;
	starts: Int32Array;
	items: Int32Array;
	/** Per item, in the same order, its span's box and reach: minX, maxX, minY, maxY, reach. */
	itemBoxes: Float64Array;
}

/** Numbers per item in `BucketIndex.itemBoxes`. */
const ITEM_FIELDS = 5;

/** Buckets about `bucketKm` across, narrower in longitude towards the poles. */
function buildIndex(
	extent: WorldExtent,
	wrap: boolean,
	spans: Spans,
	bucketKm: number
): BucketIndex {
	const rowHeight = bucketKm / KM_PER_DEGREE;
	const spanX = extent.maxX - extent.minX;
	const rows = Math.max(1, Math.ceil((extent.maxY - extent.minY) / rowHeight));
	const columns = new Int32Array(rows);
	const columnWidth = new Float64Array(rows);
	const rowStart = new Int32Array(rows + 1);
	// Km per degree of longitude at each row's poleward edge, where a km spans the most.
	const edgeKm = new Float64Array(rows);
	for (let r = 0; r < rows; r++) {
		const south = extent.minY + r * rowHeight;
		const edge = Math.max(Math.abs(south), Math.abs(south + rowHeight));
		edgeKm[r] = KM_PER_DEGREE * Math.max(0.01, Math.cos((Math.min(90, edge) * Math.PI) / 180));
		const latitude = extent.minY + (r + 0.5) * rowHeight;
		const kx = KM_PER_DEGREE * Math.max(0.01, Math.cos((latitude * Math.PI) / 180));
		columns[r] = Math.max(1, Math.ceil((spanX * kx) / bucketKm));
		columnWidth[r] = spanX / columns[r]!;
		rowStart[r + 1] = rowStart[r]! + columns[r]!;
	}
	const index: BucketIndex = {
		minX: extent.minX,
		minY: extent.minY,
		spanX,
		rowHeight,
		rows,
		columns,
		columnWidth,
		rowStart,
		wrap,
		starts: new Int32Array(rowStart[rows]! + 1),
		items: new Int32Array(0),
		itemBoxes: new Float64Array(0)
	};
	// The buckets each span reaches, span after span: found once, then sorted by bucket.
	const counts = new Int32Array(rowStart[rows]!);
	const bucketEnd = new Int32Array(spans.count);
	let buckets = new Int32Array(Math.max(64, spans.count * 8));
	let total = 0;
	for (let s = 0; s < spans.count; s++) {
		const reach = spans.reach[s]!;
		const reachY = reach / KM_PER_DEGREE;
		const r0 = Math.max(0, Math.floor((spans.minY[s]! - reachY - extent.minY) / rowHeight));
		const r1 = Math.min(rows - 1, Math.floor((spans.maxY[s]! + reachY - extent.minY) / rowHeight));
		for (let r = r0; r <= r1; r++) {
			const reachX = reach / edgeKm[r]!;
			const width = columnWidth[r]!;
			const n = columns[r]!;
			let c0 = Math.floor((spans.minX[s]! - reachX - extent.minX) / width);
			let c1 = Math.floor((spans.maxX[s]! + reachX - extent.minX) / width);
			if (!wrap) {
				c0 = Math.max(0, c0);
				c1 = Math.min(n - 1, c1);
			} else if (c1 - c0 + 1 >= n) {
				c0 = 0;
				c1 = n - 1;
			}
			if (total + c1 - c0 + 1 > buckets.length) {
				const grown = new Int32Array(Math.max(buckets.length * 2, total + c1 - c0 + 1));
				grown.set(buckets);
				buckets = grown;
			}
			const start = rowStart[r]!;
			for (let c = c0; c <= c1; c++) {
				const b = start + (c < 0 || c >= n ? ((c % n) + n) % n : c);
				counts[b] = counts[b]! + 1;
				buckets[total++] = b;
			}
		}
		bucketEnd[s] = total;
	}
	let start = 0;
	for (let b = 0; b < counts.length; b++) {
		index.starts[b] = start;
		start += counts[b]!;
	}
	index.starts[counts.length] = total;
	index.items = new Int32Array(total);
	const fill = index.starts.slice(0, counts.length);
	for (let s = 0, k = 0; s < spans.count; s++) {
		for (; k < bucketEnd[s]!; k++) {
			const b = buckets[k]!;
			index.items[fill[b]!] = s;
			fill[b] = fill[b]! + 1;
		}
	}
	// Read in turn for every query in a bucket, so kept together.
	index.itemBoxes = new Float64Array(total * ITEM_FIELDS);
	for (let k = 0; k < total; k++) {
		const s = index.items[k]!;
		index.itemBoxes[k * ITEM_FIELDS] = spans.minX[s]!;
		index.itemBoxes[k * ITEM_FIELDS + 1] = spans.maxX[s]!;
		index.itemBoxes[k * ITEM_FIELDS + 2] = spans.minY[s]!;
		index.itemBoxes[k * ITEM_FIELDS + 3] = spans.maxY[s]!;
		index.itemBoxes[k * ITEM_FIELDS + 4] = spans.reach[s]!;
	}
	return index;
}

function fullestBucket(index: BucketIndex | FaceIndex): number {
	let most = 0;
	for (let b = 0; b + 1 < index.starts.length; b++) {
		most = Math.max(most, index.starts[b + 1]! - index.starts[b]!);
	}
	return most;
}

function bucketAt(index: BucketIndex, x: number, y: number): number {
	const r = Math.floor((y - index.minY) / index.rowHeight);
	if (r < 0 || r >= index.rows) return -1;
	let local = x - index.minX;
	if (index.wrap) local = ((local % index.spanX) + index.spanX) % index.spanX;
	const n = index.columns[r]!;
	const c = Math.floor(local / index.columnWidth[r]!);
	if (c < 0 || c >= n) return -1;
	return index.rowStart[r]! + c;
}

/** Whether any valley or ridge reaches into the bounds: tiles outside can skip the skeleton. */
export function skeletonWithin(prepared: PreparedSkeleton, bounds: WorldExtent): boolean {
	for (const lines of [prepared.valleys, prepared.ridges]) {
		if (lines.space) {
			if (anyInBounds(lines.index as FaceIndex, bounds)) return true;
			continue;
		}
		const index = lines.index as BucketIndex;
		const r0 = Math.max(0, Math.floor((bounds.minY - index.minY) / index.rowHeight));
		const r1 = Math.min(index.rows - 1, Math.floor((bounds.maxY - index.minY) / index.rowHeight));
		for (let r = r0; r <= r1; r++) {
			const n = index.columns[r]!;
			const width = index.columnWidth[r]!;
			let c0 = Math.floor((bounds.minX - index.minX) / width);
			let c1 = Math.floor((bounds.maxX - index.minX) / width);
			if (index.wrap && c1 - c0 + 1 >= n) {
				c0 = 0;
				c1 = n - 1;
			}
			for (let c = c0; c <= c1; c++) {
				const column = index.wrap ? ((c % n) + n) % n : c;
				if (column < 0 || column >= n) continue;
				const b = index.rowStart[r]! + column;
				if (index.starts[b + 1]! > index.starts[b]!) return true;
			}
		}
	}
	return false;
}

// --- Distances in space -----------------------------------------------------

/** The squared distance from a place to a span's ball, `boxes[at]` on, km²: Infinity beyond its reach. */
function ballDistance2(
	boxes: Float64Array,
	at: number,
	reach: number,
	x: number,
	y: number,
	z: number
): number {
	const dx = boxes[at]! - x;
	const dy = boxes[at + 1]! - y;
	const dz = boxes[at + 2]! - z;
	const radius = boxes[at + 3]!;
	const d2 = dx * dx + dy * dy + dz * dz;
	const farthest = radius + reach;
	if (d2 > farthest * farthest) return Infinity;
	if (d2 <= radius * radius) return 0;
	const outside = Math.sqrt(d2) - radius;
	return outside * outside;
}

/** The squared distance from a place to sample `j`, km². */
function sampleDistance2(space: Places, j: number, x: number, y: number, z: number): number {
	const dx = space.x[j]! - x;
	const dy = space.y[j]! - y;
	const dz = space.z[j]! - z;
	return dx * dx + dy * dy + dz * dz;
}

/** How far along its segment the nearest point lies, at the last `segmentDistance2`. */
let spaceT = 0;

/** The squared distance from a place to the segment from sample `j` on, km². */
function segmentDistance2(space: Places, j: number, x: number, y: number, z: number): number {
	const ax = space.x[j]! - x;
	const ay = space.y[j]! - y;
	const az = space.z[j]! - z;
	const sx = space.x[j + 1]! - x - ax;
	const sy = space.y[j + 1]! - y - ay;
	const sz = space.z[j + 1]! - z - az;
	const length2 = sx * sx + sy * sy + sz * sz;
	let t = length2 > 0 ? -(ax * sx + ay * sy + az * sz) / length2 : 0;
	t = t < 0 ? 0 : t > 1 ? 1 : t;
	spaceT = t;
	const px = ax + t * sx;
	const py = ay + t * sy;
	const pz = az + t * sz;
	return px * px + py * py + pz * pz;
}

/**
 * How far to the left of a curve a place lies, km: `t` along segment `j` of
 * samples `first` to `last`, as `lateralOnMap` measures it.
 */
function lateralInSpace(
	space: Places,
	first: number,
	last: number,
	j: number,
	t: number,
	x: number,
	y: number,
	z: number
): number {
	const a0 = j > first ? j - 1 : j;
	const b1 = j + 2 <= last ? j + 2 : j + 1;
	const ax = space.x[j + 1]! - space.x[a0]!;
	const ay = space.y[j + 1]! - space.y[a0]!;
	const az = space.z[j + 1]! - space.z[a0]!;
	const bx = space.x[b1]! - space.x[j]!;
	const by = space.y[b1]! - space.y[j]!;
	const bz = space.z[b1]! - space.z[j]!;
	const al = (1 - t) / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
	const bl = t / (Math.sqrt(bx * bx + by * by + bz * bz) || 1);
	const tx = ax * al + bx * bl;
	const ty = ay * al + by * bl;
	const tz = az * al + bz * bl;
	const rx = x - (space.x[j]! + (space.x[j + 1]! - space.x[j]!) * t);
	const ry = y - (space.y[j]! + (space.y[j + 1]! - space.y[j]!) * t);
	const rz = z - (space.z[j]! + (space.z[j + 1]! - space.z[j]!) * t);
	const tangent = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
	const up = x * (ty * rz - tz * ry) + y * (tz * rx - tx * rz) + z * (tx * ry - ty * rx);
	return up / (tangent * RADIUS_KM);
}

// --- The elevation ----------------------------------------------------------

const point = [0, 0, 0];

/**
 * The elevation at (x, y), in metres, from the skeleton and the terrain there:
 * `target` is the elevation the ranges rise to, `base` the uplands' below them.
 */
export function skeletonElevation(
	prepared: PreparedSkeleton,
	x: number,
	y: number,
	target: number,
	base: number,
	tributaries?: ArrayLike<number>,
	fine = 0,
	floor?: SkeletonFloor
): number {
	const kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	sphere(x, y, point);
	const high = highGround(prepared, x, y, kx, target, base, fine);
	const h = carve(prepared, x, y, kx, high, tributaries, floor !== undefined);
	if (floor) {
		floor.blend = lastBlend;
		floor.bed = lastBed;
		floor.channel = lastChannel;
	}
	return h;
}

/** Where a place lies in the stored valleys: see `skeletonElevation`. */
export interface SkeletonFloor {
	/** 0 on a stored valley's floor, rising to 1 at the top of its walls and beyond. */
	blend: number;
	/** That valley's bed there, m; -Infinity beyond every valley's walls. */
	bed: number;
	/** How deep that valley's inner channel is cut into its bed there, m. */
	channel: number;
}

/**
 * Finer octaves of the high ground's texture, beyond the lab's three: each
 * twice the frequency and this share of the weight of the one before, so
 * each adds less slope.
 */
const FINE_GAIN = 0.4;
const FINE_OCTAVES = 6;

/** What finishing erosion needs of one place: see `finishingSource`. */
export interface FinishingCell {
	/** The skeleton's elevation with both generations of finer tributaries, m. */
	elevation: number;
	/** 0 on a stored valley's floor, rising to 1 at the top of its walls and beyond. */
	blend: number;
	/** The lab's uplift for one erosion pass, m: most near ridges, none on floors. */
	uplift: number;
}

/** The lab's crest stands this far above its trunk's mouth, in its units. */
const LAB_CREST = 0.303;

/**
 * The ground finishing erosion wears at (x, y), with what holds it: the
 * skeleton's elevation with both generations of finer tributaries, how far
 * up the stored valleys' walls it lies, and the lab's uplift there, scaled
 * from the lab's crest to the range's relief.
 */
export function finishingSource(
	prepared: PreparedSkeleton,
	x: number,
	y: number,
	target: number,
	base: number,
	out: FinishingCell
): void {
	const kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	sphere(x, y, point);
	const high = highGround(prepared, x, y, kx, target, base);
	const ridge2 = lastRidge2;
	const { labKm, seedWord } = prepared;
	const near = (0.83 + 0.17 * noiseAt(point, 6 / labKm, seedWord + 416)) / LAB_CREST;
	out.elevation = carve(prepared, x, y, kx, high, BOTH_GENERATIONS, true);
	out.blend = lastBlend;
	out.uplift =
		lastBlend *
		(0.001 + 0.0035 * Math.exp(-ridge2 / (labKm * labKm) / 0.008)) *
		near *
		Math.max(0, target - base);
}

/** Finishing erosion wears the ground the first two generations of tributaries leave. */
const BOTH_GENERATIONS = [1, 1];

/** The squared distance to the nearest ridge, km², at the last `highGround`. */
let lastRidge2 = Infinity;
/** The lowest share of the way up any stored valley's walls, at the last `carve`, that valley's bed and its channel. */
let lastBlend = 1;
let lastBed = -Infinity;
let lastChannel = 0;
/** The share of the way up its walls, its bed and its channel's depth, at the last `valleyValue`. */
let lastShare = 1;
let lastValleyBed = -Infinity;
let lastValleyChannel = 0;

/** The high ground at (x, y), before any valley carves it; `point` is set to (x, y). */
function highGround(
	prepared: PreparedSkeleton,
	x: number,
	y: number,
	kx: number,
	target: number,
	base: number,
	fine = 0
): number {
	const { variation, seedWord, labKm } = prepared;

	// The high ground: the crests near ridges, a share of them far away.
	const ridge = prepared.ridges.space
		? nearestRidgeInSpace(
				prepared,
				point[0]! * POINT_TO_PLACE,
				point[1]! * POINT_TO_PLACE,
				point[2]! * POINT_TO_PLACE
			)
		: nearestRidge(prepared, x, y, kx);
	lastRidge2 = ridge.distance2;
	const spread = RIDGE_SPREAD * labKm * labKm;
	const crest = 1 + variation * 0.48 * noiseAt(point, 8 / labKm, seedWord + 179);
	const breadth = 1 + variation * 0.42 * noiseAt(point, 5 / labKm, seedWord + 311);
	let crestZ = target;
	let near = 0;
	if (ridge.distance2 < Infinity) {
		// Both fade to nothing by the farthest a ridge is looked for.
		const reach = RIDGE_REACH * labKm;
		const fade = 1 - smoothstep(0.6 * reach, reach, Math.sqrt(ridge.distance2));
		near = fade * Math.exp(-ridge.distance2 / (spread * breadth));
		crestZ =
			target + (ridge.z - target) * fade * Math.exp(-ridge.distance2 / (4 * spread * breadth));
	}
	let texture =
		0.113 * noiseAt(point, 7 / labKm, seedWord) +
		0.05 * noiseAt(point, 19 / labKm, seedWord) +
		0.017 * noiseAt(point, 56 / labKm, seedWord);
	// Finer octaves, octave k by the share ease((fine - k) / 2).
	let weight = 0.017;
	for (let k = 1; k <= FINE_OCTAVES && fine > k; k++) {
		weight *= FINE_GAIN;
		const c = Math.min(1, (fine - k) / 2);
		texture += c * c * (3 - 2 * c) * weight * noiseAt(point, (56 << k) / labKm, seedWord + 997 * k);
	}
	const relief = Math.max(0, crestZ - base);
	// Never above the crest: the peaks are the ridges'.
	return base + relief * belowCrest(HIGH_SHARE + (1 - HIGH_SHARE) * crest * near + texture);
}

/**
 * A share of the crest's relief, eased below 1 from CREST_KNEE on: a hard
 * cap would leave flat tops where the crests and their noise add up.
 */
function belowCrest(share: number): number {
	if (share <= CREST_KNEE) return share;
	return CREST_KNEE + (1 - CREST_KNEE) * Math.tanh((share - CREST_KNEE) / (1 - CREST_KNEE));
}

/**
 * The high ground at (x, y) carved by every valley that reaches it: the
 * lowest wins. Finer tributaries carve it too, generation g + 1 by the
 * share `tributaries[g]`. Where the place lies in the
 * stored valleys, `lastBlend`, `lastBed` and `lastChannel`, is only kept with `needBlend`:
 * without it, valleys that cannot lower the ground are passed over even
 * when they would lower the blend.
 */
function carve(
	prepared: PreparedSkeleton,
	x: number,
	y: number,
	kx: number,
	high: number,
	tributaries: ArrayLike<number> | undefined,
	needBlend = false
): number {
	const lines = prepared.valleys;
	lastBlend = 1;
	lastBed = -Infinity;
	lastChannel = 0;
	// On a cube-sphere, the query's place.
	const { space } = lines;
	const sx0 = point[0]! * POINT_TO_PLACE;
	const sy0 = point[1]! * POINT_TO_PLACE;
	const sz0 = point[2]! * POINT_TO_PLACE;
	const bucket = space
		? faceBucket((lines.index as FaceIndex).size, sx0, sy0, sz0)
		: bucketAt(lines.index as BucketIndex, x, y);
	if (bucket < 0) return high;
	const scratch = prepared.scratch;
	const query = ++scratch.query;
	let touched = 0;
	const { spans, index } = lines;
	const lx = lines.x;
	const ly = lines.y;
	// First the spans within reach, listed by valley, with the nearest any
	// of each valley's spans can be and where along it they lie.
	let candidates = 0;
	const boxes = index.itemBoxes;
	const globe = prepared.globe;
	for (let k = index.starts[bucket]!; k < index.starts[bucket + 1]!; k++) {
		const at = k * ITEM_FIELDS;
		const reach = boxes[at + 4]!;
		let box: number;
		if (space) {
			box = ballDistance2(boxes, at, reach, sx0, sy0, sz0);
		} else {
			const minX = boxes[at]!;
			const maxX = boxes[at + 1]!;
			const qx = globe ? frameOf(minX, maxX, x) : x;
			const ex = Math.max(0, minX - qx, qx - maxX) * kx;
			const ey = Math.max(0, boxes[at + 2]! - y, y - boxes[at + 3]!) * KM_PER_DEGREE;
			box = ex * ex + ey * ey;
		}
		if (box > reach * reach) continue;
		const s = index.items[k]!;
		const c = spans.curve[s]!;
		if (scratch.stamp[c] !== query) {
			scratch.stamp[c] = query;
			scratch.bestD2[c] = Infinity;
			scratch.touched[touched++] = c;
			scratch.firstCandidate[c] = -1;
			scratch.headCandidate[c] = candidates;
			scratch.tailCandidate[c] = -1;
			scratch.nearBox[c] = box;
			scratch.lowSpan[c] = s;
			scratch.highSpan[c] = s;
		} else {
			if (box < scratch.nearBox[c]!) scratch.nearBox[c] = box;
			if (s < scratch.lowSpan[c]!) scratch.lowSpan[c] = s;
			if (s > scratch.highSpan[c]!) scratch.highSpan[c] = s;
		}
		scratch.nextCandidate[candidates] = scratch.firstCandidate[c]!;
		scratch.firstCandidate[c] = candidates;
		if (scratch.tailCandidate[c]! >= 0)
			scratch.laterCandidate[scratch.tailCandidate[c]!] = candidates;
		scratch.tailCandidate[c] = candidates;
		scratch.laterCandidate[candidates] = -1;
		scratch.candidates[candidates] = s;
		scratch.candidateBox[candidates++] = box;
	}
	if (touched === 0) return high;

	const { seedWord } = prepared;
	const roughness = 1 + 0.22 * noiseAt(point, 15 / LAB_KM, seedWord);
	const sideNoise = noiseAt(point, 5 / LAB_KM, seedWord + 101);
	const floorNoise = noiseAt(point, 42 / LAB_KM, seedWord + 763);

	// The valleys whose walls may reach the query, nearest first: the lowest
	// ground is most often theirs, and the others can then be passed over
	// when a bound on their cross-section shows they cannot lower it.
	const order = scratch.order;
	let count = 0;
	for (let k = 0; k < touched; k++) {
		const c = scratch.touched[k]!;
		// Beyond its walls anywhere, the valley leaves the high ground as it is.
		if (Math.sqrt(scratch.nearBox[c]!) > prepared.valleyWalls[c]! + BOUND_MARGIN_KM) continue;
		const d2 = scratch.nearBox[c]!;
		let m = count++;
		while (m > 0 && scratch.nearBox[scratch.touched[order[m - 1]!]!]! > d2) {
			order[m] = order[m - 1]!;
			m--;
		}
		order[m] = k;
	}
	const bounds = lines.spanBounds!;
	const rise = FLOOR_RISE + FLOOR_NOISE * floorNoise;
	const sideWidening = 1 + 0.21 * Math.abs(sideNoise);
	let h = high;
	// Which valley the blend and bed come from: on a tie, the first touched,
	// whatever order they are looked at in.
	let blendFrom = touched;
	for (let m = 0; m < count; m++) {
		const k = order[m]!;
		const c = scratch.touched[k]!;
		// First with the nearest any of its spans can be, over all of them,
		// unless they are too many to be worth it.
		if (
			scratch.highSpan[c]! - scratch.lowSpan[c]! <= WIDEST_FIRST_BOUND &&
			cannotLower(
				prepared,
				bounds,
				c,
				scratch.lowSpan[c]!,
				scratch.highSpan[c]!,
				Math.sqrt(scratch.nearBox[c]!),
				high,
				h,
				roughness,
				rise,
				sideWidening,
				needBlend ? lastBlend : -Infinity
			)
		) {
			continue;
		}
		// The nearest point of the valley: first a bound it cannot exceed, the
		// nearest of its spans' end samples, then the segments of the spans
		// that may hold something nearer than found so far.
		let bound = Infinity;
		for (let q = scratch.headCandidate[c]!; q >= 0; q = scratch.laterCandidate[q]!) {
			const s = scratch.candidates[q]!;
			const j = spans.first[s]!;
			const l = spans.last[s]!;
			if (space) {
				bound = Math.min(
					bound,
					sampleDistance2(space, j, sx0, sy0, sz0),
					sampleDistance2(space, l, sx0, sy0, sz0)
				);
				continue;
			}
			const qx = frameX(prepared, spans, s, x);
			const dx = (lx[j]! - qx) * kx;
			const dy = (ly[j]! - y) * KM_PER_DEGREE;
			const ex2 = (lx[l]! - qx) * kx;
			const ey2 = (ly[l]! - y) * KM_PER_DEGREE;
			const sampled = Math.min(dx * dx + dy * dy, ex2 * ex2 + ey2 * ey2);
			if (sampled < bound) bound = sampled;
		}
		for (let q = scratch.headCandidate[c]!; q >= 0; q = scratch.laterCandidate[q]!) {
			const s = scratch.candidates[q]!;
			const box = scratch.candidateBox[q]!;
			if (box > bound || box >= scratch.bestD2[c]!) continue;
			if (space) {
				for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
					const d2 = segmentDistance2(space, j, sx0, sy0, sz0);
					if (d2 < scratch.bestD2[c]!) {
						scratch.bestD2[c] = d2;
						scratch.bestSegment[c] = j;
						scratch.bestT[c] = spaceT;
					}
				}
				continue;
			}
			const qx = frameX(prepared, spans, s, x);
			for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
				const ax = (lx[j]! - qx) * kx;
				const ay = (ly[j]! - y) * KM_PER_DEGREE;
				const bx = (lx[j + 1]! - qx) * kx;
				const by = (ly[j + 1]! - y) * KM_PER_DEGREE;
				const sx = bx - ax;
				const sy = by - ay;
				const length2 = sx * sx + sy * sy;
				let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
				t = t < 0 ? 0 : t > 1 ? 1 : t;
				const px = ax + t * sx;
				const py = ay + t * sy;
				const d2 = px * px + py * py;
				if (d2 < scratch.bestD2[c]!) {
					scratch.bestD2[c] = d2;
					scratch.bestSegment[c] = j;
					scratch.bestT[c] = t;
					scratch.bestQx[c] = qx;
				}
			}
		}
		const d = Math.sqrt(scratch.bestD2[c]!);
		if (d > prepared.valleyWalls[c]! + BOUND_MARGIN_KM) continue;
		const walls = d <= prepared.valleyWalls[c]!;
		const span = PLACE_EASE * d + PLACE_EASE_MIN_KM;
		const limit = d + span;
		const limit2 = limit * limit;
		if (walls) {
			// Where along the valley the query's place can lie: between the
			// first and last of its spans near enough to count.
			let firstSpan = spans.count;
			let lastSpan = -1;
			for (let q = scratch.firstCandidate[c]!; q >= 0; q = scratch.nextCandidate[q]!) {
				if (scratch.candidateBox[q]! > limit2) continue;
				const s = scratch.candidates[q]!;
				if (s < firstSpan) firstSpan = s;
				if (s > lastSpan) lastSpan = s;
			}
			if (
				lastSpan >= 0 &&
				cannotLower(
					prepared,
					bounds,
					c,
					firstSpan,
					lastSpan,
					d,
					high,
					h,
					roughness,
					rise,
					sideWidening,
					needBlend ? lastBlend : -Infinity
				)
			) {
				continue;
			}
			// Where along the valley the query lies, eased between the
			// stretches nearest it: on the inside of a bend, the nearest point jumps.
			let weights = 0;
			let place = 0;
			for (let q = scratch.firstCandidate[c]!; q >= 0; q = scratch.nextCandidate[q]!) {
				if (scratch.candidateBox[q]! > limit2) continue;
				const s = scratch.candidates[q]!;
				const reach = spans.reach[s]!;
				const reach2 = reach * reach;
				if (space) {
					for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
						const d2 = segmentDistance2(space, j, sx0, sy0, sz0);
						if (d2 > limit2 || d2 >= reach2) continue;
						const dj = Math.sqrt(d2);
						let weight = easeWeight(dj, d, span);
						if (dj > 0.8 * reach) weight *= 1 - smoothstep(0.8 * reach, reach, dj);
						weights += weight;
						place += weight * (j + spaceT);
					}
					continue;
				}
				const qx = frameX(prepared, spans, s, x);
				for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
					const ax = (lx[j]! - qx) * kx;
					const ay = (ly[j]! - y) * KM_PER_DEGREE;
					const sx = (lx[j + 1]! - qx) * kx - ax;
					const sy = (ly[j + 1]! - y) * KM_PER_DEGREE - ay;
					const length2 = sx * sx + sy * sy;
					let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
					t = t < 0 ? 0 : t > 1 ? 1 : t;
					const px = ax + t * sx;
					const py = ay + t * sy;
					const d2 = px * px + py * py;
					if (d2 > limit2 || d2 >= reach2) continue;
					const dj = Math.sqrt(d2);
					let weight = easeWeight(dj, d, span);
					// Fading out by its reach, where the index stops holding it.
					if (dj > 0.8 * reach) weight *= 1 - smoothstep(0.8 * reach, reach, dj);
					weights += weight;
					place += weight * (j + t);
				}
			}
			if (weights > 0) {
				const at = place / weights;
				const j = Math.min(Math.floor(at), lines.curveFirst[c + 1]! - 2);
				scratch.bestSegment[c] = j;
				scratch.bestT[c] = Math.min(1, at - j);
			}
		}
		const first = lines.curveFirst[c]!;
		const last = lines.curveFirst[c + 1]! - 1;
		const segment = scratch.bestSegment[c]!;
		const t = scratch.bestT[c]!;
		const value = valleyValue(
			prepared,
			lines,
			segment,
			t,
			space
				? lateralInSpace(space, first, last, segment, t, sx0, sy0, sz0)
				: lateralOnMap(lines, first, last, segment, t, scratch.bestQx[c]!, y, kx),
			d,
			prepared.valleyOrder[c]!,
			prepared.valleyBasin[c]!,
			prepared.valleySalt[c]!,
			high,
			roughness,
			sideNoise,
			floorNoise
		);
		if (value < h) h = value;
		if (lastShare < lastBlend || (lastShare === lastBlend && lastShare < 1 && k < blendFrom)) {
			lastBlend = lastShare;
			lastBed = lastValleyBed;
			lastChannel = lastValleyChannel;
			blendFrom = k;
		}
	}
	const depth = tributaryDepth(tributaries);
	if (depth > 0 && prepared.terrain && candidates > 0) {
		// Growing tributaries evaluates elevations of its own.
		const blend = lastBlend;
		const bed = lastBed;
		const channel = lastChannel;
		h = carveTributaries(
			prepared,
			x,
			y,
			kx,
			h,
			candidates,
			tributaries!,
			depth,
			roughness,
			sideNoise,
			floorNoise
		);
		lastBlend = blend;
		lastBed = bed;
		lastChannel = channel;
	}
	return h;
}

/** Slack for rounding in the bounds that pass valleys over, so answers stay exact. */
const BOUND_MARGIN_KM = 1e-9;
const BOUND_MARGIN_M = 1e-3;
const BOUND_MARGIN_SHARE = 1e-9;
/** Spans a valley's candidates may stretch over for the first, rough bound to be tried. */
const WIDEST_FIRST_BOUND = 12;

/** The share of the way up its walls a place can be at least, at the last `lowestCut`. */
let boundShare = 0;

/**
 * A lower bound on what a valley's cross-section leaves of the ground
 * `high` at a place `d` km from it, wherever its place lies among samples
 * whose bounds start at `bounds[at]`, then `count` more: from their lowest
 * bed, widest floor and walls, steepest flank and the gullies' deepest bite,
 * whatever the noise. Infinity beyond its walls everywhere, where it leaves
 * the ground as it is. With `below` finite, a bound from the bed alone when
 * that already stands above `below`, the share then left at 0.
 */
function lowestCut(
	bounds: Float32Array,
	at: number,
	count: number,
	basin: number,
	trunk: number,
	d: number,
	high: number,
	below: number,
	roughness: number,
	rise: number,
	sideWidening: number
): number {
	let minZ = Infinity;
	let maxZ = -Infinity;
	let floor = 0;
	let wall = 0;
	let head = -Infinity;
	let glacial = -Infinity;
	for (let b = at, end = at + count * BOUND_FIELDS; b < end; b += BOUND_FIELDS) {
		const lo = bounds[b + BOUND_MIN_Z]!;
		const hi = bounds[b + BOUND_MAX_Z]!;
		const f = bounds[b + BOUND_FLOOR]!;
		const wl = bounds[b + BOUND_WALL]!;
		const hd = bounds[b + BOUND_HEAD]!;
		const g = bounds[b + BOUND_GLACIAL]!;
		if (lo < minZ) minZ = lo;
		if (hi > maxZ) maxZ = hi;
		if (f > floor) floor = f;
		if (wl > wall) wall = wl;
		if (hd > head) head = hd;
		if (g > glacial) glacial = g;
	}
	const w = floor * roughness;
	const across = Math.max(0, (d - w) / (wall * sideWidening));
	boundShare = 0;
	// Beyond its walls: the high ground as it is.
	if (across > 1 + BOUND_MARGIN_SHARE) {
		boundShare = Infinity;
		return Infinity;
	}
	if (across >= 1) return -Infinity;
	// The bed at its lowest, the channel at its deepest: the ground lies
	// between it and the high ground.
	const edge = Math.min(1, d / w);
	const low = minZ + rise * edge - CHANNEL_DEPTH * (1 - edge);
	if (low > below) return Math.min(low, high);
	// The flank at its steepest, and the spurs between gullies at their lowest.
	const shape = 0.63 + 0.65 * basin + 0.18 * head;
	const open = 1 - across;
	const flank =
		(1 - open ** (FLANK_POWER + (2 - FLANK_POWER) * glacial)) **
		(shape + (0.7 - shape) * trunk + GLACIAL_EXPONENT * glacial);
	const share = flank * (1 - 0.52 * open ** 0.7);
	boundShare = share;
	// And the bed at its highest.
	const top = maxZ + Math.max(0, rise);
	return Math.min(low + share * (high - low), top + share * (high - top));
}

/**
 * Whether valley `c`, its place on the query somewhere along spans
 * `firstSpan` to `lastSpan`, `d` km away, can neither lower the ground below
 * `h` nor take the blend below `blend` (-Infinity: no blend wanted).
 */
function cannotLower(
	prepared: PreparedSkeleton,
	bounds: SpanBounds,
	c: number,
	firstSpan: number,
	lastSpan: number,
	d: number,
	high: number,
	h: number,
	roughness: number,
	rise: number,
	sideWidening: number,
	blend: number
): boolean {
	const lowest = lowestCut(
		bounds,
		firstSpan * BOUND_FIELDS,
		lastSpan - firstSpan + 1,
		prepared.valleyBasin[c]!,
		trunkness(prepared.valleyOrder[c]!),
		d,
		high,
		blend === -Infinity ? h + BOUND_MARGIN_M : Infinity,
		roughness,
		rise,
		sideWidening
	);
	return (
		lowest > h + BOUND_MARGIN_M && (blend === -Infinity || boundShare > blend + BOUND_MARGIN_SHARE)
	);
}

/** A valley's samples: what its cross-section is read from. */
interface ValleyLines {
	x: Float64Array;
	y: Float64Array;
	z: Float32Array;
	along: Float32Array;
	head?: Float32Array;
	floor?: Float32Array;
	wall?: Float32Array;
	glacial?: Float32Array;
}

/**
 * How far to the left of a curve a query lies, km: its place is `t` along
 * segment `j` of samples `first` to `last`.
 */
function lateralOnMap(
	lines: ValleyLines,
	first: number,
	last: number,
	j: number,
	t: number,
	qx: number,
	y: number,
	kx: number
): number {
	const lx = lines.x;
	const ly = lines.y;
	// The direction there, turning smoothly through each sample: the
	// directions at both ends of the segment, eased between.
	const a0 = j > first ? j - 1 : j;
	const b1 = j + 2 <= last ? j + 2 : j + 1;
	let ax = (lx[j + 1]! - lx[a0]!) * kx;
	let ay = (ly[j + 1]! - ly[a0]!) * KM_PER_DEGREE;
	let bx = (lx[b1]! - lx[j]!) * kx;
	let by = (ly[b1]! - ly[j]!) * KM_PER_DEGREE;
	const al = Math.sqrt(ax * ax + ay * ay) || 1;
	const bl = Math.sqrt(bx * bx + by * by) || 1;
	ax /= al;
	ay /= al;
	bx /= bl;
	by /= bl;
	const tx = ax + (bx - ax) * t;
	const ty = ay + (by - ay) * t;
	// The query relative to its place: how far to which side it is.
	const rx = (qx - (lx[j]! + (lx[j + 1]! - lx[j]!) * t)) * kx;
	const ry = (y - (ly[j]! + (ly[j + 1]! - ly[j]!) * t)) * KM_PER_DEGREE;
	const tangent = Math.sqrt(tx * tx + ty * ty) || 1;
	return (tx * ry - ty * rx) / tangent;
}

/**
 * The high ground carved by one valley at a query `d` km from it and
 * `lateral` km to its left, whose place is `t` along segment `j`: the lab's
 * cross-section. Beyond its walls, the high ground itself.
 */
function valleyValue(
	prepared: PreparedSkeleton,
	lines: ValleyLines,
	j: number,
	t: number,
	lateral: number,
	d: number,
	order: number,
	basin: number,
	salt: number,
	high: number,
	roughness: number,
	sideNoise: number,
	floorNoise: number
): number {
	const w = interpolate(lines.floor!, j, t) * roughness;
	// The side, eased from one wall to the other across the floor, so that
	// beyond a valley's ends, where the sides meet, nothing jumps.
	let side = Math.max(-1, Math.min(1, lateral / Math.max(w, 0.2)));
	side = side * (1.5 - 0.5 * side * side);
	const wallWidth = interpolate(lines.wall!, j, t) * (1 + side * 0.21 * sideNoise);
	const across = Math.max(0, (d - w) / wallWidth);
	lastShare = 1;
	if (across >= 1) return high;
	const bed0 = interpolate(lines.z, j, t);
	const along = interpolate(lines.along, j, t) / LAB_KM;
	const up = interpolate(lines.head!, j, t);
	const ice = interpolate(lines.glacial!, j, t);
	// Each wall has gullies of its own, offset and warped uphill, for
	// sweeping, unequal interfluves.
	const phase = along * 18 + (side * d * 6) / LAB_KM + 1.4 * sidedNoise(salt, side, 7 / LAB_KM, 0);
	const wave = Math.abs(Math.sin(Math.PI * phase));
	const tributary = Math.abs(
		Math.sin(Math.PI * (phase * 1.83 + 0.8 * sidedNoise(salt, side, 12 / LAB_KM, 81)))
	);
	const spur = 0.48 + 0.4 * wave ** 0.75 + 0.12 * tributary;
	const trunk = trunkness(order);
	const exponent =
		0.63 + 0.65 * basin + 0.18 * up + (0.7 - (0.63 + 0.65 * basin + 0.18 * up)) * trunk;
	const flank =
		(1 - (1 - across) ** (FLANK_POWER + (2 - FLANK_POWER) * ice)) **
		(exponent + GLACIAL_EXPONENT * ice);
	const f = flank * (1 - (1 - spur) * (1 - across) ** 0.7);
	const floorEdge = Math.min(1, d / w);
	const innerOffset = 0.38 * w * valueNoise2(along * 26, 2, prepared.seedWord + salt * 51);
	const channel = (lateral - innerOffset) / (0.0015 * LAB_KM + 0.11 * w);
	const cut = CHANNEL_DEPTH * Math.exp(-channel * channel) * (1 - floorEdge);
	const bed = bed0 + FLOOR_RISE * floorEdge + FLOOR_NOISE * floorNoise * floorEdge - cut;
	lastShare = f;
	lastValleyBed = bed;
	lastValleyChannel = cut;
	return bed + f * (high - bed);
}

/** Noise of a valley's wall: each side its own, eased between them across the floor. */
function sidedNoise(salt: number, side: number, frequency: number, offset: number): number {
	const right = noiseAt(point, frequency, salt + 431 + offset);
	if (side >= 1) return right;
	const left = noiseAt(point, frequency, salt - 431 + offset);
	if (side <= -1) return left;
	return left + (right - left) * (0.5 + 0.5 * side);
}

/** The query's longitude in the frame of a span's unwrapped samples. */
function frameX(prepared: PreparedSkeleton, spans: Spans, s: number, x: number): number {
	if (!prepared.globe) return x;
	return frameOf(spans.minX[s]!, spans.maxX[s]!, x);
}

/** The longitude `x` in the frame of samples spanning `minX` to `maxX`. */
function frameOf(minX: number, maxX: number, x: number): number {
	const middle = (minX + maxX) / 2;
	const dx = x - middle;
	return middle + dx - 360 * Math.round(dx / 360);
}

const ridgeResult = { distance2: Infinity, z: 0, dx: 0, dy: 0 };
/** The nearest point of the ridges at the last `nearestRidgeInSpace`, where there is one. */
const ridgePlace: Place = [0, 0, 0];

/** `nearestRidge` from a place in space: its `ridgePlace` tells which way the ridge lies. */
function nearestRidgeInSpace(
	prepared: PreparedSkeleton,
	x: number,
	y: number,
	z: number
): typeof ridgeResult {
	ridgeResult.distance2 = Infinity;
	ridgeResult.z = 0;
	const lines = prepared.ridges;
	const space = lines.space!;
	const { spans } = lines;
	const index = lines.index as FaceIndex;
	const scratch = prepared.scratch;
	const bucket = faceBucket(index.size, x, y, z);
	let bound = Infinity;
	let candidates = 0;
	const boxes = index.itemBoxes;
	for (let k = index.starts[bucket]!; k < index.starts[bucket + 1]!; k++) {
		const at = k * ITEM_FIELDS;
		const reach = boxes[at + 4]!;
		const box = ballDistance2(boxes, at, reach, x, y, z);
		if (box > reach * reach) continue;
		const s = index.items[k]!;
		bound = Math.min(
			bound,
			sampleDistance2(space, spans.first[s]!, x, y, z),
			sampleDistance2(space, spans.last[s]!, x, y, z)
		);
		scratch.candidates[candidates] = s;
		scratch.candidateBox[candidates++] = box;
	}
	let best = Infinity;
	let bestJ = -1;
	let bestT = 0;
	for (let k = 0; k < candidates; k++) {
		if (scratch.candidateBox[k]! > bound || scratch.candidateBox[k]! >= best) continue;
		const s = scratch.candidates[k]!;
		const reach = spans.reach[s]!;
		for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
			const d2 = segmentDistance2(space, j, x, y, z);
			if (d2 < best && d2 <= reach * reach) {
				best = d2;
				bestJ = j;
				bestT = spaceT;
			}
		}
	}
	if (bestJ < 0) return ridgeResult;
	ridgeResult.distance2 = best;
	ridgePlace[0] = space.x[bestJ]! + (space.x[bestJ + 1]! - space.x[bestJ]!) * bestT;
	ridgePlace[1] = space.y[bestJ]! + (space.y[bestJ + 1]! - space.y[bestJ]!) * bestT;
	ridgePlace[2] = space.z[bestJ]! + (space.z[bestJ + 1]! - space.z[bestJ]!) * bestT;
	// The crest's height, eased as on the map.
	const d = Math.sqrt(best);
	const span = PLACE_EASE * d + PLACE_EASE_MIN_KM;
	const limit = d + span;
	let weights = 0;
	let height = 0;
	for (let k = 0; k < candidates; k++) {
		if (scratch.candidateBox[k]! > limit * limit) continue;
		const s = scratch.candidates[k]!;
		const reach = spans.reach[s]!;
		for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
			const d2 = segmentDistance2(space, j, x, y, z);
			if (d2 > limit * limit || d2 >= reach * reach) continue;
			const dj = Math.sqrt(d2);
			const weight = easeWeight(dj, d, span) * (1 - smoothstep(0.8 * reach, reach, dj));
			weights += weight;
			height += weight * (lines.z[j]! + (lines.z[j + 1]! - lines.z[j]!) * spaceT);
		}
	}
	if (weights > 0) ridgeResult.z = height / weights;
	else ridgeResult.distance2 = Infinity;
	return ridgeResult;
}

function nearestRidge(
	prepared: PreparedSkeleton,
	x: number,
	y: number,
	kx: number
): { distance2: number; z: number; dx: number; dy: number } {
	ridgeResult.distance2 = Infinity;
	ridgeResult.z = 0;
	const lines = prepared.ridges;
	const bucket = bucketAt(lines.index as BucketIndex, x, y);
	if (bucket < 0) return ridgeResult;
	const { spans, index } = lines;
	const scratch = prepared.scratch;
	// A bound from the spans' first samples, then segments only where it may be beaten.
	let bound = Infinity;
	let candidates = 0;
	const boxes = index.itemBoxes;
	const globe = prepared.globe;
	for (let k = index.starts[bucket]!; k < index.starts[bucket + 1]!; k++) {
		const at = k * ITEM_FIELDS;
		const minX = boxes[at]!;
		const maxX = boxes[at + 1]!;
		const qx = globe ? frameOf(minX, maxX, x) : x;
		const ex = Math.max(0, minX - qx, qx - maxX) * kx;
		const ey = Math.max(0, boxes[at + 2]! - y, y - boxes[at + 3]!) * KM_PER_DEGREE;
		const box = ex * ex + ey * ey;
		const reach = boxes[at + 4]!;
		if (box > reach * reach) continue;
		const s = index.items[k]!;
		const j = spans.first[s]!;
		const l = spans.last[s]!;
		const dx = (lines.x[j]! - qx) * kx;
		const dy = (lines.y[j]! - y) * KM_PER_DEGREE;
		const ex2 = (lines.x[l]! - qx) * kx;
		const ey2 = (lines.y[l]! - y) * KM_PER_DEGREE;
		bound = Math.min(bound, dx * dx + dy * dy, ex2 * ex2 + ey2 * ey2);
		scratch.candidates[candidates] = s;
		scratch.candidateBox[candidates++] = box;
	}
	let best = Infinity;
	for (let k = 0; k < candidates; k++) {
		if (scratch.candidateBox[k]! > bound || scratch.candidateBox[k]! >= best) continue;
		const s = scratch.candidates[k]!;
		const qx = frameX(prepared, spans, s, x);
		const reach = spans.reach[s]!;
		for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
			const ax = (lines.x[j]! - qx) * kx;
			const ay = (lines.y[j]! - y) * KM_PER_DEGREE;
			const sx = (lines.x[j + 1]! - qx) * kx - ax;
			const sy = (lines.y[j + 1]! - y) * KM_PER_DEGREE - ay;
			const length2 = sx * sx + sy * sy;
			let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
			t = t < 0 ? 0 : t > 1 ? 1 : t;
			const px = ax + t * sx;
			const py = ay + t * sy;
			const d2 = px * px + py * py;
			if (d2 < best && d2 <= reach * reach) {
				best = d2;
				ridgeResult.distance2 = d2;
				// From the query to the ridge, km.
				ridgeResult.dx = px;
				ridgeResult.dy = py;
			}
		}
	}
	if (best === Infinity) return ridgeResult;
	// The crest's height, eased between the stretches of ridge nearest the
	// query: where two are about as near, the nearest one switches.
	const d = Math.sqrt(best);
	const span = PLACE_EASE * d + PLACE_EASE_MIN_KM;
	const limit = d + span;
	let weights = 0;
	let z = 0;
	for (let k = 0; k < candidates; k++) {
		if (scratch.candidateBox[k]! > limit * limit) continue;
		const s = scratch.candidates[k]!;
		const qx = frameX(prepared, spans, s, x);
		const reach = spans.reach[s]!;
		for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
			const ax = (lines.x[j]! - qx) * kx;
			const ay = (lines.y[j]! - y) * KM_PER_DEGREE;
			const sx = (lines.x[j + 1]! - qx) * kx - ax;
			const sy = (lines.y[j + 1]! - y) * KM_PER_DEGREE - ay;
			const length2 = sx * sx + sy * sy;
			let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
			t = t < 0 ? 0 : t > 1 ? 1 : t;
			const px = ax + t * sx;
			const py = ay + t * sy;
			const d2 = px * px + py * py;
			if (d2 > limit * limit || d2 >= reach * reach) continue;
			const dj = Math.sqrt(d2);
			// Fading out by its reach, where the index stops holding it.
			const weight = easeWeight(dj, d, span) * (1 - smoothstep(0.8 * reach, reach, dj));
			weights += weight;
			z += weight * (lines.z[j]! + (lines.z[j + 1]! - lines.z[j]!) * t);
		}
	}
	if (weights > 0) ridgeResult.z = z / weights;
	else ridgeResult.distance2 = Infinity;
	return ridgeResult;
}

// --- Finer tributaries ------------------------------------------------------

/** Finer tributaries join each bank of a valley once per this share of its wall width. */
const TRIBUTARY_SPACING = 0.5;
/** Their floors and walls, as shares of their parent's: a valley draining an eighth of its area. */
const TRIBUTARY_FLOOR = Math.pow(1 / 8, FLOOR_EXPONENT);
const TRIBUTARY_WALL = Math.pow(1 / 8, WALL_EXPONENT);
/** Their walls are at most this share of their length, so their heads stay below the ridge. */
const TRIBUTARY_WALL_LENGTH = 0.25;
/** They stop this share of their parent's wall short of a ridge... */
const TRIBUTARY_STOP = 0.15;
/** ...and go no further from their parent than its floor and this share of its wall. */
const TRIBUTARY_REACH = 0.85;
/** Steps a tributary grows by, at most. */
const TRIBUTARY_STEPS = 16;
/**
 * A tributary cuts into the ground by this share of the ground's height
 * above its parent's bed at its head, and by up to this share half way up:
 * none at its mouth, on its parent's bed.
 */
const TRIBUTARY_HEAD_DEPTH = 0.05;
const TRIBUTARY_DEPTH = 0.15;
/** The ground under a tributary is read at every this many of its samples, and at its head. */
const TRIBUTARY_GROUND_STRIDE = 3;
/**
 * No tributary where the ground at its head stands less than this (m)
 * above its parent's bed, or less than this many metres per km of its
 * length: a short one only needs to rise as steeply as a long one.
 */
const TRIBUTARY_MIN_RELIEF = 40;
const TRIBUTARY_MIN_RISE = 100;
/**
 * Generations from this one on are grown curve by curve, only where a
 * query falls within reach of the curve's family: a span's whole tree that
 * deep would cost far more than the ground anyone looks at.
 */
const LOCAL_FROM = 3;
let localFrom = LOCAL_FROM;

/**
 * For tests: grow every generation span by span, whole, instead of the
 * deeper ones curve by curve. The ground is the same either way.
 */
export function growWholeSpans(whole: boolean): void {
	localFrom = whole ? Infinity : LOCAL_FROM;
}

/** Tributary curves kept, at most, per thread: about 40,000 spans of two generations. */
const TRIBUTARY_CACHE = 500000;

/** The generations that carve with a share above 0: one past the last such. */
function tributaryDepth(shares: ArrayLike<number> | undefined): number {
	if (!shares) return 0;
	for (let g = shares.length; g > 0; g--) if (shares[g - 1]! > 0) return g;
	return 0;
}

/** The finer tributaries joining one span of a valley: its first `depth` generations. */
export interface Tributaries {
	count: number;
	/** Generations grown. */
	depth: number;
	/** Curve `q` holds samples `curveFirst[q]` to `curveFirst[q + 1] - 1`, from its mouth up. */
	curveFirst: Int32Array;
	/** Longitude and latitude; on a cube-sphere, positions on the span's own plane (`Plane`). */
	x: Float64Array;
	y: Float64Array;
	z: Float32Array;
	along: Float32Array;
	head: Float32Array;
	floor: Float32Array;
	wall: Float32Array;
	glacial: Float32Array;
	/** Per curve: generation (1 to `depth`), basin shape, salt, box and reach in km. */
	generation: Uint8Array;
	/** Per curve: the curve it joins, -1 for the first generation, which joins the span. */
	parent: Int32Array;
	basin: Float32Array;
	salt: Int32Array;
	minX: Float64Array;
	maxX: Float64Array;
	minY: Float64Array;
	maxY: Float64Array;
	reach: Float32Array;
	/** Per curve, what its cross-section is bounded by: see `SpanBounds`. */
	bounds: Float32Array;

	/**
	 * A grid over the curves' boxes widened by their reach: cell (i, j) of
	 * generation g lists its curves in `items` from `starts[b]` to
	 * `starts[b + 1]`, b = ((j * columns + i) * generations + g - 1). A
	 * place in no cell's list is beyond every curve's reach.
	 */
	grid: {
		generations: number;
		minX: number;
		minY: number;
		cellX: number;
		cellY: number;
		columns: number;
		rows: number;
		starts: Int32Array;
		items: Int32Array;
	};
}

/** Cells across a span's tributaries' grid, at most, each way. */
const TRIBUTARY_GRID = 8;

/** Per valley: the farthest its walls reach, with their roughness and side noise. */
function wallsOf(lines: Polylines): Float32Array {
	const out = new Float32Array(Math.max(0, lines.curveFirst.length - 1));
	for (let c = 0; c < out.length; c++) {
		let most = 0;
		for (let j = lines.curveFirst[c]!; j < lines.curveFirst[c + 1]!; j++) {
			most = Math.max(most, 1.22 * lines.floor![j]! + 1.21 * lines.wall![j]!);
		}
		out[c] = most;
	}
	return out;
}

/** Per valley sample: how many tributaries join each bank between the mouth and there. */
function mouthsAlong(lines: Polylines): Float32Array {
	const out = new Float32Array(lines.count);
	const wall = lines.wall!;
	for (let c = 0; c + 1 < lines.curveFirst.length; c++) {
		const first = lines.curveFirst[c]!;
		const last = lines.curveFirst[c + 1]! - 1;
		let n = 0;
		for (let j = first; j <= last; j++) {
			if (j > first) {
				const step = lines.along[j]! - lines.along[j - 1]!;
				n += (step * (1 / wall[j]! + 1 / wall[j - 1]!)) / (2 * TRIBUTARY_SPACING);
			}
			out[j] = n;
		}
	}
	return out;
}

/** A curve tributaries grow from: its samples `first` to `last`. */
interface Parent {
	lines: ValleyLines;
	first: number;
	last: number;
}

/** Curves gathered while growing one span's tributaries. */
interface Grown {
	x: number[];
	y: number[];
	z: number[];
	along: number[];
	head: number[];
	floor: number[];
	wall: number[];
	glacial: number[];
	curveFirst: number[];
	generation: number[];
	parent: number[];
	basin: number[];
	salt: number[];
	reach: number[];
}

const terrainAt = new Float64Array(2);

/**
 * The finer tributaries joining span `s` of a valley, at least `depth`
 * generations of them, grown on first use: a function of the skeleton and
 * the span alone, so every tile and thread sees the same ones. Each
 * generation grows from the one before alone, so a span grown to one depth
 * and then deepened holds the same curves as one grown that deep at once.
 */
export function tributariesOf(prepared: PreparedSkeleton, s: number, depth = 2): Tributaries {
	const cached = prepared.tributaries.get(s);
	if (cached && cached.depth >= depth) return cached;
	if (!cached && prepared.tributaryCurves >= TRIBUTARY_CACHE) {
		prepared.tributaries.clear();
		prepared.tributaryCurves = 0;
	}
	let set = cached ?? firstGeneration(prepared, s);
	while (set.depth < depth) set = nextGeneration(prepared, s, set);
	prepared.tributaryCurves += set.count - (cached?.count ?? 0);
	prepared.tributaries.set(s, set);
	return set;
}

/** No generation of finer tributaries is added that would bring their spacing below this, km. */
export const FINEST_SPACING_KM = 0.4;
/** Spans grown to measure the first generation's spacing; a quarter as many each generation on. */
const SPACING_SAMPLE = 256;
/** ...but never fewer than this. */
const SPACING_SAMPLE_MIN = 4;
/** Places the mountain ground's area is measured at, each way. */
const SPACING_AREA_GRID = 256;
/** Generations of finer tributaries, at most, whatever their spacing. */
export const MAX_GENERATIONS = 8;

/** What `generationSpacings` has measured so far. */
interface SpacingState {
	spacings: number[];
	/** Whether the last generation is known: the next would fall below the finest spacing. */
	complete: boolean;
	area: number;
	/** The stored valleys' length on the mountain ground, and with each generation, km. */
	total: number;
	length: number;
	onMountain: number[];
	/** Its own copy of the skeleton, whose cache the sample fills. */
	own: PreparedSkeleton;
}

/**
 * The spacing of the valleys on the mountain ground, km: its area divided
 * by the valleys' length. Entry 0 is the stored valleys', entry g theirs
 * with generations 1 to g of finer tributaries. Measured until entry
 * `generations` is known, or until the next generation would bring it
 * below `FINEST_SPACING_KM`: then the last entry is the last generation.
 * Mountain ground is where `share` is 1 and the ranges rise above the
 * uplands.
 *
 * The stored valleys are measured whole. Each generation's length is
 * measured as a share of the stored valleys' from a fixed sample of spans,
 * a quarter as many each generation on, since each holds four times as
 * many curves or more: so the answer is the same on every thread, whatever
 * was grown there before. What is measured is kept.
 */
export function generationSpacings(
	prepared: PreparedSkeleton,
	share: (x: number, y: number) => number,
	generations = MAX_GENERATIONS
): readonly number[] {
	const state = (prepared.spacing ??= spacingState(prepared, share));
	const lines = prepared.valleys;
	const spans = lines.spans;
	while (
		!state.complete &&
		state.spacings.length <= Math.min(generations, MAX_GENERATIONS) &&
		state.spacings.length > 0
	) {
		const g = state.spacings.length;
		const count = Math.max(SPACING_SAMPLE_MIN, SPACING_SAMPLE >> (2 * (g - 1)));
		const every = Math.max(1, Math.ceil(state.onMountain.length / count));
		let added = 0;
		let sampled = 0;
		for (let k = 0; k < state.onMountain.length; k += every) {
			const s = state.onMountain[k]!;
			sampled += lines.along[spans.last[s]!]! - lines.along[spans.first[s]!]!;
			const set = tributariesOf(state.own, s, g);
			for (let q = 0; q < set.count; q++) {
				if (set.generation[q] === g) added += set.along[set.curveFirst[q + 1]! - 1]!;
			}
		}
		const total = state.total + (sampled > 0 ? (added / sampled) * state.length : 0);
		const spacing = state.area / total;
		if (added <= 0 || spacing < FINEST_SPACING_KM || g > MAX_GENERATIONS) {
			state.complete = true;
			break;
		}
		state.total = total;
		state.spacings.push(spacing);
		if (g === MAX_GENERATIONS) state.complete = true;
	}
	return state.spacings;
}

function spacingState(
	prepared: PreparedSkeleton,
	share: (x: number, y: number) => number
): SpacingState {
	const terrain = prepared.terrain;
	const mountain = (x: number, y: number): boolean => {
		if (share(x, y) < 1 - 1e-6 || !terrain) return false;
		terrain(wrapX(prepared, x), y, terrainAt);
		return terrainAt[0]! > Math.max(0, terrainAt[1]!) + 1e-6;
	};
	const { minX, maxX, minY, maxY } = prepared.extent;
	const n = SPACING_AREA_GRID;
	const dx = (maxX - minX) / n;
	const dy = (maxY - minY) / n;
	let area = 0;
	for (let j = 0; j < n; j++) {
		const y = minY + (j + 0.5) * dy;
		const cell = dx * KM_PER_DEGREE * Math.cos((y * Math.PI) / 180) * dy * KM_PER_DEGREE;
		for (let i = 0; i < n; i++) if (mountain(minX + (i + 0.5) * dx, y)) area += cell;
	}
	const lines = prepared.valleys;
	const spans = lines.spans;
	let length = 0;
	const onMountain: number[] = [];
	for (let s = 0; s < spans.count; s++) {
		const a = spans.first[s]!;
		const b = spans.last[s]!;
		const m = (a + b) >> 1;
		if (!mountain(lines.x[m]!, lines.y[m]!)) continue;
		length += lines.along[b]! - lines.along[a]!;
		onMountain.push(s);
	}
	const found = area > 0 && length > 0;
	return {
		spacings: found ? [area / length] : [],
		complete: !found,
		area,
		total: length,
		length,
		onMountain,
		own: forThread(prepared)
	};
}

function emptyGrown(): Grown {
	return {
		x: [],
		y: [],
		z: [],
		along: [],
		head: [],
		floor: [],
		wall: [],
		glacial: [],
		curveFirst: [],
		generation: [],
		parent: [],
		basin: [],
		salt: [],
		reach: []
	};
}

/**
 * The plane span `s`'s finer tributaries grow on, on a cube-sphere: what is
 * written for a map then holds for them as it stands, wherever the span is.
 */
function planeOf(prepared: PreparedSkeleton, s: number): Plane | undefined {
	const { space, spans } = prepared.valleys;
	return space && planeAt(space, (spans.first[s]! + spans.last[s]!) >> 1);
}

const growingPlace: Place = [0, 0, 0];

/** `nearestRidge` where tributaries grow. */
function ridgeNear(
	prepared: PreparedSkeleton,
	plane: Plane | undefined,
	x: number,
	y: number,
	kx: number
): typeof ridgeResult {
	if (!plane) return nearestRidge(prepared, x, y, kx);
	const [px, py, pz] = underPlane(plane, x, y, growingPlace);
	const ridge = nearestRidgeInSpace(prepared, px, py, pz);
	if (ridge.distance2 < Infinity) {
		const dx = ridgePlace[0] - px;
		const dy = ridgePlace[1] - py;
		const dz = ridgePlace[2] - pz;
		ridge.dx = dx * plane.ex + dy * plane.ey;
		ridge.dy = dx * plane.nx + dy * plane.ny + dz * plane.nz;
	}
	return ridge;
}

/** The part of a valley its span `s`'s tributaries grow beside, as it lies on their plane. */
function valleyOnPlane(lines: Polylines, s: number, plane: Plane): Parent & { from: number } {
	const { spans, along } = lines;
	const space = lines.space!;
	const c = spans.curve[s]!;
	let from = spans.first[s]!;
	let to = spans.last[s]!;
	// As far along it as `distanceTo` looks from anywhere on the span.
	const window = 2 * spans.reach[s]!;
	const low = along[from]! - window;
	const high = along[to]! + window;
	while (from > lines.curveFirst[c]! && along[from]! >= low) from--;
	while (to < lines.curveFirst[c + 1]! - 1 && along[to]! <= high) to++;
	const x = new Float64Array(to - from + 1);
	const y = new Float64Array(to - from + 1);
	for (let k = 0; k < x.length; k++) {
		const j = from + k;
		x[k] = eastOn(plane, space.x[j]!, space.y[j]!);
		y[k] = northOn(plane, space.x[j]!, space.y[j]!, space.z[j]!);
	}
	const part = (values: Float32Array): Float32Array => values.subarray(from, to + 1);
	return {
		lines: {
			x,
			y,
			z: part(lines.z),
			along: part(along),
			head: part(lines.head!),
			floor: part(lines.floor!),
			wall: part(lines.wall!),
			glacial: part(lines.glacial!)
		},
		first: 0,
		last: to - from,
		from
	};
}

/** The first generation of span `s`'s tributaries, grown from the span's banks. */
function firstGeneration(prepared: PreparedSkeleton, s: number): Tributaries {
	const lines = prepared.valleys;
	const spans = lines.spans;
	const c = spans.curve[s]!;
	const first = spans.first[s]!;
	const last = spans.last[s]!;
	const plane = planeOf(prepared, s);
	const parent: Parent & { from: number } = plane
		? valleyOnPlane(lines, s, plane)
		: { lines, first: lines.curveFirst[c]!, last: lines.curveFirst[c + 1]! - 1, from: 0 };
	const { x: lx, y: ly } = parent.lines;
	const grown = emptyGrown();
	if (prepared.terrain) {
		const salt = (prepared.valleySalt[c]! ^ prepared.seedWord) | 0;
		const psi = prepared.valleyMouths;
		const budget = spans.reach[s]!;
		for (const bank of [1, -1]) {
			const offset = bank > 0 ? 0.25 : 0.75;
			// The mouths this span owns, each moved a little along it.
			for (let k = Math.ceil(psi[first]! - offset); k + offset < psi[last]!; k++) {
				if (k + offset < psi[first]!) continue;
				const jitter = 0.3 * (hashInts(salt, k, bank) - 0.5);
				const at = Math.min(psi[last]!, Math.max(psi[first]!, k + offset + jitter));
				let j = first;
				while (j + 1 < last && psi[j + 1]! <= at) j++;
				const t = psi[j + 1]! > psi[j]! ? (at - psi[j]!) / (psi[j + 1]! - psi[j]!) : 0;
				if (interpolate(lines.head!, j, t) > 0.9) continue;
				const i = j - parent.from;
				const ox = lx[i]! + (lx[i + 1]! - lx[i]!) * t;
				const oy = ly[i]! + (ly[i + 1]! - ly[i]!) * t;
				const tributarySalt = Math.floor(hashInts(salt, k, bank, 1) * 2147483647);
				growTributary(
					prepared,
					plane,
					parent,
					i,
					t,
					bank,
					tributarySalt,
					ox,
					oy,
					budget,
					grown,
					1,
					-1,
					undefined
				);
			}
		}
	}
	return packTributaries(grown, 1);
}

/** Curve `q` of a set of tributaries, read as a valley. */
function curveLines(set: Tributaries, q: number): ValleyLines {
	const a = set.curveFirst[q]!;
	const b = set.curveFirst[q + 1]!;
	return {
		x: set.x.subarray(a, b),
		y: set.y.subarray(a, b),
		z: set.z.subarray(a, b),
		along: set.along.subarray(a, b),
		head: set.head.subarray(a, b),
		floor: set.floor.subarray(a, b),
		wall: set.wall.subarray(a, b),
		glacial: set.glacial.subarray(a, b)
	};
}

/** The set's tributaries and one more generation, grown along both banks of its deepest. */
function nextGeneration(prepared: PreparedSkeleton, s: number, set: Tributaries): Tributaries {
	const generation = set.depth + 1;
	const grown = emptyGrown();
	const keep = (from: ArrayLike<number>, to: number[]) => {
		for (let k = 0; k < from.length; k++) to.push(from[k]!);
	};
	keep(set.x, grown.x);
	keep(set.y, grown.y);
	keep(set.z, grown.z);
	keep(set.along, grown.along);
	keep(set.head, grown.head);
	keep(set.floor, grown.floor);
	keep(set.wall, grown.wall);
	keep(set.glacial, grown.glacial);
	keep(set.curveFirst.subarray(0, set.count), grown.curveFirst);
	keep(set.generation, grown.generation);
	keep(set.parent, grown.parent);
	keep(set.basin, grown.basin);
	keep(set.salt, grown.salt);
	keep(set.reach, grown.reach);
	const budget = prepared.valleys.spans.reach[s]!;
	const plane = planeOf(prepared, s);
	for (let q = 0; q < set.count; q++) {
		if (set.generation[q] !== set.depth) continue;
		const line = lineage(prepared, set, q);
		spawnNext(prepared, plane, line.chain, line.ox, line.oy, budget, grown, generation, q);
	}
	return packTributaries(grown, generation);
}

/** A curve tributaries grow from, and every curve it joins. */
interface ChainLink {
	lines: ValleyLines;
	salt: number;
}

/**
 * The deeper generations grown from each set's curves, by set. Kept apart
 * from the prepared skeleton, which is posted to other threads: every set
 * belongs to the thread that grew it.
 */
const families = new WeakMap<Tributaries, Family>();

/** What is known of the deeper generations grown from a set's curves. */
interface Family {
	/** Per curve: its children, once grown. */
	children?: (Tributaries | undefined)[];
	/** For a set of children: their parent and the curves it joins, from the first generation down. */
	chain?: ChainLink[];
	/** The first generation's mouth on the span: the growth budget holds from there. */
	ox: number;
	oy: number;
	/** Per curve, the reach of its descendants down to `marginDepth`, km: see `inFamily`. */
	margins?: Float64Array;
	marginDepth?: number;
}

/** Curve `q` of a set and every curve it joins, from the first generation down, with the mouth. */
function lineage(
	prepared: PreparedSkeleton,
	set: Tributaries,
	q: number
): { chain: ChainLink[]; ox: number; oy: number } {
	const family = families.get(set);
	const link = (a: number): ChainLink => ({ lines: curveLines(set, a), salt: set.salt[a]! });
	if (family?.chain) {
		return { chain: [...family.chain, link(q)], ox: family.ox, oy: family.oy };
	}
	const chain: ChainLink[] = [];
	let root = q;
	for (let a = q; a >= 0; a = set.parent[a]!) {
		chain.unshift(link(a));
		root = a;
	}
	const mouth = set.curveFirst[root]!;
	return { chain, ox: set.x[mouth]!, oy: set.y[mouth]! };
}

/**
 * The children of curve `q` of `set`, the next generation, grown on first
 * use: the same curves as the span's next generation grows from `q`.
 */
function childrenOf(
	prepared: PreparedSkeleton,
	s: number,
	set: Tributaries,
	q: number
): Tributaries {
	let family = families.get(set);
	if (!family) {
		family = { ox: 0, oy: 0 };
		families.set(set, family);
	}
	family.children ??= new Array(set.count);
	const known = family.children[q];
	if (known) return known;
	const line = lineage(prepared, set, q);
	const grown = emptyGrown();
	const generation = set.generation[q]! + 1;
	spawnNext(
		prepared,
		planeOf(prepared, s),
		line.chain,
		line.ox,
		line.oy,
		prepared.valleys.spans.reach[s]!,
		grown,
		generation,
		q
	);
	const children = packTributaries(grown, generation);
	families.set(children, { chain: line.chain, ox: line.ox, oy: line.oy });
	family.children[q] = children;
	prepared.tributaryCurves += children.count;
	return children;
}

/**
 * Tributaries of generation `generation` along both banks of curve `q`, the
 * generation before. The ground they cut into is the skeleton's as `q` and
 * every curve it joins carve it.
 */
function spawnNext(
	prepared: PreparedSkeleton,
	plane: Plane | undefined,
	chain: readonly ChainLink[],
	ox: number,
	oy: number,
	budget: number,
	grown: Grown,
	generation: number,
	parentIndex: number
): void {
	const lines = chain[chain.length - 1]!.lines;
	const n = lines.x.length;
	const psi = new Float32Array(n);
	for (let j = 1; j < n; j++) {
		const step = lines.along[j]! - lines.along[j - 1]!;
		psi[j] =
			psi[j - 1]! +
			(step * (1 / lines.wall![j]! + 1 / lines.wall![j - 1]!)) / (2 * TRIBUTARY_SPACING);
	}
	const parent: Parent = { lines, first: 0, last: n - 1 };
	// The basin shapes of the parent and the curves it joins at full
	// precision, as `growTributary` drew them: sets keep them rounded, for carving.
	const chainBasin = chain.map((link) => 0.5 + 0.5 * hashInts(link.salt, 2));
	const surface = (hx: number, hy: number, ground: number, kx: number): number => {
		// The ground there as each of them cuts it in turn.
		let h = ground;
		for (let i = 0; i < chain.length; i++) {
			const al = chain[i]!.lines;
			const an = al.x.length;
			let best = Infinity;
			let bestJ = 0;
			let bestT = 0;
			for (let j = 0; j + 1 < an; j++) {
				const ax = (al.x[j]! - hx) * kx;
				const ay = (al.y[j]! - hy) * KM_PER_DEGREE;
				const sx = (al.x[j + 1]! - al.x[j]!) * kx;
				const sy = (al.y[j + 1]! - al.y[j]!) * KM_PER_DEGREE;
				const length2 = sx * sx + sy * sy;
				let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
				t = t < 0 ? 0 : t > 1 ? 1 : t;
				const d2 = (ax + t * sx) ** 2 + (ay + t * sy) ** 2;
				if (d2 < best) {
					best = d2;
					bestJ = j;
					bestT = t;
				}
			}
			const { seedWord } = prepared;
			const value = valleyValue(
				prepared,
				al,
				bestJ,
				bestT,
				lateralOnMap(al, 0, an - 1, bestJ, bestT, hx, hy, kx),
				Math.sqrt(best),
				1,
				chainBasin[i]!,
				chain[i]!.salt,
				h,
				1 + 0.22 * noiseAt(point, 15 / LAB_KM, seedWord),
				noiseAt(point, 5 / LAB_KM, seedWord + 101),
				noiseAt(point, 42 / LAB_KM, seedWord + 763)
			);
			h = Math.min(h, value);
		}
		return h;
	};
	const salt = chain[chain.length - 1]!.salt;
	for (const bank of [1, -1]) {
		const offset = bank > 0 ? 0.25 : 0.75;
		for (let k = 0; k + offset < psi[n - 1]!; k++) {
			const jitter = 0.3 * (hashInts(salt, k, bank) - 0.5);
			const at = Math.min(psi[n - 1]!, k + offset + jitter);
			let j = 0;
			while (j + 2 < n && psi[j + 1]! <= at) j++;
			const t = psi[j + 1]! > psi[j]! ? Math.min(1, (at - psi[j]!) / (psi[j + 1]! - psi[j]!)) : 0;
			const up = interpolate(lines.head!, j, t);
			if (up < 0.1 || up > 0.8) continue;
			growTributary(
				prepared,
				plane,
				parent,
				j,
				t,
				bank,
				Math.floor(hashInts(salt, k, bank, generation) * 2147483647),
				ox,
				oy,
				budget,
				grown,
				generation,
				parentIndex,
				surface
			);
		}
	}
}

/**
 * Grows one tributary from its parent's bed at `t` along segment `j`, on the
 * left bank (`bank` 1) or the right (-1): it leaves at an angle upstream,
 * then heads for the nearest ridge above that bank, and stops short of it.
 * It never strays more than `budget` km, its walls included, from
 * (`ox`, `oy`), so the span's own reach still holds it.
 */
function growTributary(
	prepared: PreparedSkeleton,
	plane: Plane | undefined,
	parent: Parent,
	j: number,
	t: number,
	bank: number,
	salt: number,
	ox: number,
	oy: number,
	budget: number,
	grown: Grown,
	generation: number,
	parentCurve: number,
	surface: ((x: number, y: number, high: number, kx: number) => number) | undefined
): boolean {
	const p = parent.lines;
	const x0 = p.x[j]! + (p.x[j + 1]! - p.x[j]!) * t;
	const y0 = p.y[j]! + (p.y[j + 1]! - p.y[j]!) * t;
	const bed0 = interpolate(p.z, j, t);
	const floorP = interpolate(p.floor!, j, t);
	const wallP = interpolate(p.wall!, j, t);
	const ice = interpolate(p.glacial!, j, t);
	let kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y0 * Math.PI) / 180));
	const tx = (p.x[j + 1]! - p.x[j]!) * kx;
	const ty = (p.y[j + 1]! - p.y[j]!) * KM_PER_DEGREE;
	const tl = hypot(tx, ty);
	if (tl < 1e-9) return false;
	// Upstream, and away from the parent on this bank.
	const ux = tx / tl;
	const uy = ty / tl;
	const outX = -uy * bank;
	const outY = ux * bank;
	const angle = 0.35 + 0.35 * hashInts(salt, 1);
	let dirX = outX * Math.cos(angle) + ux * Math.sin(angle);
	let dirY = outY * Math.cos(angle) + uy * Math.sin(angle);
	const farthest = floorP + TRIBUTARY_REACH * wallP;
	const stopShort = TRIBUTARY_STOP * wallP;
	const step = (1.4 * farthest) / TRIBUTARY_STEPS;
	const floor0 = Math.max(0.01, TRIBUTARY_FLOOR * floorP);
	const wallT = Math.max(0.05, TRIBUTARY_WALL * wallP);
	const reachBound = 1.49 * floor0 + 1.51 * Math.min(wallT, TRIBUTARY_WALL_LENGTH * 1.4 * farthest);
	const xs = [x0];
	const ys = [y0];
	let px = x0;
	let py = y0;
	// The ridge nearest where it has got to, as a vector, km.
	let ridge = ridgeNear(prepared, plane, px, py, kx);
	let ridgeD2 = ridge.distance2;
	let ridgeX = ridge.dx;
	let ridgeY = ridge.dy;
	for (let k = 0; k < TRIBUTARY_STEPS; k++) {
		let aimX = outX;
		let aimY = outY;
		if (ridgeD2 < Infinity) {
			const rd = Math.sqrt(ridgeD2);
			// The ridge above this bank, not the one across the valley.
			if (rd > 1e-6 && (ridgeX * outX + ridgeY * outY) / rd > 0.2) {
				aimX = ridgeX / rd;
				aimY = ridgeY / rd;
			}
		}
		const wander = 0.35 * valueNoise2(k * 0.37, 0.5, salt);
		let nx = dirX + 0.5 * (aimX - dirX);
		let ny = dirY + 0.5 * (aimY - dirY);
		const nl = hypot(nx, ny) || 1;
		nx /= nl;
		ny /= nl;
		dirX = nx * Math.cos(wander) - ny * Math.sin(wander);
		dirY = nx * Math.sin(wander) + ny * Math.cos(wander);
		kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((py * Math.PI) / 180));
		const qx = px + (dirX * step) / kx;
		const qy = py + (dirY * step) / KM_PER_DEGREE;
		if (distanceTo(parent, j, qx, qy, 2 * farthest) > farthest) break;
		const ex = (qx - ox) * kx;
		const ey = (qy - oy) * KM_PER_DEGREE;
		if (hypot(ex, ey) + reachBound > budget) break;
		// Short of the ridge.
		const qk = KM_PER_DEGREE * Math.max(1e-3, Math.cos((qy * Math.PI) / 180));
		ridge = ridgeNear(prepared, plane, qx, qy, qk);
		if (ridge.distance2 <= stopShort * stopShort) break;
		ridgeD2 = ridge.distance2;
		ridgeX = ridge.dx;
		ridgeY = ridge.dy;
		xs.push(qx);
		ys.push(qy);
		px = qx;
		py = qy;
	}
	const n = xs.length;
	if (n < 4) return false;

	const along = new Float32Array(n);
	for (let k = 1; k < n; k++) {
		const mk = KM_PER_DEGREE * Math.cos((((ys[k]! + ys[k - 1]!) / 2) * Math.PI) / 180);
		along[k] =
			along[k - 1]! + hypot((xs[k]! - xs[k - 1]!) * mk, (ys[k]! - ys[k - 1]!) * KM_PER_DEGREE);
	}
	const length = along[n - 1]! || 1;

	// The ground it cuts into, read at a few of its samples and eased between.
	const ground = new Float64Array(n);
	ground[0] = bed0;
	let read = 0;
	for (let k = 1; k < n; k++) {
		if (k % TRIBUTARY_GROUND_STRIDE !== 0 && k !== n - 1) continue;
		const [wx, wy] = plane
			? onMap(...underPlane(plane, xs[k]!, ys[k]!, growingPlace))
			: [wrapX(prepared, xs[k]!), ys[k]!];
		prepared.terrain!(wx, wy, terrainAt);
		const target = terrainAt[0]!;
		const base = Math.max(0, Math.min(target, terrainAt[1]!));
		let g = skeletonElevation(prepared, wx, wy, target, base);
		if (surface) {
			const gk = KM_PER_DEGREE * Math.max(1e-3, Math.cos((ys[k]! * Math.PI) / 180));
			g = Math.min(g, surface(xs[k]!, ys[k]!, g, gk));
		}
		ground[k] = g;
		for (let i = read + 1; i < k; i++) {
			const u = (along[i]! - along[read]!) / (along[k]! - along[read]! || 1);
			ground[i] = ground[read]! + u * (g - ground[read]!);
		}
		read = k;
	}
	if (ground[n - 1]! - bed0 < Math.min(TRIBUTARY_MIN_RELIEF, TRIBUTARY_MIN_RISE * length)) {
		return false;
	}

	const wall = Math.max(0.05, Math.min(wallT, TRIBUTARY_WALL_LENGTH * length));
	const basin = 0.5 + 0.5 * hashInts(salt, 2);
	grown.curveFirst.push(grown.x.length);
	let bed = bed0;
	for (let k = 0; k < n; k++) {
		const u = along[k]! / length;
		// Cut into the ground, deepest half way up; never falling upstream.
		const depth =
			TRIBUTARY_HEAD_DEPTH * u +
			(TRIBUTARY_DEPTH - TRIBUTARY_HEAD_DEPTH * 0.5) * Math.sin(Math.PI * u);
		bed = Math.max(bed, ground[k]! - depth * Math.max(0, ground[k]! - bed0));
		grown.x.push(xs[k]!);
		grown.y.push(ys[k]!);
		grown.z.push(bed);
		grown.along.push(along[k]!);
		grown.head.push(u);
		grown.floor.push(Math.max(0.01, floor0 * (1 - 0.93 * u)));
		grown.wall.push(wall);
		grown.glacial.push(ice);
	}
	grown.generation.push(generation);
	grown.parent.push(parentCurve);
	grown.basin.push(basin);
	grown.salt.push(salt);
	grown.reach.push(1.49 * floor0 + 1.51 * wall);
	return true;
}

/** The distance (km) from (x, y) to a parent near its sample `j`, looking `window` km along it. */
function distanceTo(parent: Parent, j: number, x: number, y: number, window: number): number {
	const p = parent.lines;
	const kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	let best = Infinity;
	const from = p.along[j]!;
	for (const direction of [-1, 1]) {
		for (let i = direction < 0 ? j : j + 1; i >= parent.first && i < parent.last; i += direction) {
			if (Math.abs(p.along[i]! - from) > window) break;
			const ax = (p.x[i]! - x) * kx;
			const ay = (p.y[i]! - y) * KM_PER_DEGREE;
			const sx = (p.x[i + 1]! - p.x[i]!) * kx;
			const sy = (p.y[i + 1]! - p.y[i]!) * KM_PER_DEGREE;
			const length2 = sx * sx + sy * sy;
			let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
			t = t < 0 ? 0 : t > 1 ? 1 : t;
			const d2 = (ax + t * sx) ** 2 + (ay + t * sy) ** 2;
			if (d2 < best) best = d2;
		}
	}
	return Math.sqrt(best);
}

/** A query's place along samples `first` to `last`, `d` km from the nearest: as `carve` eases it. */
function easedPlace(
	lines: ValleyLines,
	first: number,
	last: number,
	qx: number,
	y: number,
	kx: number,
	d: number
): number {
	const span = PLACE_EASE * d + PLACE_EASE_MIN_KM;
	const limit = d + span;
	let weights = 0;
	let place = 0;
	for (let j = first; j < last; j++) {
		const ax = (lines.x[j]! - qx) * kx;
		const ay = (lines.y[j]! - y) * KM_PER_DEGREE;
		const sx = (lines.x[j + 1]! - lines.x[j]!) * kx;
		const sy = (lines.y[j + 1]! - lines.y[j]!) * KM_PER_DEGREE;
		const length2 = sx * sx + sy * sy;
		let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
		t = t < 0 ? 0 : t > 1 ? 1 : t;
		const px = ax + t * sx;
		const py = ay + t * sy;
		const d2 = px * px + py * py;
		if (d2 > limit * limit) continue;
		const weight = easeWeight(Math.sqrt(d2), d, span);
		weights += weight;
		place += weight * (j + t);
	}
	return weights > 0 ? place / weights : first;
}

/** A longitude inside the world, for samplers that do not wrap. */
function wrapX(prepared: PreparedSkeleton, x: number): number {
	if (!prepared.globe) return x;
	const { minX, maxX } = prepared.extent;
	const span = maxX - minX;
	return minX + ((((x - minX) % span) + span) % span);
}

/**
 * How far beyond a curve of generation `generation`, with floors and walls
 * at most `floor` and `wall` km wide, its descendants down to generation
 * `depth` reach, km. Each child stays within its parent's floor and most of
 * its wall of the parent (`farthest` in `growTributary`, with room for its
 * chords), with a floor and walls no wider than `TRIBUTARY_FLOOR` and
 * `TRIBUTARY_WALL` of its parent's, or the least widths.
 */
function familyMargin(floor: number, wall: number, generation: number, depth: number): number {
	let margin = 0;
	let widest = 0;
	let f = floor;
	let w = wall;
	for (let g = generation + 1; g <= depth; g++) {
		margin += 1.2 * (f + TRIBUTARY_REACH * w);
		f = Math.max(0.01, TRIBUTARY_FLOOR * f);
		w = Math.max(0.05, TRIBUTARY_WALL * w);
		widest = Math.max(widest, 1.49 * f + 1.51 * w);
	}
	return margin + widest;
}

function packTributaries(grown: Grown, depth: number): Tributaries {
	const count = grown.generation.length;
	const curveFirst = Int32Array.from([...grown.curveFirst, grown.x.length]);
	const x = Float64Array.from(grown.x);
	const y = Float64Array.from(grown.y);
	const set: Tributaries = {
		count,
		depth,
		curveFirst,
		x,
		y,
		z: Float32Array.from(grown.z),
		along: Float32Array.from(grown.along),
		head: Float32Array.from(grown.head),
		floor: Float32Array.from(grown.floor),
		wall: Float32Array.from(grown.wall),
		glacial: Float32Array.from(grown.glacial),
		generation: Uint8Array.from(grown.generation),
		parent: Int32Array.from(grown.parent),
		basin: Float32Array.from(grown.basin),
		salt: Int32Array.from(grown.salt),
		minX: new Float64Array(count),
		maxX: new Float64Array(count),
		minY: new Float64Array(count),
		maxY: new Float64Array(count),
		reach: Float32Array.from(grown.reach),
		bounds: new Float32Array(count * BOUND_FIELDS),
		grid: {
			generations: depth,
			minX: 0,
			minY: 0,
			cellX: 1,
			cellY: 1,
			columns: 0,
			rows: 0,
			starts: new Int32Array(1),
			items: new Int32Array(0)
		}
	};
	for (let q = 0; q < count; q++) {
		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		for (let k = curveFirst[q]!; k < curveFirst[q + 1]!; k++) {
			minX = Math.min(minX, x[k]!);
			maxX = Math.max(maxX, x[k]!);
			minY = Math.min(minY, y[k]!);
			maxY = Math.max(maxY, y[k]!);
		}
		set.minX[q] = minX;
		set.maxX[q] = maxX;
		set.minY[q] = minY;
		set.maxY[q] = maxY;
		let minZ = Infinity;
		let maxZ = -Infinity;
		let floor = 0;
		let wall = 0;
		let head = -Infinity;
		let glacial = -Infinity;
		for (let k = curveFirst[q]!; k < curveFirst[q + 1]!; k++) {
			minZ = Math.min(minZ, set.z[k]!);
			maxZ = Math.max(maxZ, set.z[k]!);
			floor = Math.max(floor, set.floor[k]!);
			wall = Math.max(wall, set.wall[k]!);
			head = Math.max(head, set.head[k]!);
			glacial = Math.max(glacial, set.glacial[k]!);
		}
		const at = q * BOUND_FIELDS;
		set.bounds[at + BOUND_MIN_Z] = minZ;
		set.bounds[at + BOUND_MAX_Z] = maxZ;
		set.bounds[at + BOUND_FLOOR] = floor;
		set.bounds[at + BOUND_WALL] = wall;
		set.bounds[at + BOUND_HEAD] = head;
		set.bounds[at + BOUND_GLACIAL] = glacial;
	}
	if (count > 0) set.grid = tributaryGrid(set);
	return set;
}

/**
 * The grid over a set's tributaries. Each curve's box is widened by its
 * reach in degrees at the least km per degree of longitude anywhere within
 * it, so that a place outside the widened box is beyond its reach.
 */
function tributaryGrid(set: Tributaries): Tributaries['grid'] {
	const count = set.count;
	const boxes = new Float64Array(count * 4);
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	for (let q = 0; q < count; q++) {
		// A hair wider, for rounding.
		const reach = set.reach[q]! * (1 + 1e-6) + 1e-9;
		const ry = reach / KM_PER_DEGREE;
		const y0 = set.minY[q]! - ry;
		const y1 = set.maxY[q]! + ry;
		const widest = Math.min(90, Math.max(Math.abs(y0), Math.abs(y1)));
		const kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((widest * Math.PI) / 180));
		const rx = reach / kx;
		boxes[q * 4] = set.minX[q]! - rx;
		boxes[q * 4 + 1] = set.maxX[q]! + rx;
		boxes[q * 4 + 2] = y0;
		boxes[q * 4 + 3] = y1;
		minX = Math.min(minX, boxes[q * 4]!);
		maxX = Math.max(maxX, boxes[q * 4 + 1]!);
		minY = Math.min(minY, y0);
		maxY = Math.max(maxY, y1);
	}
	const columns = TRIBUTARY_GRID;
	const rows = TRIBUTARY_GRID;
	// A hair wider, so that the far edges fall in the last cells.
	const cellX = Math.max(1e-9, ((maxX - minX) / columns) * (1 + 1e-9));
	const cellY = Math.max(1e-9, ((maxY - minY) / rows) * (1 + 1e-9));
	const column = (x: number) => Math.min(columns - 1, Math.max(0, Math.floor((x - minX) / cellX)));
	const row = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / cellY)));
	const generations = set.depth;
	const buckets = columns * rows * generations;
	const counts = new Int32Array(buckets + 1);
	for (let pass = 0; pass < 2; pass++) {
		const items = pass === 1 ? new Int32Array(counts[buckets]!) : undefined;
		const fill = pass === 1 ? counts.slice() : undefined;
		for (let q = 0; q < count; q++) {
			const g = set.generation[q]! - 1;
			for (let j = row(boxes[q * 4 + 2]!); j <= row(boxes[q * 4 + 3]!); j++) {
				for (let i = column(boxes[q * 4]!); i <= column(boxes[q * 4 + 1]!); i++) {
					const b = (j * columns + i) * generations + g;
					if (items) items[fill![b]!++] = q;
					else counts[b + 1]!++;
				}
			}
		}
		if (items) {
			return { generations, minX, minY, cellX, cellY, columns, rows, starts: counts, items };
		}
		for (let b = 0; b < buckets; b++) counts[b + 1] = counts[b + 1]! + counts[b]!;
	}
	throw new Error('unreachable');
}

/**
 * The ground `h` carved further by the finer tributaries of the spans that
 * reach the query, each generation by its share.
 */
function carveTributaries(
	prepared: PreparedSkeleton,
	x: number,
	y0: number,
	kx0: number,
	h0: number,
	candidates: number,
	shares: ArrayLike<number>,
	depth: number,
	roughness: number,
	sideNoise: number,
	floorNoise: number
): number {
	const scratch = prepared.scratch;
	const spanList = scratch.tributarySpans;
	const { tributaryX, tributaryY } = scratch;
	const { space, spans } = prepared.valleys;
	// The query as each span's tributaries see it.
	const kx = space ? KM_PER_DEGREE : kx0;
	for (let k = 0; k < candidates; k++) {
		const s = scratch.candidates[k]!;
		spanList[k] = s;
		if (space) {
			const plane = planeOf(prepared, s)!;
			const px = point[0]! * POINT_TO_PLACE;
			const py = point[1]! * POINT_TO_PLACE;
			tributaryX[k] = eastOn(plane, px, py);
			tributaryY[k] = northOn(plane, px, py, point[2]! * POINT_TO_PLACE);
		} else {
			tributaryX[k] = frameX(prepared, spans, s, x);
			tributaryY[k] = y0;
		}
	}
	// Cleared before growing, never while: every candidate's set stays.
	if (prepared.tributaryCurves >= TRIBUTARY_CACHE) {
		prepared.tributaries.clear();
		prepared.tributaryCurves = 0;
	}
	// Growing evaluates the skeleton elsewhere: the query's point is kept.
	const p0 = point[0]!;
	const p1 = point[1]!;
	const p2 = point[2]!;
	let grew = false;
	const spanDepth = Math.min(depth, localFrom - 1);
	for (let k = 0; k < candidates; k++) {
		const set = prepared.tributaries.get(spanList[k]!);
		if (!set || set.depth < spanDepth) {
			growInCache(prepared, spanList[k]!, set, spanDepth);
			grew = true;
		}
	}
	if (grew) {
		point[0] = p0;
		point[1] = p1;
		point[2] = p2;
	}
	// Each generation cuts into the ground as the one before left it.
	let h = h0;
	const rise = FLOOR_RISE + FLOOR_NOISE * floorNoise;
	const sideWidening = 1 + 0.21 * Math.abs(sideNoise);
	for (let generation = 1; generation <= spanDepth; generation++) {
		const share = shares[generation - 1]!;
		if (share <= 0) continue;
		const ground = h;
		for (let k = 0; k < candidates; k++) {
			const s = spanList[k]!;
			const set = prepared.tributaries.get(s)!;
			if (set.count === 0) continue;
			const qx = tributaryX[k]!;
			const y = tributaryY[k]!;
			const grid = set.grid;
			const i = Math.floor((qx - grid.minX) / grid.cellX);
			const j = Math.floor((y - grid.minY) / grid.cellY);
			if (i < 0 || j < 0 || i >= grid.columns || j >= grid.rows) continue;
			const b = (j * grid.columns + i) * grid.generations + generation - 1;
			for (let n = grid.starts[b]!; n < grid.starts[b + 1]!; n++) {
				const q = grid.items[n]!;
				// What it has to cut below to lower the ground below `h`, with
				// room for rounding: anything not below that is passed over.
				const needed = Math.min(ground, ground + (h - ground) / share) + BOUND_MARGIN_M;
				const value = tributaryValue(
					prepared,
					set,
					q,
					qx,
					y,
					kx,
					ground,
					needed,
					roughness,
					sideNoise,
					floorNoise,
					rise,
					sideWidening
				);
				if (value < ground) {
					const carved = ground + share * (value - ground);
					if (carved < h) h = carved;
				}
			}
		}
	}
	if (depth < localFrom) return h;

	// The deeper generations: the families whose reach holds the query, a
	// generation at a time, all grown before any is carved.
	let parents = localParents;
	let next = localNext;
	parents.count = 0;
	for (let k = 0; k < candidates; k++) {
		const s = spanList[k]!;
		const set = prepared.tributaries.get(s)!;
		if (set.count === 0) continue;
		const qx = tributaryX[k]!;
		const y = tributaryY[k]!;
		const margins = familyMargins(prepared, set, depth);
		// Packed breadth first: the generation the families grow from comes
		// last, or before deeper ones where the whole span was grown deeper.
		for (let q = set.count - 1; q >= 0; q--) {
			const g = set.generation[q]!;
			if (g < localFrom - 1) break;
			if (g === localFrom - 1 && inFamily(set, margins, q, qx, y, kx)) {
				pushParent(parents, s, set, q, qx, y);
			}
		}
	}
	for (let generation = localFrom; generation <= depth && parents.count > 0; generation++) {
		grew = false;
		for (let n = 0; n < parents.count; n++) {
			const set = parents.set[n]!;
			const q = parents.q[n]!;
			if (!families.get(set)?.children?.[q]) {
				childrenOf(prepared, parents.s[n]!, set, q);
				grew = true;
			}
		}
		if (grew) {
			point[0] = p0;
			point[1] = p1;
			point[2] = p2;
		}
		const share = shares[generation - 1]!;
		const ground = h;
		next.count = 0;
		for (let n = 0; n < parents.count; n++) {
			const children = families.get(parents.set[n]!)!.children![parents.q[n]!]!;
			if (children.count === 0) continue;
			const qx = parents.qx[n]!;
			const y = parents.qy[n]!;
			const margins = generation < depth ? familyMargins(prepared, children, depth) : undefined;
			for (let q = 0; q < children.count; q++) {
				if (share > 0) {
					const needed = Math.min(ground, ground + (h - ground) / share) + BOUND_MARGIN_M;
					const value = tributaryValue(
						prepared,
						children,
						q,
						qx,
						y,
						kx,
						ground,
						needed,
						roughness,
						sideNoise,
						floorNoise,
						rise,
						sideWidening
					);
					if (value < ground) {
						const carved = ground + share * (value - ground);
						if (carved < h) h = carved;
					}
				}
				if (margins && inFamily(children, margins, q, qx, y, kx)) {
					pushParent(next, parents.s[n]!, children, q, qx, y);
				}
			}
		}
		const swap = parents;
		parents = next;
		next = swap;
	}
	return h;
}

/** Curves whose families may reach a query: see `carveTributaries`. */
interface LocalParents {
	count: number;
	s: number[];
	set: Tributaries[];
	q: number[];
	/** The query, as the curve's span sees it. */
	qx: number[];
	qy: number[];
}
const localParents: LocalParents = { count: 0, s: [], set: [], q: [], qx: [], qy: [] };
const localNext: LocalParents = { count: 0, s: [], set: [], q: [], qx: [], qy: [] };

function pushParent(
	list: LocalParents,
	s: number,
	set: Tributaries,
	q: number,
	qx: number,
	qy: number
): void {
	const n = list.count++;
	list.s[n] = s;
	list.set[n] = set;
	list.q[n] = q;
	list.qx[n] = qx;
	list.qy[n] = qy;
}

/**
 * Whether curve `q`'s descendants may reach (qx, y), its family's reach
 * being `margins[q]` (see `familyMargins`): distances in km at the query's
 * latitude, as `tributaryValue` measures them. The margins leave 2 % of
 * room for the latitude changing within the family.
 */
function inFamily(
	set: Tributaries,
	margins: Float64Array,
	q: number,
	qx: number,
	y: number,
	kx: number
): boolean {
	const margin = margins[q]!;
	const ey = Math.max(0, set.minY[q]! - y, y - set.maxY[q]!) * KM_PER_DEGREE;
	if (ey > margin) return false;
	const ex = Math.max(0, set.minX[q]! - qx, qx - set.maxX[q]!) * kx;
	return ex * ex + ey * ey <= margin * margin;
}

/** Each curve's family reach down to generation `depth`, km, kept for the last depth asked. */
function familyMargins(prepared: PreparedSkeleton, set: Tributaries, depth: number): Float64Array {
	let family = families.get(set);
	if (!family) {
		family = { ox: 0, oy: 0 };
		families.set(set, family);
	}
	if (family.margins && family.marginDepth === depth) return family.margins;
	const margins = new Float64Array(set.count);
	for (let q = 0; q < set.count; q++) {
		const at = q * BOUND_FIELDS;
		margins[q] =
			1.02 *
				familyMargin(
					set.bounds[at + BOUND_FLOOR]!,
					set.bounds[at + BOUND_WALL]!,
					set.generation[q]!,
					depth
				) +
			BOUND_MARGIN_KM;
	}
	family.margins = margins;
	family.marginDepth = depth;
	return margins;
}

/** `tributariesOf` without clearing the cache: see `carveTributaries`. */
function growInCache(
	prepared: PreparedSkeleton,
	s: number,
	cached: Tributaries | undefined,
	depth: number
): void {
	let set = cached ?? firstGeneration(prepared, s);
	while (set.depth < depth) set = nextGeneration(prepared, s, set);
	prepared.tributaryCurves += set.count - (cached?.count ?? 0);
	prepared.tributaries.set(s, set);
}

/** The ground a tributary leaves at the query: `ground` beyond its walls. */
function tributaryValue(
	prepared: PreparedSkeleton,
	set: Tributaries,
	q: number,
	qx: number,
	y: number,
	kx: number,
	ground: number,
	needed: number,
	roughness: number,
	sideNoise: number,
	floorNoise: number,
	rise: number,
	sideWidening: number
): number {
	const ex = Math.max(0, set.minX[q]! - qx, qx - set.maxX[q]!) * kx;
	const ey = Math.max(0, set.minY[q]! - y, y - set.maxY[q]!) * KM_PER_DEGREE;
	const reach = set.reach[q]!;
	const box = ex * ex + ey * ey;
	if (box > reach * reach) return ground;
	// Passed over when it cannot cut as low as needed, even as near as its box.
	const at = q * BOUND_FIELDS;
	const basin = set.basin[q]!;
	const cut = (d: number) =>
		lowestCut(set.bounds, at, 1, basin, 0, d, ground, needed, roughness, rise, sideWidening);
	if (cut(Math.sqrt(box)) >= needed) return ground;
	const first = set.curveFirst[q]!;
	const last = set.curveFirst[q + 1]! - 1;
	let best = Infinity;
	for (let j = first; j < last; j++) {
		const ax = (set.x[j]! - qx) * kx;
		const ay = (set.y[j]! - y) * KM_PER_DEGREE;
		const sx = (set.x[j + 1]! - set.x[j]!) * kx;
		const sy = (set.y[j + 1]! - set.y[j]!) * KM_PER_DEGREE;
		const length2 = sx * sx + sy * sy;
		let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
		t = t < 0 ? 0 : t > 1 ? 1 : t;
		const d2 = (ax + t * sx) ** 2 + (ay + t * sy) ** 2;
		if (d2 < best) best = d2;
	}
	if (best > reach * reach) return ground;
	const d = Math.sqrt(best);
	if (cut(d) >= needed) return ground;
	const place = easedPlace(set, first, last, qx, y, kx, d);
	const j = Math.min(Math.floor(place), last - 1);
	const t = Math.min(1, place - j);
	return valleyValue(
		prepared,
		set,
		j,
		t,
		lateralOnMap(set, first, last, j, t, qx, y, kx),
		d,
		1,
		set.basin[q]!,
		set.salt[q]!,
		ground,
		roughness,
		sideNoise,
		floorNoise
	);
}

// --- The inner channel ------------------------------------------------------

/** Where a point lies along a valley: the nearest place on its curve. */
export interface ValleyPlace {
	/** Distance from the valley's mouth, km. */
	along: number;
	/** How far the point is from the curve, km. */
	distance: number;
	/** The floor's half-width there, km. */
	floor: number;
	/** Whether that is the valley's mouth or head, the point lying beyond it. */
	end: boolean;
}

/**
 * The nearest place to (x, y) on valley `c`'s curve. Longitudes are taken
 * in the curve's own frame, a whole number of turns from `x` on a globe.
 */
export function valleyPlace(
	prepared: PreparedSkeleton,
	c: number,
	x: number,
	y: number
): ValleyPlace {
	const lines = prepared.valleys;
	const { spans } = lines;
	const kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	// The valley's runs of segments, each skipped when its box lies farther
	// than the nearest segment found so far.
	let lo = 0;
	let hi = spans.count;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (spans.curve[mid]! < c) lo = mid + 1;
		else hi = mid;
	}
	let best = lines.curveFirst[c]!;
	let bestDistance = Infinity;
	const { space } = lines;
	const here = space && placeOf(x, y, [0, 0, 0]);
	for (let s = lo; s < spans.count && spans.curve[s] === c; s++) {
		if (space) {
			const [hx, hy, hz] = here!;
			if (ballDistance2(spans.balls!, 4 * s, bestDistance, hx, hy, hz) === Infinity) continue;
			for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
				const distance = Math.sqrt(segmentDistance2(space, j, hx, hy, hz));
				if (distance < bestDistance) {
					bestDistance = distance;
					best = j;
				}
			}
			continue;
		}
		const qx = frameX(prepared, spans, s, x);
		const ex = Math.max(0, spans.minX[s]! - qx, qx - spans.maxX[s]!) * kx;
		const ey = Math.max(0, spans.minY[s]! - y, y - spans.maxY[s]!) * KM_PER_DEGREE;
		const box2 = ex * ex + ey * ey;
		// Well past the nearest, without the root; else by the distance itself.
		if (box2 > bestDistance * bestDistance * 1.000001 || hypot(ex, ey) >= bestDistance) continue;
		for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
			const distance = segmentDistanceOnMap(prepared, j, x, y);
			if (distance < bestDistance) {
				bestDistance = distance;
				best = j;
			}
		}
	}
	return placeAt(prepared, c, best, x, y);
}

/**
 * The nearest places on valley `c` to a run of points that goes along it, as
 * a river's line does: each point's search starts from where the last one's
 * landed and goes on while the curve keeps getting nearer, so a long valley
 * costs little more than a short one. The first point, and any that lands
 * off the floor, is looked for along the whole valley.
 */
export function valleyPlaces(
	prepared: PreparedSkeleton,
	c: number,
	points: readonly (readonly [number, number])[]
): ValleyPlace[] {
	const lines = prepared.valleys;
	const first = lines.curveFirst[c]!;
	const last = lines.curveFirst[c + 1]! - 1;
	const places: ValleyPlace[] = [];
	let j = -1;
	let previous: ValleyPlace | undefined;
	let px = 0;
	let py = 0;
	for (const [x, y] of points) {
		if (j < 0 || !previous) {
			previous = valleyPlace(prepared, c, x, y);
			j = segmentOf(prepared, c, previous.along);
		} else {
			// The nearest place is no farther along the valley than the point
			// moved, plus how far it and the last one lie from the curve.
			const kx = KM_PER_DEGREE * Math.cos((y * Math.PI) / 180);
			const qx = prepared.globe ? x - 360 * Math.round((x - px) / 360) : x;
			const moved = lines.space
				? groundKm(px, py, x, y)
				: hypot((qx - px) * kx, (y - py) * KM_PER_DEGREE);
			const from = previous.along;
			let best = j;
			let bestDistance = segmentDistance(prepared, j, x, y);
			for (const step of [-1, 1]) {
				for (let k = j + step; k >= first && k < last; k += step) {
					const reach = moved + previous.distance + bestDistance + SEARCH_SLACK_KM;
					const gap = step < 0 ? from - lines.along[k + 1]! : lines.along[k]! - from;
					if (gap > reach) break;
					const distance = segmentDistance(prepared, k, x, y);
					if (distance < bestDistance) {
						bestDistance = distance;
						best = k;
					}
				}
			}
			previous = placeAt(prepared, c, best, x, y);
			j = best;
			if (previous.distance > previous.floor && !previous.end) {
				// Off the floor beside it: the valley may loop back past the point.
				const anywhere = valleyPlace(prepared, c, x, y);
				if (anywhere.distance < previous.distance) {
					previous = anywhere;
					j = segmentOf(prepared, c, anywhere.along);
				}
			}
		}
		places.push(previous);
		px = x;
		py = y;
	}
	return places;
}

/** Leeway on how far along the valley a tracked search looks, km. */
const SEARCH_SLACK_KM = 1;

/** The segment of valley `c` that holds the place `along` km up it. */
function segmentOf(prepared: PreparedSkeleton, c: number, along: number): number {
	const lines = prepared.valleys;
	let lo = lines.curveFirst[c]!;
	let hi = lines.curveFirst[c + 1]! - 2;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (lines.along[mid]! <= along) lo = mid;
		else hi = mid - 1;
	}
	return lo;
}

/** Where on its segment the last segmentDistance call's nearest point lies. */
let scratchT = 0;

/** The place in space of the last segmentDistance call's (x, y): asked for many segments in turn. */
const sought: Place = [0, 0, 0];
let soughtX = NaN;
let soughtY = NaN;

/** The distance, km, from (x, y) to segment `j` of the valley lines. */
function segmentDistance(prepared: PreparedSkeleton, j: number, x: number, y: number): number {
	const { space } = prepared.valleys;
	if (!space) return segmentDistanceOnMap(prepared, j, x, y);
	if (x !== soughtX || y !== soughtY) {
		placeOf((soughtX = x), (soughtY = y), sought);
	}
	const d2 = segmentDistance2(space, j, sought[0], sought[1], sought[2]);
	scratchT = spaceT;
	return Math.sqrt(d2);
}

/** The same where the lines lie on a map. Apart, and so small enough to be inlined where it is asked for in a loop. */
function segmentDistanceOnMap(prepared: PreparedSkeleton, j: number, x: number, y: number): number {
	const lines = prepared.valleys;
	const scratchKx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	const qx = prepared.globe ? x - 360 * Math.round((x - lines.x[j]!) / 360) : x;
	const ax = (lines.x[j]! - qx) * scratchKx;
	const ay = (lines.y[j]! - y) * KM_PER_DEGREE;
	const sx = (lines.x[j + 1]! - lines.x[j]!) * scratchKx;
	const sy = (lines.y[j + 1]! - lines.y[j]!) * KM_PER_DEGREE;
	const length2 = sx * sx + sy * sy;
	let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
	t = t < 0 ? 0 : t > 1 ? 1 : t;
	scratchT = t;
	return hypot(ax + t * sx, ay + t * sy);
}

/** The place nearest (x, y) on segment `j` of valley `c`. */
function placeAt(
	prepared: PreparedSkeleton,
	c: number,
	j: number,
	x: number,
	y: number
): ValleyPlace {
	const lines = prepared.valleys;
	const first = lines.curveFirst[c]!;
	const last = lines.curveFirst[c + 1]! - 1;
	const distance = segmentDistance(prepared, j, x, y);
	const t = scratchT;
	return {
		along: interpolate(lines.along, j, t),
		distance,
		floor: interpolate(lines.floor!, j, t),
		end: (j === first && t === 0) || (j === last - 1 && t === 1)
	};
}

/**
 * Valley `c`'s inner channel from `from` to `to` km along it, as [x, y]
 * positions in the curve's frame: the line the elevation function cuts its
 * channel along, offset from the curve within the floor. Every sample of the
 * curve between the two is kept, so the line follows each bend.
 */
export function valleyChannel(
	prepared: PreparedSkeleton,
	c: number,
	from: number,
	to: number
): [number, number][] {
	const lines = prepared.valleys;
	const first = lines.curveFirst[c]!;
	const last = lines.curveFirst[c + 1]! - 1;
	if (last <= first) return [];
	const length = lines.along[last]!;
	const a = Math.min(length, Math.max(0, Math.min(from, to)));
	const b = Math.min(length, Math.max(0, Math.max(from, to)));
	const out: [number, number][] = [];
	// The segment holding `s`, and where in it.
	const at = (s: number): [number, number] => {
		let j = first;
		while (j < last - 1 && lines.along[j + 1]! < s) j++;
		const span = lines.along[j + 1]! - lines.along[j]!;
		return [j, span > 0 ? Math.min(1, Math.max(0, (s - lines.along[j]!) / span)) : 0];
	};
	const [ja, ta] = at(a);
	const [jb, tb] = at(b);
	out.push(channelPoint(prepared, c, ja, ta));
	for (let j = ja + 1; j <= jb; j++) out.push(channelPoint(prepared, c, j, 0));
	out.push(channelPoint(prepared, c, jb, tb));
	if (from > to) out.reverse();
	return out;
}

/** The inner channel at `t` of segment `j` of valley `c`. */
function channelPoint(
	prepared: PreparedSkeleton,
	c: number,
	j: number,
	t: number
): [number, number] {
	const lines = prepared.valleys;
	const { seedWord } = prepared;
	if (lines.space) return channelPointInSpace(prepared, lines.space, c, j, t);
	const x = lines.x[j]! + (lines.x[j + 1]! - lines.x[j]!) * t;
	const y = lines.y[j]! + (lines.y[j + 1]! - lines.y[j]!) * t;
	const kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	const tx = (lines.x[j + 1]! - lines.x[j]!) * kx;
	const ty = (lines.y[j + 1]! - lines.y[j]!) * KM_PER_DEGREE;
	const tangent = hypot(tx, ty) || 1;
	const floor = interpolate(lines.floor!, j, t);
	const along = interpolate(lines.along, j, t) / LAB_KM;
	const wave = valueNoise2(along * 26, 2, seedWord + prepared.valleySalt[c]! * 51);
	// As `carve` cuts it: the channel sits `innerOffset` to the left of the
	// curve, its floor's roughness read where the channel is. A couple of
	// rounds settle where that is.
	const p = [0, 0, 0];
	let px = x;
	let py = y;
	for (let round = 0; round < 3; round++) {
		sphere(px, py, p);
		const roughness = 1 + 0.22 * noiseAt(p, 15 / LAB_KM, seedWord);
		const offset = 0.38 * floor * roughness * wave;
		px = x + (-ty / tangent) * (offset / kx);
		py = y + (tx / tangent) * (offset / KM_PER_DEGREE);
	}
	return [px, py];
}

/** The same on a cube-sphere. */
function channelPointInSpace(
	prepared: PreparedSkeleton,
	space: Places,
	c: number,
	j: number,
	t: number
): [number, number] {
	const lines = prepared.valleys;
	const { seedWord } = prepared;
	const sx = space.x[j + 1]! - space.x[j]!;
	const sy = space.y[j + 1]! - space.y[j]!;
	const sz = space.z[j + 1]! - space.z[j]!;
	const x = space.x[j]! + sx * t;
	const y = space.y[j]! + sy * t;
	const z = space.z[j]! + sz * t;
	// To the left along the ground.
	const nx = y * sz - z * sy;
	const ny = z * sx - x * sz;
	const nz = x * sy - y * sx;
	const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
	const floor = interpolate(lines.floor!, j, t);
	const along = interpolate(lines.along, j, t) / LAB_KM;
	const wave = valueNoise2(along * 26, 2, seedWord + prepared.valleySalt[c]! * 51);
	const p = [0, 0, 0];
	let [px, py, pz] = [x, y, z];
	for (let round = 0; round < 3; round++) {
		p[0] = px / POINT_TO_PLACE;
		p[1] = py / POINT_TO_PLACE;
		p[2] = pz / POINT_TO_PLACE;
		const roughness = 1 + 0.22 * noiseAt(p, 15 / LAB_KM, seedWord);
		const offset = (0.38 * floor * roughness * wave) / length;
		px = x + nx * offset;
		py = y + ny * offset;
		pz = z + nz * offset;
	}
	return onMap(px, py, pz, lines.x[j]!);
}
