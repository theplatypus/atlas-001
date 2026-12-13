import { hashString } from '../generation/rng.js';
import { spansGlobe } from '../model/types.js';
import type { WorldExtent } from '../model/types.js';
import { KM_PER_DEGREE as KM_PER_DEGREE_SHARED } from './domain.js';
import { MIN_SPACING_KM } from './points.js';
import { smoothstep as sharedSmoothstep } from '../generation/noise.js';
import type { CurveSet, SkeletonCurves } from './curves.js';
import { valueNoise2 as sharedNoise2, valueNoise3 as sharedNoise3 } from './valueNoise.js';

/**
 * Elevation from the skeleton: the mountain-lab model in world units.
 *
 * Each curve is a Catmull–Rom spline through its anchors, bent between them
 * by seeded noise. The high ground rises to the ridges; every valley carves
 * it down to its bed with the lab's cross-section, and the lowest result
 * wins. All lengths are in km. The lab's square is about 47 km across: its
 * trunk, a 0.022-wide floor and 0.19-wide walls, is a valley draining about
 * 2,000 km² with a 1 km floor half-width and 9 km walls.
 */

// Imports read once into module constants: hot loops then do not go through
// the live bindings a module loader may implement as property reads.
const KM_PER_DEGREE = KM_PER_DEGREE_SHARED;
const valueNoise2 = sharedNoise2;
const valueNoise3 = sharedNoise3;
const smoothstep = sharedSmoothstep;

/** The lab's unit square, in km. */
export const LAB_KM = 47;
const EARTH_RADIUS_KM = 6371;

/** Hydraulic geometry: floor half-width and wall width of a valley draining `TRUNK_AREA`. */
const TRUNK_AREA = 2000;
const FLOOR_HALF_WIDTH = 1;
const WALL_WIDTH = 9;
const MAX_FLOOR_HALF_WIDTH = 6;
const MAX_WALL_WIDTH = 30;
/**
 * How floors and walls narrow up the tree, as powers of the area drained. The
 * lab's side valleys keep 0.26–0.8 of its trunk's floor and 0.4–0.8 of its
 * walls while draining a tenth or less of its area: they narrow more slowly
 * than a river's channel would. See docs/relief-skeleton/calibration.md.
 */
const FLOOR_EXPONENT = 0.35;
const WALL_EXPONENT = 0.2;
/**
 * Valleys are sampled at an eighth of the floor's half-width, or this,
 * whichever is larger; on a coarser skeleton, this times as much coarser.
 */
const MIN_STEP_KM = 0.5;
/** Ridges only shape the broad high ground round them: they are sampled more coarsely. */
const RIDGE_STEP_KM = 2;

/** The share of a crest's relief the ground keeps far from any ridge: the lab's 0.4. */
export const HIGH_SHARE = 0.4;
/** From this share of a crest's relief, the high ground eases towards the crest. */
const CREST_KNEE = 0.8;
/** The spread of the high ground round a ridge and the farthest a ridge is looked for, in lab units. */
const RIDGE_SPREAD = 0.012;
const RIDGE_REACH = 0.27;
/** A valley's floor rises this much (m) to its edges, and its inner channel is this deep. */
const FLOOR_RISE = 20;
const FLOOR_NOISE = 22;
const CHANNEL_DEPTH = 22;
/**
 * Glaciers widen the floor and the walls by up to these shares, and raise
 * the flank exponent by up to this: a trough half as wide again as the
 * river's valley, its ground a third of the way out barely risen.
 */
const GLACIAL_WIDENING = 0.8;
const GLACIAL_WALL_WIDENING = 0.5;
const GLACIAL_EXPONENT = 3;

/** Index buckets this wide, times as much as the skeleton is coarser. */
const BUCKET_KM = 8;
/** Segments per run the index holds. */
const CHUNK_SEGMENTS = 8;

export interface EvaluateOptions {
	extent: WorldExtent;
	seed: string;
	/** How far curves bend between their anchors, 0 to 1. */
	variation: number;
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
	spans: Spans;
	index: BucketIndex;
}

/** Runs of a few samples along a curve: what the index holds. */
interface Spans {
	count: number;
	first: Int32Array;
	last: Int32Array;
	curve: Int32Array;
	minX: Float64Array;
	maxX: Float64Array;
	minY: Float64Array;
	maxY: Float64Array;
	/** How far from the span its curve reaches, km. */
	reach: Float32Array;
}

