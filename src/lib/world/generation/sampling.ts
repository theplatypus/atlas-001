import type { WorldExtent } from '../model/types.js';
import { arcDistance, extentArea, extentHeight, extentWidth, spansGlobe } from '../model/types.js';
import type { Rng } from './rng.js';

/** How points are placed: `poisson` for new worlds, `dart` for those saved before it. */
export type Sampler = 'poisson' | 'dart';

export interface SampleOptions {
	sampler: Sampler;
	extent: WorldExtent;
	/** Target number of points. Fewer may be returned when spacing is tight. */
	count: number;
	/** Minimum distance between two points, in world units. 0 = derive it. */
	minSpacing: number;
	/** Candidates tried per point: before giving up on it, or around it. */
	attemptsPerPoint: number;
	/** Keep points away from the world border by this margin. */
	margin: number;
}

/** Where points may be placed: the extent less its margin. */
interface Bounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
	/** A planet: longitude wraps, and distances are measured along the surface. */
	wraps: boolean;
}

const RAD = Math.PI / 180;

/** The part of a planet no further than `limit` degrees from the equator; a bounded world whole. */
export function withinLatitude(extent: WorldExtent, limit: number): WorldExtent {
	if (!spansGlobe(extent)) return extent;
	return {
		...extent,
		minY: Math.max(extent.minY, -limit),
		maxY: Math.min(extent.maxY, limit)
	};
}

/** Well-spread points, at least a minimum spacing apart, in the order they were placed. */
export function sampleSpacedPoints(rng: Rng, options: SampleOptions): [number, number][] {
	const { extent, count, margin } = options;
	const wraps = spansGlobe(extent);
	// A planet has no left or right edge to keep away from, nor any at a pole.
	const marginX = wraps ? 0 : margin;
	const bounds: Bounds = {
		minX: extent.minX + marginX,
		minY: extent.minY + (wraps && extent.minY <= -90 ? 0 : margin),
		maxX: extent.maxX - marginX,
		maxY: extent.maxY - (wraps && extent.maxY >= 90 ? 0 : margin),
		wraps
	};
	if (count <= 0 || bounds.maxX <= bounds.minX || bounds.maxY <= bounds.minY) return [];
	return options.sampler === 'dart'
		? throwDarts(rng, bounds, options)
		: poissonDisc(rng, bounds, options);
}

/**
 * Spacing of the Poisson-disc sampler over the square root of the area per
 * point, and how far past the edge of a region its points take room, in
 * spacings: a point near the edge needs less of the region than one inside.
 * Calibrated so filling a preset places 2% to 10% more points than asked for
 * (docs/binary-world-format/measurements.md).
 */
const POISSON_SPACING = 0.76;
const EDGE_ROOM = 0.55;

/** How much closer the points are placed when a fill came short of the count. */
const TIGHTEN = 0.95;

/**
 * Exactly `count` points, unless a minimum spacing above the one the count
 * calls for leaves no room for them.
 *
 * The world is filled at a spacing that takes slightly more points than asked
 * for, and the surplus is dropped at random, which keeps the rest evenly
 * spread where stopping at the count would leave a corner empty. A smaller
 * minimum spacing changes nothing: the points are already further apart.
 */
function poissonDisc(rng: Rng, bounds: Bounds, options: SampleOptions): [number, number][] {
	const { count, minSpacing, attemptsPerPoint } = options;
	let spacing = Math.max(fillingSpacing(bounds, count), minSpacing);
	let points = fillPoissonDisc(rng, bounds, spacing, attemptsPerPoint);
	while (points.length < count && spacing > minSpacing) {
		spacing = Math.max(spacing * TIGHTEN, minSpacing);
		points = fillPoissonDisc(rng, bounds, spacing, attemptsPerPoint);
	}
	return keepAtRandom(rng, points, count);
}

/** The spacing at which a filled world holds slightly more than `count` points. */
function fillingSpacing({ minX, minY, maxX, maxY, wraps }: Bounds, count: number): number {
	const width = maxX - minX;
	const share = POISSON_SPACING ** 2 / count;
	// A planet's area is that of the ground, in square degrees; it has no edge.
	if (wraps)
		return Math.sqrt((share * width * (Math.sin(maxY * RAD) - Math.sin(minY * RAD))) / RAD);
	// spacing² = share · (width + e·spacing) · (height + e·spacing)
	const height = maxY - minY;
	const a = 1 - share * EDGE_ROOM ** 2;
	const b = share * EDGE_ROOM * (width + height);
	return (b + Math.sqrt(b * b + 4 * a * share * width * height)) / (2 * a);
}

/**
 * Poisson-disc sampling after Bridson (2007), "Fast Poisson Disk Sampling in
 * Arbitrary Dimensions": from a first point, grow outwards by trying
 * candidates between one and two spacings from a point already placed, until
 * no point has room left around it. Its time is linear in the points placed.
 */
