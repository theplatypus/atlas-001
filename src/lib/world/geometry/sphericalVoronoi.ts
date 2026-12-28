import { Delaunay } from 'd3-delaunay';
import type { Position } from './geometry.js';
import { hypot } from './hypot.js';
import { COORDINATE_DECIMALS } from './simplify.js';

/**
 * Voronoi cells on the sphere, for a planet's regions.
 *
 * Places are unit vectors here, three numbers each, and distances are along
 * the surface: nothing changes at the antimeridian or near a pole.
 */

export type Vector = readonly [number, number, number];

const RADIANS = Math.PI / 180;

export function unitVector(longitude: number, latitude: number): Vector {
	const lambda = longitude * RADIANS;
	const phi = latitude * RADIANS;
	const across = Math.cos(phi);
	return [across * Math.cos(lambda), across * Math.sin(lambda), Math.sin(phi)];
}

/** Longitude and latitude of a vector of any length but zero, in degrees. */
export function lonLatOf([x, y, z]: Vector): Position {
	return [Math.atan2(y, x) / RADIANS, Math.atan2(z, hypot(x, y)) / RADIANS];
}

/** Unit vectors, x,y,z after x,y,z, of sites given as longitude,latitude pairs. */
export function unitVectors(sites: Float64Array): Float64Array {
	const vectors = new Float64Array((sites.length / 2) * 3);
	for (let i = 0; i < sites.length / 2; i++) {
		vectors.set(unitVector(sites[2 * i]!, sites[2 * i + 1]!), 3 * i);
	}
	return vectors;
}

export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const cross = (a: Vector, b: Vector): Vector => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];

export function normalized([x, y, z]: Vector): Vector {
	const length = Math.sqrt(x * x + y * y + z * z);
	return [x / length, y / length, z / length];
}

const midpoint = (a: Vector, b: Vector): Vector =>
	normalized([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);

/** Angle between two unit vectors, in radians, exact for small ones too. */
function angle(a: Vector, b: Vector): number {
	const [x, y, z] = cross(a, b);
	return Math.atan2(Math.sqrt(x * x + y * y + z * z), dot(a, b));
}

/**
 * Sites and who neighbours whom among them: all it takes to find the nearest.
 * Plain arrays, so row kernels can be handed it on other threads.
 */
export interface SiteNet {
	/** Unit vectors, three numbers per site. */
	sites: Float64Array;
	/** Site `i`'s neighbours are entries `starts[i]` to `starts[i + 1] - 1`; one left out has none. */
	starts: Int32Array;
	/** Neighbouring sites, counter-clockwise as seen from outside. */
	neighbours: Int32Array;
}

/** The Delaunay triangulation of sites on the sphere, and with it their Voronoi cells. */
export interface SphericalDiagram extends SiteNet {
	/** Site indexes, three per triangle, counter-clockwise as seen from outside. */
	triangles: Int32Array;
	/** Circumcentres: a unit vector per triangle, where three cells meet. */
	centres: Float64Array;
	/**
	 * For each entry of `neighbours`, the triangle between that neighbour and
	 * the next one round. The border with a neighbour runs from the centre of
	 * the triangle before it to the centre of its own.
	 */
	corners: Int32Array;
}

/** Sites closer than this, in radians, are one: the later is left out. */
const SAME_SITE = 1e-9;

/**
 * The Delaunay triangulation of `sites`, unit vectors on the sphere.
 *
 * Seen from one of them, a stereographic projection lays the others on a
 * plane and keeps circles circles, so their planar Delaunay triangulation is
 * the sphere's; the edges of its hull make a triangle each with the site it
 * is seen from.
 *
 * Undefined where there is none: fewer than four distinct sites, or all of
 * them on one circle.
 */
export function sphericalDelaunay(sites: Float64Array): SphericalDiagram | undefined {
	const count = sites.length / 3;
	const triangles = sphericalTriangles(sites);
	if (!triangles) return undefined;
	const at = (i: number): Vector => [sites[3 * i]!, sites[3 * i + 1]!, sites[3 * i + 2]!];

	const centres = new Float64Array(triangles.length);
	for (let t = 0; t < triangles.length; t += 3) {
		const a = at(triangles[t]!);
		const b = at(triangles[t + 1]!);
		const c = at(triangles[t + 2]!);
		centres.set(
			normalized(
				cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])
			),
			t
		);
	}

	// Half-edge h runs from triangles[h] to the next corner of its triangle.
	const next = (h: number): number => (h % 3 === 2 ? h - 2 : h + 1);
	const previous = (h: number): number => (h % 3 === 0 ? h + 2 : h - 1);
	const byEnds = new Map<number, number>();
	const first = new Int32Array(count).fill(-1);
	const degree = new Int32Array(count);
	for (let h = 0; h < triangles.length; h++) {
		const from = triangles[h]!;
		byEnds.set(from * count + triangles[next(h)]!, h);
		if (first[from]! < 0) first[from] = h;
		degree[from] = degree[from]! + 1;
	}
	const starts = new Int32Array(count + 1);
	for (let i = 0; i < count; i++) starts[i + 1] = starts[i]! + degree[i]!;
	const neighbours = new Int32Array(triangles.length);
	const corners = new Int32Array(triangles.length);
	for (let i = 0; i < count; i++) {
		let h = first[i]!;
		for (let k = starts[i]!; k < starts[i + 1]!; k++) {
			neighbours[k] = triangles[next(h)]!;
			corners[k] = Math.floor(h / 3);
			h = byEnds.get(i * count + triangles[previous(h)]!)!;
		}
	}
	return { sites, starts, neighbours, triangles, centres, corners };
}