interface Scratch {
	/** Spans near the query, and their boxes' squared distances. */
	candidates: Int32Array;
	candidateBox: Float64Array;
	/** Per valley: an upper bound on its squared distance, from its samples. */
	bound: Float64Array;
	stamp: Int32Array;
	query: number;
	touched: Int32Array;
	bestD2: Float64Array;
	bestSegment: Int32Array;
	bestT: Float64Array;
	bestQx: Float64Array;
}

/** Prepares the stored skeleton: once per world, or after an edit. */
export function prepareSkeleton(
	curves: SkeletonCurves,
	options: EvaluateOptions
): PreparedSkeleton {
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
	const valleys = samplePolylines(
		v,
		extent,
		globe,
		seedWord,
		variation,
		labKm,
		(c, a, b, t, sample) => {
			// Area grows geometrically downstream; beds and ice linearly.
			const areaA = Math.max(1e-3, v.area[a]!);
			const areaB = Math.max(1e-3, v.area[b]!);
			sample.area = Math.exp(Math.log(areaA) + (Math.log(areaB) - Math.log(areaA)) * t);
			sample.glacial = v.glacial[a]! + (v.glacial[b]! - v.glacial[a]!) * t;
			sample.order = v.order[c]!;
		}
	);
	const ridges = samplePolylines(curves.ridges, extent, globe, seedWord, variation, labKm);
	const largest = Math.max(1, valleyCount);
	const largestBucket = Math.max(1, fullestBucket(valleys.index), fullestBucket(ridges.index));
	return {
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
			bound: new Float64Array(largest),
			stamp: new Int32Array(largest),
			query: 0,
			touched: new Int32Array(largest),
			bestD2: new Float64Array(largest),
			bestSegment: new Int32Array(largest),
			bestT: new Float64Array(largest),
			bestQx: new Float64Array(largest)
		}
	};
}