function fillPoissonDisc(
	rng: Rng,
	bounds: Bounds,
	spacing: number,
	attempts: number
): [number, number][] {
	const { minX, minY, maxX, maxY, wraps } = bounds;

	// One cell is at least `spacing` wide, so conflicts lie in the rows either
	// side, and as many columns away as the spacing spans in longitude.
	const cols = Math.max(1, Math.floor((maxX - minX) / spacing));
	const rows = Math.max(1, Math.floor((maxY - minY) / spacing));
	const cellW = (maxX - minX) / cols;
	const cellH = (maxY - minY) / rows;
	const grid = new Map<number, [number, number][]>();
	const colOf = (x: number): number => Math.min(cols - 1, Math.floor((x - minX) / cellW));
	const rowOf = (y: number): number => Math.min(rows - 1, Math.floor((y - minY) / cellH));

	const hasRoom = (x: number, y: number): boolean => {
		const cx = colOf(x);
		const cy = rowOf(y);
		const reach = wraps ? Math.ceil(longitudeSpan(spacing, y) / cellW) : 1;
		// Every column once at most, however far the reach goes round.
		const first = wraps && 2 * reach + 1 >= cols ? 0 : cx - reach;
		const last = wraps && 2 * reach + 1 >= cols ? cols - 1 : cx + reach;
		for (let row = Math.max(0, cy - 1); row <= Math.min(rows - 1, cy + 1); row++) {
			for (let col = first; col <= last; col++) {
				if (!wraps && (col < 0 || col >= cols)) continue;
				for (const p of grid.get(row * cols + ((col + cols) % cols)) ?? []) {
					const distance = wraps
						? arcDistance(p[0], p[1], x, y)
						: Math.sqrt((x - p[0]) ** 2 + (y - p[1]) ** 2);
					if (distance < spacing) return false;
				}
			}
		}
		return true;
	};

	const points: [number, number][] = [];
	const active: [number, number][] = [];
	const place = (point: [number, number]): void => {
		points.push(point);
		active.push(point);
		const key = rowOf(point[1]) * cols + colOf(point[0]);
		const cell = grid.get(key);
		if (cell) cell.push(point);
		else grid.set(key, [point]);
	};

	// Latitude by its sine on a planet, so no latitude is favoured.
	place([
		rng.range(minX, maxX),
		wraps
			? Math.asin(rng.range(Math.sin(minY * RAD), Math.sin(maxY * RAD))) / RAD
			: rng.range(minY, maxY)
	]);
	const around = wraps ? aroundOnSphere(bounds, spacing) : aroundOnPlane(spacing);
	while (active.length > 0) {
		const index = rng.int(active.length);
		const centre = active[index]!;
		let placed = false;
		for (let attempt = 0; attempt < attempts && !placed; attempt++) {
			const candidate = around(rng, centre);
			const [x, y] = candidate;
			if (x < minX || x > maxX || y < minY || y > maxY || !hasRoom(x, y)) continue;
			place(candidate);
			placed = true;
		}
		if (!placed) {
			active[index] = active[active.length - 1]!;
			active.pop();
		}
	}
	return points;
}

type Around = (rng: Rng, centre: [number, number]) => [number, number];

/** A point between one and two spacings away, uniform by area. */
function aroundOnPlane(spacing: number): Around {
	return (rng, [cx, cy]) => {
		const distance = spacing * Math.sqrt(rng.range(1, 4));
		const angle = rng.range(0, 2 * Math.PI);
		return [cx + distance * Math.cos(angle), cy + distance * Math.sin(angle)];
	};
}

/** The same along a sphere's surface: a bearing and an arc from the centre. */
function aroundOnSphere(bounds: Bounds, spacing: number): Around {
	const near = Math.cos(Math.min(spacing, 180) * RAD);
	const far = Math.cos(Math.min(2 * spacing, 180) * RAD);
	const width = bounds.maxX - bounds.minX;
	return (rng, [cx, cy]) => {
		const cosArc = rng.range(far, near);
		const sinArc = Math.sqrt(1 - cosArc * cosArc);
		const bearing = rng.range(0, 2 * Math.PI);
		const sinLat = Math.sin(cy * RAD);
		const cosLat = Math.cos(cy * RAD);
		const sinY = sinLat * cosArc + cosLat * sinArc * Math.cos(bearing);
		const turn = Math.atan2(Math.sin(bearing) * sinArc * cosLat, cosArc - sinLat * sinY) / RAD;
		const x = (((cx + turn - bounds.minX) % width) + width) % width;
		return [bounds.minX + x, Math.asin(Math.min(1, Math.max(-1, sinY))) / RAD];
	};
}

/** The most degrees of longitude an arc from latitude `y` can cross. */
function longitudeSpan(arc: number, y: number): number {
	// An arc that reaches a pole can come down at any longitude.
	if (Math.abs(y) + arc >= 90) return 180;
	return Math.asin(Math.sin(arc * RAD) / Math.cos(y * RAD)) / RAD;
}