/**
 * The triangles alone, as `SphericalDiagram` lists them: enough to know which
 * sites are neighbours, for sites too many to work their cells out.
 */
export function sphericalTriangles(sites: Float64Array): Int32Array | undefined {
	const kept = distinctSites(sites);
	if (kept.length < 4) return undefined;
	const at = (i: number): Vector => [sites[3 * i]!, sites[3 * i + 1]!, sites[3 * i + 2]!];

	const pole = at(kept[0]!);
	const u = normalized(cross(Math.abs(pole[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], pole));
	const v = cross(pole, u);
	const flat = new Float64Array(2 * (kept.length - 1));
	const [px, py, pz] = pole;
	const [ux, uy, uz] = u;
	const [vx, vy, vz] = v;
	for (let k = 1; k < kept.length; k++) {
		const i = 3 * kept[k]!;
		const [x, y, z] = [sites[i]!, sites[i + 1]!, sites[i + 2]!];
		// The distance squared rather than 1 less the cosine, which loses all
		// its digits for a site close to the pole.
		const [gx, gy, gz] = [x - px, y - py, z - pz];
		const scale = 2 / (gx * gx + gy * gy + gz * gz);
		flat[2 * k - 2] = (x * ux + y * uy + z * uz) * scale;
		flat[2 * k - 1] = (x * vx + y * vy + z * vz) * scale;
	}
	// Set, though not in its types, where all the points are on one line.
	const planar = new Delaunay(flat) as Delaunay<number> & { collinear?: Int32Array };
	if (planar.collinear || planar.hull.length < 3) return undefined;

	const { hull } = planar;
	const triangles = new Int32Array(planar.triangles.length + 3 * hull.length);
	for (let k = 0; k < planar.triangles.length; k++) triangles[k] = kept[planar.triangles[k]! + 1]!;
	for (let k = 0; k < hull.length; k++) {
		// Wound the other way from the hull, or their centres land on the far
		// side of the sphere.
		const o = planar.triangles.length + 3 * k;
		triangles[o] = kept[hull[(k + 1) % hull.length]! + 1]!;
		triangles[o + 1] = kept[hull[k]! + 1]!;
		triangles[o + 2] = kept[0]!;
	}
	return triangles;
}

/**
 * The sites from the lowest to the highest. On a sphere heights are spread
 * evenly, so they are dealt into as many slices and hardly need sorting there.
 */
function byHeight(sites: Float64Array): Int32Array {
	const count = sites.length / 3;
	const slice = (i: number): number =>
		Math.min(count - 1, Math.max(0, Math.floor(((sites[3 * i + 2]! + 1) / 2) * count)));
	const starts = new Int32Array(count + 1);
	for (let i = 0; i < count; i++) starts[slice(i) + 1]!++;
	for (let k = 0; k < count; k++) starts[k + 1]! += starts[k]!;
	const order = new Int32Array(count);
	for (let i = 0; i < count; i++) order[starts[slice(i)]!++] = i;
	for (let k = 1; k < count; k++) {
		const i = order[k]!;
		const own = sites[3 * i + 2]!;
		let to = k;
		for (; to > 0 && sites[3 * order[to - 1]! + 2]! > own; to--) order[to] = order[to - 1]!;
		order[to] = i;
	}
	return order;
}

/** Indexes of the sites, less any that coincides with an earlier one. */
function distinctSites(sites: Float64Array): number[] {
	const count = sites.length / 3;
	const height = (i: number): number => sites[3 * i + 2]!;
	const order = byHeight(sites);
	const dropped = new Uint8Array(count);
	for (let k = 0; k < count; k++) {
		const i = order[k]!;
		for (let l = k + 1; l < count; l++) {
			const j = order[l]!;
			if (height(j) - height(i) > SAME_SITE) break;
			const dx = sites[3 * i]! - sites[3 * j]!;
			const dy = sites[3 * i + 1]! - sites[3 * j + 1]!;
			const dz = height(i) - height(j);
			if (dx * dx + dy * dy + dz * dz < SAME_SITE * SAME_SITE) dropped[Math.max(i, j)] = 1;
		}
	}
	return Array.from({ length: count }, (_, i) => i).filter((i) => !dropped[i]);
}

/**
 * The site nearest to a place given as a unit vector, walking the net from
 * `hint` to ever closer neighbours. A Voronoi cell is bounded by its own
 * neighbours alone, so where none is closer, no site is.
 */
export function nearestSite(net: SiteNet, x: number, y: number, z: number, hint: number): number {
	const { sites, starts, neighbours } = net;
	// A site left out has nowhere to walk to. The first is never left out.
	let best = starts[hint] === starts[hint + 1] ? 0 : hint;
	let closeness = sites[3 * best]! * x + sites[3 * best + 1]! * y + sites[3 * best + 2]! * z;
	for (;;) {
		let closer = best;
		for (let k = starts[best]!, end = starts[best + 1]!; k < end; k++) {
			const j = neighbours[k]!;
			const c = sites[3 * j]! * x + sites[3 * j + 1]! * y + sites[3 * j + 2]! * z;
			if (c > closeness) {
				closeness = c;
				closer = j;
			}
		}
		if (closer === best) return best;
		best = closer;
	}
}

/** What finds the region of each cell of a grid: the sites, as longitude,latitude pairs, and their net. */
export interface RegionSites {
	sites: Float64Array;
	/** On a planet whose regions are the sphere's: the nearest site is then the nearest on the ground. */
	siteNet?: SiteNet;
}

/** Just the net of a planet's sites, to send to other threads; none where they have no triangulation. */
export function siteNetOf(sites: Float64Array): SiteNet | undefined {
	const diagram = sphericalDelaunay(unitVectors(sites));
	return (
		diagram && { sites: diagram.sites, starts: diagram.starts, neighbours: diagram.neighbours }
	);
}

/**
 * What finds the site nearest to a longitude and latitude. Each search it
 * starts goes on from the last site found, so ask it row by row.
 * Without a net, distances are taken in plain longitude and latitude.
 */
export function siteFinder({
	sites,
	siteNet
}: RegionSites): () => (x: number, y: number) => number {
	if (!siteNet) {
		const delaunay = new Delaunay(sites);
		return () => {
			let hint = 0;
			return (x, y) => (hint = delaunay.find(x, y, hint));
		};
	}
	return () => {
		let hint = 0;
		let row = NaN;
		let across = 0;
		let up = 0;
		return (x, y) => {
			if (y !== row) {
				row = y;
				across = Math.cos(y * RADIANS);
				up = Math.sin(y * RADIANS);
			}
			const lambda = x * RADIANS;
			return (hint = nearestSite(
				siteNet,
				across * Math.cos(lambda),
				across * Math.sin(lambda),
				up,
				hint
			));
		};
	};
}

/**
 * Points between the two ends of a border, in order, that replace its
 * straight line. Everything is in a plane about the border where great
 * circles are straight lines and a unit is a degree.
 */
export type BorderShape = (
	from: Position,
	to: Position,
	a: number,
	siteA: Position,
	b: number,
	siteB: Position
) => Position[];

/** How far a border's straight pieces may stray from their great circles, in degrees. */
const BORDER_TOLERANCE = 0.005;

/** A border with an end or a site further than this from its middle, in radians, stays straight. */
const SHAPED_REACH = 60 * RADIANS;

const SCALE = 10 ** COORDINATE_DECIMALS;
const TURN = 360 * SCALE;

/**
 * The cells of a diagram cut to the latitudes from `south` to `north`, as
 * closed rings of longitude and latitude, counter-clockwise; null where
 * nothing is left of a cell.
 *
 * Longitudes run on past ±180 where a ring crosses the antimeridian. A cell
 * round a pole runs once round the planet, from a meridian to the same one
 * 360 degrees on, and is closed along the limit.
 *
 * Each border is worked out once, and rounded to the stored precision there,
 * so two neighbours hold the same points, whole turns apart at most.
 */
export function sphericalCells(
	diagram: SphericalDiagram,
	south: number,
	north: number,
	shape?: BorderShape,
	tolerance = BORDER_TOLERANCE
): (Position[] | null)[] {
	const { sites, starts, neighbours, centres, corners } = diagram;
	const count = starts.length - 1;
	const borders = new Map<number, Vector[]>();
	const site = (i: number): Vector => [sites[3 * i]!, sites[3 * i + 1]!, sites[3 * i + 2]!];
	const centre = (t: number): Vector => [centres[3 * t]!, centres[3 * t + 1]!, centres[3 * t + 2]!];

	return Array.from({ length: count }, (_, i) => {
		const from = starts[i]!;
		const to = starts[i + 1]!;
		const places: Vector[] = [];
		for (let k = from; k < to; k++) {
			const j = neighbours[k]!;
			const key = Math.min(i, j) * count + Math.max(i, j);
			let border = borders.get(key);
			if (!border) {
				const start = centre(corners[k === from ? to - 1 : k - 1]!);
				border = cutBorder(
					drawnBorder(start, centre(corners[k]!), i, site(i), j, site(j), shape),
					south,
					north,
					tolerance
				);
				borders.set(key, border);
			} else {
				// The neighbour's side of it: the same points the other way.
				border = border.slice().reverse();
			}
			// Its last point is the next border's first.
			for (let p = 0; p < border.length - 1; p++) places.push(border[p]!);
		}
		return places.length > 0 ? ringOf(places, site(i), south, north) : null;
	});
}

/** A border's points from end to end, shaped if there is room to. */
function drawnBorder(
	start: Vector,
	end: Vector,
	i: number,
	siteI: Vector,
	j: number,
	siteJ: Vector,
	shape: BorderShape | undefined
): Vector[] {
	const middle = midpoint(start, end);
	if (!shape || [start, siteI, siteJ].some((p) => !(angle(middle, p) < SHAPED_REACH))) {
		return [start, end];
	}
	// Axes east and north at the middle; either will do at a pole.
	const east = normalized(
		hypot(middle[0], middle[1]) > 1e-9 ? [-middle[1], middle[0], 0] : [0, 1, 0]
	);
	const north = cross(middle, east);
	const down = (p: Vector): Position => {
		const scale = 1 / (dot(p, middle) * RADIANS);
		return [dot(p, east) * scale, dot(p, north) * scale];
	};
	const up = ([x, y]: Position): Vector =>
		normalized([
			middle[0] + (east[0] * x + north[0] * y) * RADIANS,
			middle[1] + (east[1] * x + north[1] * y) * RADIANS,
			middle[2] + (east[2] * x + north[2] * y) * RADIANS
		]);
	const inner = shape(down(start), down(end), i, down(siteI), j, down(siteJ));
	return [start, ...inner.map(up), end];
}

/**
 * A border with points added where its pieces, straight in longitude and
 * latitude, would stray from their great circles, and where it crosses a
 * limit of latitude.
 */
function cutBorder(border: Vector[], south: number, north: number, tolerance: number): Vector[] {
	const low = Math.sin(south * RADIANS);
	const high = Math.sin(north * RADIANS);
	const out: Vector[] = [border[0]!];
	const add = (a: Vector, b: Vector, depth: number): void => {
		// A great circle bulges towards the pole: beyond a limit at both ends,
		// it is beyond it all along, and only its longitudes will count.
		const beyond = (a[2] > high && b[2] > high) || (a[2] < low && b[2] < low);
		if (!beyond && depth < 20) {
			const middle = midpoint(a, b);
			const [aLon, aLat] = lonLatOf(a);
			const [bLon, bLat] = lonLatOf(b);
			const straight = unitVector(aLon + turned(bLon - aLon) / 2, (aLat + bLat) / 2);
			if (angle(middle, straight) > tolerance * RADIANS) {
				add(a, middle, depth + 1);
				add(middle, b, depth + 1);
				return;
			}
		}
		// Crossings from a's end: a piece can meet both limits.
		const limits = a[2] < b[2] ? [low, high] : [high, low];
		for (const limit of limits) {
			if (a[2] < limit !== b[2] < limit) out.push(crossing(a, b, limit));
		}
		out.push(b);
	};
	for (let k = 1; k < border.length; k++) add(border[k - 1]!, border[k]!, 0);
	return out;
}

/** Where the arc from `a` to `b` reaches height `limit`, which lies between theirs. */
function crossing(a: Vector, b: Vector, limit: number): Vector {
	let [under, over] = a[2] < b[2] ? [a, b] : [b, a];
	for (let n = 0; n < 60; n++) {
		const middle = midpoint(under, over);
		if (middle[2] < limit) under = middle;
		else over = middle;
	}
	// Exactly on the limit, whichever side the halving ended.
	const across = Math.sqrt(1 - limit * limit) / hypot(over[0], over[1]);
	return [over[0] * across, over[1] * across, limit];
}

/** A difference of longitudes, the short way round. */
function turned(degrees: number): number {
	return degrees > 180 ? degrees - 360 : degrees < -180 ? degrees + 360 : degrees;
}

/**
 * The closed ring of a cell's points in longitude and latitude, with
 * whatever lies beyond a limit flattened onto it.
 *
 * Counted in whole steps of the stored precision: turns are then exact, and
 * neighbours' points the same numbers.
 */
function ringOf(places: Vector[], site: Vector, south: number, north: number): Position[] | null {
	const slack = 1e-9;
	const bottom = Math.round(south * SCALE);
	const top = Math.round(north * SCALE);
	let points: Array<{ x: number; y: number; beyond: boolean }> = [];
	// From the site, so that a ring lies about it rather than a turn away.
	let x = Math.round(lonLatOf(site)[0] * SCALE);
	const startAt = x;
	for (const place of places) {
		const [lon, lat] = lonLatOf(place);
		x = nearestTurn(Math.round(lon * SCALE), x);
		const beyond = lat > north + slack || lat < south - slack;
		points.push({ x, y: Math.min(top, Math.max(bottom, Math.round(lat * SCALE))), beyond });
	}
	if (points.every((p) => p.beyond)) return null;
	const first = points[0]!;
	const winding = nearestTurn(first.x, x) - first.x;
	if (winding !== 0) {
		// Round a pole: on to the meridian it started from, then back along the
		// limit by it. It starts at its point nearest the pole: from any other,
		// that meridian could cross the ring where it doubles back.
		const limit = winding > 0 ? top : bottom;
		const out = points.findIndex((p, k) => !p.beyond && points.at(k - 1)!.beyond);
		let start = out;
		if (out < 0) {
			start = 0;
			points.forEach((p, k) => {
				if (Math.abs(limit - p.y) < Math.abs(limit - points[start]!.y)) start = k;
			});
		}
		points = [
			...points.slice(start),
			...points.slice(0, start).map((p) => ({ ...p, x: p.x + winding }))
		];
		// Where it reaches the limit by itself, the limit alone closes it.
		if (out < 0) {
			const { x, y } = points[0]!;
			points.push(
				{ x: x + winding, y, beyond: false },
				{ x: x + winding, y: limit, beyond: false },
				{ x, y: limit, beyond: false }
			);
		}
	}

	// Along a limit, only its two ends are kept. Points beyond it are the
	// neighbours' to drop as well, so none is left on one side of a border.
	const ring: Position[] = [];
	const drawn = points.filter((p) => !p.beyond);
	const middle = drawn.reduce((sum, p) => sum + p.x, 0) / drawn.length;
	const shift = -TURN * Math.round((middle - startAt) / TURN);
	for (const p of drawn) {
		const at: Position = [(p.x + shift) / SCALE, p.y / SCALE];
		const last = ring[ring.length - 1];
		if (!last || last[0] !== at[0] || last[1] !== at[1]) ring.push(at);
	}
	const end = ring[ring.length - 1]!;
	if (ring.length > 1 && end[0] === ring[0]![0] && end[1] === ring[0]![1]) ring.pop();
	if (ring.length < 3) return null;
	ring.push([ring[0]![0], ring[0]![1]]);
	return ring;
}

/** `x` moved by whole turns to within half a turn of `near`. */
function nearestTurn(x: number, near: number): number {
	return x + TURN * Math.round((near - x) / TURN);
}

/** Longitudes a piece of a ring may span, in degrees, for its integral below to be exact enough. */
const CENTROID_STEP = 5;

/**
 * The centre of the ground a ring encloses, in longitude and latitude: the
 * mean of its places as vectors, back on the surface.
 *
 * The ring is straight in longitude and latitude from point to point, limits
 * of latitude included, and may run past ±180 or once round a pole.
 */
export function ringSphericalCentroid(ring: Position[]): Position {
	// Green's theorem: each integral over the area is one along the ring.
	const sum: [number, number, number] = [0, 0, 0];
	for (let k = 1; k < ring.length; k++) {
		const [ax, ay] = ring[k - 1]!;
		const [bx, by] = ring[k]!;
		const pieces = Math.max(1, Math.ceil(Math.abs(bx - ax) / CENTROID_STEP));
		const step = ((bx - ax) / pieces) * RADIANS;
		if (step === 0) continue;
		for (let n = 0; n < pieces; n++) {
			for (const [t, weight] of GAUSS) {
				const s = (n + t) / pieces;
				const lambda = (ax + (bx - ax) * s) * RADIANS;
				const phi = (ay + (by - ay) * s) * RADIANS;
				const reach = (phi / 2 + Math.sin(2 * phi) / 4) * weight * step;
				sum[0] -= reach * Math.cos(lambda);
				sum[1] -= reach * Math.sin(lambda);
				sum[2] -= (Math.sin(phi) ** 2 / 2) * weight * step;
			}
		}
	}
	return lonLatOf(sum);
}

/** Gauss's three points on 0 to 1, and their weights. */
const GAUSS = [
	[0.5 - Math.sqrt(0.15), 5 / 18],
	[0.5, 8 / 18],
	[0.5 + Math.sqrt(0.15), 5 / 18]
] as const;