interface SampleAttributes {
	area: number;
	glacial: number;
	order: number;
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

function samplePolylines(
	set: CurveSet,
	extent: WorldExtent,
	globe: boolean,
	seedWord: number,
	variation: number,
	labKm: number,
	attributes?: (curve: number, a: number, b: number, t: number, out: SampleAttributes) => void
): Polylines {
	const curveCount = set.offsets.length - 1;
	const xs: number[] = [];
	const ys: number[] = [];
	const zs: number[] = [];
	const ts: number[] = [];
	// Per sample: its span's first anchor, and its place within the span.
	const anchorOf: number[] = [];
	const spanStep: number[] = [];
	const spanSteps: number[] = [];
	const spanFirst: number[] = [];
	const spanLast: number[] = [];
	const spanCurve: number[] = [];
	const curveFirst = new Int32Array(curveCount + 1);
	const sample: SampleAttributes = { area: 0, glacial: 0, order: 1 };
	const px: number[] = [];
	for (let c = 0; c < curveCount; c++) {
		curveFirst[c] = xs.length;
		const from = set.offsets[c]!;
		const to = set.offsets[c + 1]!;
		const n = to - from;
		if (n < 2) continue;
		// Unwrapped longitudes, so a curve crossing the antimeridian stays whole.
		px.length = 0;
		for (let k = 0; k < n; k++) {
			let x = set.x[from + k]!;
			if (globe && k > 0) x -= 360 * Math.round((x - px[k - 1]!) / 360);
			px.push(x);
		}
		for (let i = 0; i < n - 1; i++) {
			const ia = Math.max(0, i - 1);
			const id = Math.min(n - 1, i + 2);
			const ax = px[ia]!;
			const ay = set.y[from + ia]!;
			const bx = px[i]!;
			const by = set.y[from + i]!;
			const cx = px[i + 1]!;
			const cy = set.y[from + i + 1]!;
			const dx = px[id]!;
			const dy = set.y[from + id]!;
			const kx = KM_PER_DEGREE * Math.cos((((by + cy) / 2) * Math.PI) / 180);
			const spanKm = Math.hypot((cx - bx) * kx, (cy - by) * KM_PER_DEGREE);
			let step = (attributes ? MIN_STEP_KM : RIDGE_STEP_KM) * (labKm / LAB_KM);
			if (attributes) {
				attributes(c, from + i, from + i + 1, 0, sample);
				step = Math.max(step, valleyWidths(sample.area).floor / 8);
			}
			const m = Math.max(1, Math.ceil(spanKm / step));
			spanFirst.push(xs.length);
			spanCurve.push(c);
			for (let k = 0; k < m; k++) {
				const t = k / m;
				xs.push(catmullRom(ax, bx, cx, dx, t));
				ys.push(catmullRom(ay, by, cy, dy, t));
				zs.push(set.z[from + i]! + (set.z[from + i + 1]! - set.z[from + i]!) * t);
				ts.push(t);
				anchorOf.push(from + i);
				spanStep.push(k);
				spanSteps.push(m);
			}
			spanLast.push(xs.length);
		}
		xs.push(px[n - 1]!);
		ys.push(set.y[to - 1]!);
		zs.push(set.z[to - 1]!);
		ts.push(1);
		anchorOf.push(to - 2);
		spanStep.push(0);
		spanSteps.push(1);
	}
	curveFirst[curveCount] = xs.length;
	const count = xs.length;
	const x = Float64Array.from(xs);
	const y = Float64Array.from(ys);
	const z = Float32Array.from(zs);
	const along = new Float32Array(count);

	// Bends: along the normal, tapering to nothing at every anchor (lab §4).
	if (variation > 0) {
		const offsetX = new Float64Array(count);
		const offsetY = new Float64Array(count);
		for (let c = 0; c < curveCount; c++) {
			const first = curveFirst[c]!;
			const last = curveFirst[c + 1]! - 1;
			const salt = set.salt[c]! ^ seedWord;
			let distance = 0;
			for (let j = first; j <= last; j++) {
				const kx = KM_PER_DEGREE * Math.cos((y[j]! * Math.PI) / 180);
				if (j > first) {
					distance += Math.hypot((x[j]! - x[j - 1]!) * kx, (y[j]! - y[j - 1]!) * KM_PER_DEGREE);
				}
				const k = spanStep[j]!;
				if (k === 0 || j === first || j === last) continue;
				const a = anchorOf[j]!;
				const spanKm = Math.hypot(
					(set.x[a + 1]! - set.x[a]! - 360 * Math.round((set.x[a + 1]! - set.x[a]!) / 360)) * kx,
					(set.y[a + 1]! - set.y[a]!) * KM_PER_DEGREE
				);
				const scale = Math.min(0.23 * labKm, spanKm);
				const tx = (x[j + 1]! - x[j - 1]!) * kx;
				const ty = (y[j + 1]! - y[j - 1]!) * KM_PER_DEGREE;
				const tangent = Math.hypot(tx, ty);
				if (tangent < 1e-9) continue;
				const taper = Math.sin((Math.PI * k) / spanSteps[j]!) ** 2;
				const d = distance / labKm;
				const bends =
					0.13 * valueNoise2(d * 13, 1.3, salt) +
					0.04 * valueNoise2(d * 33, 3.8, salt) +
					0.012 * valueNoise2(d * 69, 6.1, salt);
				const offset = (variation * taper * scale * bends) / tangent;
				offsetX[j] = (-ty * offset) / kx;
				offsetY[j] = (tx * offset) / KM_PER_DEGREE;
			}
		}
		for (let j = 0; j < count; j++) {
			x[j] = x[j]! + offsetX[j]!;
			y[j] = y[j]! + offsetY[j]!;
		}
	}

	const curveLength = new Float32Array(curveCount);
	for (let c = 0; c < curveCount; c++) {
		const first = curveFirst[c]!;
		const last = curveFirst[c + 1]! - 1;
		let distance = 0;
		for (let j = first; j <= last; j++) {
			if (j > first) {
				const kx = KM_PER_DEGREE * Math.cos((((y[j]! + y[j - 1]!) / 2) * Math.PI) / 180);
				distance += Math.hypot((x[j]! - x[j - 1]!) * kx, (y[j]! - y[j - 1]!) * KM_PER_DEGREE);
			}
			along[j] = distance;
		}
		curveLength[c] = distance;
	}

	const polylines: Polylines = {
		count,
		curveFirst,
		x,
		y,
		z,
		along,
		spans: undefined as unknown as Spans,
		index: undefined as unknown as BucketIndex
	};
	const reachOfSample = new Float32Array(count);
	if (attributes) {
		const head = new Float32Array(count);
		const floor = new Float32Array(count);
		const wall = new Float32Array(count);
		const glacial = new Float32Array(count);
		const p = [0, 0, 0];
		for (let c = 0; c < curveCount; c++) {
			const first = curveFirst[c]!;
			const last = curveFirst[c + 1]! - 1;
			const length = curveLength[c]! || 1;
			for (let j = first; j <= last; j++) {
				const a = anchorOf[j]!;
				attributes(c, a, a + 1, ts[j]!, sample);
				head[j] = along[j]! / length;
				const widths = valleyWidths(sample.area);
				sphere(x[j]!, y[j]!, p);
				const taper = 1 - (0.93 - 0.53 * trunkness(sample.order)) * head[j]!;
				const f =
					widths.floor *
					taper *
					(1 + GLACIAL_WIDENING * sample.glacial) *
					(1 + variation * 0.7 * noiseAt(p, 8 / LAB_KM, seedWord + 57));
				const w =
					widths.wall *
					(1 + GLACIAL_WALL_WIDENING * sample.glacial) *
					(1 + variation * 0.32 * noiseAt(p, 7 / LAB_KM, seedWord + 83));
				floor[j] = Math.max(0.01, f);
				wall[j] = Math.max(0.05, w);
				glacial[j] = sample.glacial;
				// The lab's reach, with room for roughness and the walls' side noise.
				reachOfSample[j] = floor[j]! * 1.22 * 1.22 + wall[j]! * 1.25 * 1.21;
			}
		}
		polylines.head = head;
		polylines.floor = floor;
		polylines.wall = wall;
		polylines.glacial = glacial;
	} else {
		reachOfSample.fill(RIDGE_REACH * labKm);
	}

	// What the index holds: runs of a few segments, so that the box of the
	// run nearest a query rules out most of the others.
	const chunkFirst: number[] = [];
	const chunkLast: number[] = [];
	const chunkCurve: number[] = [];
	for (let k = 0; k < spanFirst.length; k++) {
		for (let j = spanFirst[k]!; j < spanLast[k]!; j += CHUNK_SEGMENTS) {
			chunkFirst.push(j);
			chunkLast.push(Math.min(spanLast[k]!, j + CHUNK_SEGMENTS));
			chunkCurve.push(spanCurve[k]!);
		}
	}
	const spanCount = chunkFirst.length;
	const spans: Spans = {
		count: spanCount,
		first: Int32Array.from(chunkFirst),
		last: Int32Array.from(chunkLast),
		curve: Int32Array.from(chunkCurve),
		minX: new Float64Array(spanCount),
		maxX: new Float64Array(spanCount),
		minY: new Float64Array(spanCount),
		maxY: new Float64Array(spanCount),
		reach: new Float32Array(spanCount)
	};
	for (let s = 0; s < spanCount; s++) {
		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		let reach = 0;
		for (let j = spans.first[s]!; j <= spans.last[s]!; j++) {
			minX = Math.min(minX, x[j]!);
			maxX = Math.max(maxX, x[j]!);
			minY = Math.min(minY, y[j]!);
			maxY = Math.max(maxY, y[j]!);
			reach = Math.max(reach, reachOfSample[j]!);
		}
		spans.minX[s] = minX;
		spans.maxX[s] = maxX;
		spans.minY[s] = minY;
		spans.maxY[s] = maxY;
		spans.reach[s] = reach;
	}
	polylines.spans = spans;
	polylines.index = buildIndex(extent, globe, spans, BUCKET_KM * (labKm / LAB_KM));
	return polylines;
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
}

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
	for (let r = 0; r < rows; r++) {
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
		items: new Int32Array(0)
	};
	const counts = new Int32Array(rowStart[rows]!);
	for (let s = 0; s < spans.count; s++)
		forEachBucket(index, spans, s, (b) => {
			counts[b] = counts[b]! + 1;
		});
	let total = 0;
	for (let b = 0; b < counts.length; b++) {
		index.starts[b] = total;
		total += counts[b]!;
	}
	index.starts[counts.length] = total;
	index.items = new Int32Array(total);
	const fill = index.starts.slice(0, counts.length);
	for (let s = 0; s < spans.count; s++) {
		forEachBucket(index, spans, s, (b) => {
			index.items[fill[b]!] = s;
			fill[b] = fill[b]! + 1;
		});
	}
	return index;
}