/** `count` of the points, each as likely as another, in the order they came. */
function keepAtRandom(rng: Rng, points: [number, number][], count: number): [number, number][] {
	if (points.length <= count) return points;
	const indices = points.map((_, i) => i);
	for (let i = 0; i < count; i++) {
		const j = i + rng.int(indices.length - i);
		[indices[i], indices[j]] = [indices[j]!, indices[i]!];
	}
	return indices
		.slice(0, count)
		.sort((a, b) => a - b)
		.map((i) => points[i]!);
}

/**
 * Dart throwing with a minimum-distance rejection test: a random point is kept
 * if it is far enough from every other. Worlds saved before the Poisson-disc
 * sampler keep it, so their control points regenerate where they were: nothing
 * here may change what it draws.
 */
function throwDarts(rng: Rng, bounds: Bounds, options: SampleOptions): [number, number][] {
	const { extent, count, attemptsPerPoint } = options;
	const { minX, minY, maxX, maxY, wraps } = bounds;
	const spacing = options.minSpacing > 0 ? options.minSpacing : dartSpacing(extent, count);
	const spacingSq = spacing * spacing;

	/**
	 * Latitude drawn so points are spread evenly over the surface.
	 *
	 * Sampling latitude uniformly puts as many points in the narrow band near a
	 * pole as in the wide one at the equator, so a planet ends up with its
	 * generators bunched at the top and bottom. Drawing the sine of the latitude
	 * uniformly instead gives an equal-area spread.
	 */
	const sinLow = Math.sin(minY * RAD);
	const sinHigh = Math.sin(maxY * RAD);
	const drawLatitude = (): number =>
		wraps ? Math.asin(rng.range(sinLow, sinHigh)) / RAD : rng.range(minY, maxY);

	// On a sphere, separation is measured along the surface, and two points
	// either side of the antimeridian are neighbours.
	const tooClose = (ax: number, ay: number, bx: number, by: number): boolean =>
		wraps
			? arcDistance(ax, ay, bx, by) < spacing
			: (bx - ax) * (bx - ax) + (by - ay) * (by - ay) < spacingSq;

	// Uniform grid accelerator: one cell is at least `spacing` wide, so only the
	// 3x3 neighbourhood of a candidate can hold a conflicting point.
	const cols = Math.max(1, Math.floor((maxX - minX) / spacing));
	const rows = Math.max(1, Math.floor((maxY - minY) / spacing));
	const cellW = (maxX - minX) / cols;
	const cellH = (maxY - minY) / rows;
	const grid = new Map<number, [number, number][]>();
	const cellKey = (cx: number, cy: number): number => cy * cols + cx;

	const points: [number, number][] = [];
	for (let i = 0; i < count; i++) {
		for (let attempt = 0; attempt < attemptsPerPoint; attempt++) {
			const x = rng.range(minX, maxX);
			const y = drawLatitude();
			const cx = Math.min(cols - 1, Math.floor((x - minX) / cellW));
			const cy = Math.min(rows - 1, Math.floor((y - minY) / cellH));
			let ok = true;
			// Near the poles a cell is far narrower than `spacing` in longitude,
			// so the 3x3 neighbourhood is widened to cover the same ground.
			const reach = wraps
				? Math.min(cols, Math.ceil(1 / Math.max(Math.cos((y * Math.PI) / 180), 1e-3)))
				: 1;
			for (let dy = -1; dy <= 1 && ok; dy++) {
				for (let dx = -reach; dx <= reach && ok; dx++) {
					const ny = cy + dy;
					if (ny < 0 || ny >= rows) continue;
					let nx = cx + dx;
					if (nx < 0 || nx >= cols) {
						if (!wraps) continue;
						nx = ((nx % cols) + cols) % cols;
					}
					for (const p of grid.get(cellKey(nx, ny)) ?? []) {
						if (tooClose(p[0], p[1], x, y)) {
							ok = false;
							break;
						}
					}
				}
			}
			if (!ok) continue;
			const point: [number, number] = [x, y];
			points.push(point);
			const key = cellKey(cx, cy);
			const bucket = grid.get(key);
			if (bucket) bucket.push(point);
			else grid.set(key, [point]);
			break;
		}
	}
	return points;
}

/**
 * Spacing that a well-spread set of `count` points would naturally have,
 * scaled down so dart throwing can actually place them all.
 */
export function dartSpacing(extent: WorldExtent, count: number): number {
	if (count <= 0) return 0;
	return 0.65 * Math.sqrt(extentArea(extent) / count);
}

export function extentDiagonal(extent: WorldExtent): number {
	const w = extentWidth(extent);
	const h = extentHeight(extent);
	return Math.sqrt(w * w + h * h);
}