function forEachBucket(
	index: BucketIndex,
	spans: Spans,
	s: number,
	visit: (bucket: number) => void
): void {
	const reach = spans.reach[s]!;
	const reachY = reach / KM_PER_DEGREE;
	const r0 = Math.max(0, Math.floor((spans.minY[s]! - reachY - index.minY) / index.rowHeight));
	const r1 = Math.min(
		index.rows - 1,
		Math.floor((spans.maxY[s]! + reachY - index.minY) / index.rowHeight)
	);
	for (let r = r0; r <= r1; r++) {
		// The row's poleward edge, where a km spans the most longitude.
		const south = index.minY + r * index.rowHeight;
		const edge = Math.max(Math.abs(south), Math.abs(south + index.rowHeight));
		const kx = KM_PER_DEGREE * Math.max(0.01, Math.cos((Math.min(90, edge) * Math.PI) / 180));
		const reachX = reach / kx;
		const width = index.columnWidth[r]!;
		const n = index.columns[r]!;
		let c0 = Math.floor((spans.minX[s]! - reachX - index.minX) / width);
		let c1 = Math.floor((spans.maxX[s]! + reachX - index.minX) / width);
		if (index.wrap) {
			if (c1 - c0 + 1 >= n) {
				c0 = 0;
				c1 = n - 1;
			}
			for (let c = c0; c <= c1; c++) visit(index.rowStart[r]! + (((c % n) + n) % n));
		} else {
			c0 = Math.max(0, c0);
			c1 = Math.min(n - 1, c1);
			for (let c = c0; c <= c1; c++) visit(index.rowStart[r]! + c);
		}
	}
}

function fullestBucket(index: BucketIndex): number {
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
		const index = lines.index;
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
	base: number
): number {
	const { variation, seedWord, labKm } = prepared;
	const kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	sphere(x, y, point);

	// The high ground: the crests near ridges, a share of them far away.
	const ridge = nearestRidge(prepared, x, y, kx);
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
	const texture =
		0.113 * noiseAt(point, 7 / labKm, seedWord) +
		0.05 * noiseAt(point, 19 / labKm, seedWord) +
		0.017 * noiseAt(point, 56 / labKm, seedWord);
	const relief = Math.max(0, crestZ - base);
	// Never above the crest: the peaks are the ridges'.
	const high = base + relief * belowCrest(HIGH_SHARE + (1 - HIGH_SHARE) * crest * near + texture);
	return carve(prepared, x, y, kx, high);
}

/**
 * A share of the crest's relief, eased below 1 from CREST_KNEE on: a hard
 * cap would leave flat tops where the crests and their noise add up.
 */
function belowCrest(share: number): number {
	if (share <= CREST_KNEE) return share;
	return CREST_KNEE + (1 - CREST_KNEE) * Math.tanh((share - CREST_KNEE) / (1 - CREST_KNEE));
}

/** The high ground at (x, y) carved by every valley that reaches it: the lowest wins. */
function carve(prepared: PreparedSkeleton, x: number, y: number, kx: number, high: number): number {
	const lines = prepared.valleys;
	const bucket = bucketAt(lines.index, x, y);
	if (bucket < 0) return high;
	const scratch = prepared.scratch;
	const query = ++scratch.query;
	let touched = 0;
	const { spans, index } = lines;
	const lx = lines.x;
	const ly = lines.y;
	// First the spans within reach, and for each valley the distance to its
	// nearest sample among them: a bound the nearest point cannot exceed.
	let candidates = 0;
	for (let k = index.starts[bucket]!; k < index.starts[bucket + 1]!; k++) {
		const s = index.items[k]!;
		const qx = frameX(prepared, spans, s, x);
		const ex = Math.max(0, spans.minX[s]! - qx, qx - spans.maxX[s]!) * kx;
		const ey = Math.max(0, spans.minY[s]! - y, y - spans.maxY[s]!) * KM_PER_DEGREE;
		const box = ex * ex + ey * ey;
		const reach = spans.reach[s]!;
		if (box > reach * reach) continue;
		const c = spans.curve[s]!;
		if (scratch.stamp[c] !== query) {
			scratch.stamp[c] = query;
			scratch.bestD2[c] = Infinity;
			scratch.bound[c] = Infinity;
			scratch.touched[touched++] = c;
		}
		const j = spans.first[s]!;
		const l = spans.last[s]!;
		const dx = (lx[j]! - qx) * kx;
		const dy = (ly[j]! - y) * KM_PER_DEGREE;
		const ex2 = (lx[l]! - qx) * kx;
		const ey2 = (ly[l]! - y) * KM_PER_DEGREE;
		const sampled = Math.min(dx * dx + dy * dy, ex2 * ex2 + ey2 * ey2);
		if (sampled < scratch.bound[c]!) scratch.bound[c] = sampled;
		scratch.candidates[candidates] = s;
		scratch.candidateBox[candidates++] = box;
	}
	// Then the segments of the spans that may hold something nearer.
	for (let k = 0; k < candidates; k++) {
		const s = scratch.candidates[k]!;
		const c = spans.curve[s]!;
		const box = scratch.candidateBox[k]!;
		if (box > scratch.bound[c]! || box >= scratch.bestD2[c]!) continue;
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
	if (touched === 0) return high;

	const { seedWord } = prepared;
	const roughness = 1 + 0.22 * noiseAt(point, 15 / LAB_KM, seedWord);
	const sideNoise = noiseAt(point, 5 / LAB_KM, seedWord + 101);
	const floorNoise = noiseAt(point, 42 / LAB_KM, seedWord + 763);
	const floor = lines.floor!;
	const wall = lines.wall!;
	const head = lines.head!;
	const glacial = lines.glacial!;
	let h = high;
	for (let k = 0; k < touched; k++) {
		const c = scratch.touched[k]!;
		const j = scratch.bestSegment[c]!;
		const t = scratch.bestT[c]!;
		const qx = scratch.bestQx[c]!;
		const d = Math.sqrt(scratch.bestD2[c]!);
		const w = interpolate(floor, j, t) * roughness;
		const tx = (lx[j + 1]! - lx[j]!) * kx;
		const ty = (ly[j + 1]! - ly[j]!) * KM_PER_DEGREE;
		// The query relative to its projection: how far to which side it is.
		const rx = (qx - (lx[j]! + (lx[j + 1]! - lx[j]!) * t)) * kx;
		const ry = (y - (ly[j]! + (ly[j + 1]! - ly[j]!) * t)) * KM_PER_DEGREE;
		const tangent = Math.hypot(tx, ty) || 1;
		const lateral = (tx * ry - ty * rx) / tangent;
		// The side, eased from one wall to the other across the floor, so that
		// beyond a valley's ends, where the sides meet, nothing jumps.
		let side = Math.max(-1, Math.min(1, lateral / Math.max(w, 0.2)));
		side = side * (1.5 - 0.5 * side * side);
		const wallWidth = interpolate(wall, j, t) * (1 + side * 0.21 * sideNoise);
		const across = Math.max(0, (d - w) / wallWidth);
		if (across >= 1) continue;
		const bed0 = interpolate(lines.z, j, t);
		const along = interpolate(lines.along, j, t) / LAB_KM;
		const up = interpolate(head, j, t);
		const ice = interpolate(glacial, j, t);
		const salt = prepared.valleySalt[c]!;
		// Each wall has gullies of its own, offset and warped uphill, for
		// sweeping, unequal interfluves.
		const phase =
			along * 18 + (side * d * 6) / LAB_KM + 1.4 * sidedNoise(salt, side, 7 / LAB_KM, 0);
		const wave = Math.abs(Math.sin(Math.PI * phase));
		const tributary = Math.abs(
			Math.sin(Math.PI * (phase * 1.83 + 0.8 * sidedNoise(salt, side, 12 / LAB_KM, 81)))
		);
		const spur = 0.48 + 0.4 * wave ** 0.75 + 0.12 * tributary;
		const trunk = trunkness(prepared.valleyOrder[c]!);
		const basin = prepared.valleyBasin[c]!;
		const exponent =
			0.63 + 0.65 * basin + 0.18 * up + (0.7 - (0.63 + 0.65 * basin + 0.18 * up)) * trunk;
		const flank = (1 - (1 - across) ** 2) ** (exponent + GLACIAL_EXPONENT * ice);
		const f = flank * (1 - (1 - spur) * (1 - across) ** 0.7);
		const floorEdge = Math.min(1, d / w);
		const innerOffset =
			0.38 * w * valueNoise2(along * 26, 2, seedWord + prepared.valleySalt[c]! * 51);
		const channel = (lateral - innerOffset) / (0.0015 * LAB_KM + 0.11 * w);
		const bed =
			bed0 +
			FLOOR_RISE * floorEdge +
			FLOOR_NOISE * floorNoise * floorEdge -
			CHANNEL_DEPTH * Math.exp(-channel * channel) * (1 - floorEdge);
		const value = bed + f * (high - bed);
		if (value < h) h = value;
	}
	return h;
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
	const middle = (spans.minX[s]! + spans.maxX[s]!) / 2;
	const dx = x - middle;
	return middle + dx - 360 * Math.round(dx / 360);
}

const ridgeResult = { distance2: Infinity, z: 0 };

function nearestRidge(
	prepared: PreparedSkeleton,
	x: number,
	y: number,
	kx: number
): { distance2: number; z: number } {
	ridgeResult.distance2 = Infinity;
	ridgeResult.z = 0;
	const lines = prepared.ridges;
	const bucket = bucketAt(lines.index, x, y);
	if (bucket < 0) return ridgeResult;
	const { spans, index } = lines;
	const scratch = prepared.scratch;
	// A bound from the spans' first samples, then segments only where it may be beaten.
	let bound = Infinity;
	let candidates = 0;
	for (let k = index.starts[bucket]!; k < index.starts[bucket + 1]!; k++) {
		const s = index.items[k]!;
		const qx = frameX(prepared, spans, s, x);
		const ex = Math.max(0, spans.minX[s]! - qx, qx - spans.maxX[s]!) * kx;
		const ey = Math.max(0, spans.minY[s]! - y, y - spans.maxY[s]!) * KM_PER_DEGREE;
		const box = ex * ex + ey * ey;
		const reach = spans.reach[s]!;
		if (box > reach * reach) continue;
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
				ridgeResult.z = lines.z[j]! + (lines.z[j + 1]! - lines.z[j]!) * t;
			}
		}
	}
	return ridgeResult;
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
	for (let s = lo; s < spans.count && spans.curve[s] === c; s++) {
		const qx = frameX(prepared, spans, s, x);
		const ex = Math.max(0, spans.minX[s]! - qx, qx - spans.maxX[s]!) * kx;
		const ey = Math.max(0, spans.minY[s]! - y, y - spans.maxY[s]!) * KM_PER_DEGREE;
		if (Math.hypot(ex, ey) >= bestDistance) continue;
		for (let j = spans.first[s]!; j < spans.last[s]!; j++) {
			const distance = segmentDistance(prepared, j, x, y);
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
			const moved = Math.hypot((qx - px) * kx, (y - py) * KM_PER_DEGREE);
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

/** The longitude scale, km per degree, of the last segmentDistance call. */
let scratchKx = 0;
/** Where on its segment the last segmentDistance call's nearest point lies. */
let scratchT = 0;

/** The distance, km, from (x, y) to segment `j` of the valley lines. */
function segmentDistance(prepared: PreparedSkeleton, j: number, x: number, y: number): number {
	const lines = prepared.valleys;
	scratchKx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	const qx = prepared.globe ? x - 360 * Math.round((x - lines.x[j]!) / 360) : x;
	const ax = (lines.x[j]! - qx) * scratchKx;
	const ay = (lines.y[j]! - y) * KM_PER_DEGREE;
	const sx = (lines.x[j + 1]! - lines.x[j]!) * scratchKx;
	const sy = (lines.y[j + 1]! - lines.y[j]!) * KM_PER_DEGREE;
	const length2 = sx * sx + sy * sy;
	let t = length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0;
	t = t < 0 ? 0 : t > 1 ? 1 : t;
	scratchT = t;
	return Math.hypot(ax + t * sx, ay + t * sy);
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
	const x = lines.x[j]! + (lines.x[j + 1]! - lines.x[j]!) * t;
	const y = lines.y[j]! + (lines.y[j + 1]! - lines.y[j]!) * t;
	const kx = KM_PER_DEGREE * Math.max(1e-3, Math.cos((y * Math.PI) / 180));
	const tx = (lines.x[j + 1]! - lines.x[j]!) * kx;
	const ty = (lines.y[j + 1]! - lines.y[j]!) * KM_PER_DEGREE;
	const tangent = Math.hypot(tx, ty) || 1;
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
