import type { Position } from '$world/geometry/geometry.js';
import type { WorldExtent } from '$world/model/types.js';
import { spansGlobe } from '$world/model/types.js';
import { capBounds, fromCapPlane, toCapPlane } from '../poles/capPlane.js';
import type { Pole } from '../poles/capPlane.js';

/**
 * Positions on a map tile, in the Web Mercator tiling MapLibre requests.
 *
 * Samples are placed on a lattice of the zoom level - `size` per tile, counted
 * across the whole world - not on the tile, so two neighbouring tiles compute
 * exactly the same samples along the edge they share. That is what makes
 * lines traced in each tile meet without a seam.
 */
export interface TileLattice {
	z: number;
	x: number;
	y: number;
	/** Lattice steps across one tile. */
	size: number;
	/** Set for the lattice laid over a pole's cap instead: one tile, on the cap's plane. */
	pole?: Pole;
}

const DEG = 180 / Math.PI;

/** Longitude of a lattice column, counted from the left of the world. */
export function latticeLon(lattice: TileLattice, column: number): number {
	return (column / (lattice.size * 2 ** lattice.z)) * 360 - 180;
}

/** Latitude of a lattice row, counted from the top of the world. */
export function latticeLat(lattice: TileLattice, row: number): number {
	const n = Math.PI * (1 - (2 * row) / (lattice.size * 2 ** lattice.z));
	return Math.atan(Math.sinh(n)) * DEG;
}

/** The place at a column and row of the lattice, counted from its corner. */
export function latticePlace(lattice: TileLattice, column: number, row: number): Position {
	if (lattice.pole) return fromCapPlane(lattice.pole, column / lattice.size, row / lattice.size);
	return [latticeLon(lattice, column), latticeLat(lattice, row)];
}

/** The column and row of the lattice a place lies at. */
export function latticePosition(lattice: TileLattice, [lon, lat]: Position): Position {
	if (lattice.pole) {
		const [u, v] = toCapPlane(lattice.pole, lon, lat);
		return [u * lattice.size, v * lattice.size];
	}
	const scale = lattice.size * 2 ** lattice.z;
	const r = (lat * Math.PI) / 180;
	return [
		((lon + 180) / 360) * scale,
		((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * scale
	];
}

/** A point given in lattice steps from the tile's corner, as longitude and latitude. */
export function tilePointToLonLat(lattice: TileLattice, px: number, py: number): Position {
	return latticePlace(lattice, lattice.x * lattice.size + px, lattice.y * lattice.size + py);
}

/** The tile's longitude/latitude bounds. */
export function tileBounds(lattice: TileLattice): WorldExtent {
	if (lattice.pole) return capBounds(lattice.pole);
	const [minX, maxY] = tilePointToLonLat(lattice, 0, 0);
	const [maxX, minY] = tilePointToLonLat(lattice, lattice.size, lattice.size);
	return { minX, minY, maxX, maxY };
}

/** Whether a tile overlaps the world at all; on a planet, always. */
export function tileTouchesWorld(lattice: TileLattice, world: WorldExtent): boolean {
	if (spansGlobe(world)) return true;
	const b = tileBounds(lattice);
	return b.maxX > world.minX && b.minX < world.maxX && b.maxY > world.minY && b.minY < world.maxY;
}

/** Signed area of a ring in longitude/latitude: positive when counter-clockwise. */
export function signedArea(ring: Position[]): number {
	let sum = 0;
	for (let i = 0; i < ring.length - 1; i++) {
		sum += ring[i]![0] * ring[i + 1]![1] - ring[i + 1]![0] * ring[i]![1];
	}
	return sum / 2;
}

/** A ring wound the way GeoJSON wants it: counter-clockwise outside, clockwise for holes. */
export function wound(ring: Position[], outer: boolean): Position[] {
	const ccw = signedArea(ring) > 0;
	return ccw === outer ? ring : [...ring].reverse();
}

/** A ring clipped to a rectangle (Sutherland-Hodgman), closed, or undefined if nothing is left. */
export function clipRing(ring: Position[], box: WorldExtent): Position[] | undefined {
	type Edge = { inside: (p: Position) => boolean; cut: (a: Position, b: Position) => Position };
	const at = (a: Position, b: Position, t: number): Position => [
		a[0] + (b[0] - a[0]) * t,
		a[1] + (b[1] - a[1]) * t
	];
	const edges: Edge[] = [
		{ inside: (p) => p[0] >= box.minX, cut: (a, b) => at(a, b, (box.minX - a[0]) / (b[0] - a[0])) },
		{ inside: (p) => p[0] <= box.maxX, cut: (a, b) => at(a, b, (box.maxX - a[0]) / (b[0] - a[0])) },
		{ inside: (p) => p[1] >= box.minY, cut: (a, b) => at(a, b, (box.minY - a[1]) / (b[1] - a[1])) },
		{ inside: (p) => p[1] <= box.maxY, cut: (a, b) => at(a, b, (box.maxY - a[1]) / (b[1] - a[1])) }
	];
	let points = ring.slice(0, -1);
	for (const edge of edges) {
		if (points.length === 0) break;
		const next: Position[] = [];
		for (let i = 0; i < points.length; i++) {
			const current = points[i]!;
			const previous = points[(i + points.length - 1) % points.length]!;
			const inCurrent = edge.inside(current);
			if (inCurrent) {
				if (!edge.inside(previous)) next.push(edge.cut(previous, current));
				next.push(current);
			} else if (edge.inside(previous)) {
				next.push(edge.cut(previous, current));
			}
		}
		points = next;
	}
	if (points.length < 3) return undefined;
	return [...points, points[0]!];
}

/** A line clipped to a rectangle, split where it leaves and re-enters. */
export function clipLine(line: Position[], box: WorldExtent): Position[][] {
	const inside = (p: Position) =>
		p[0] >= box.minX && p[0] <= box.maxX && p[1] >= box.minY && p[1] <= box.maxY;
	const out: Position[][] = [];
	let current: Position[] = [];
	for (let i = 0; i < line.length; i++) {
		const p = line[i]!;
		if (inside(p)) {
			if (current.length === 0 && i > 0) {
				const entry = segmentBoxHit(line[i - 1]!, p, box);
				if (entry) current.push(entry);
			}
			current.push(p);
		} else if (current.length > 0) {
			const exit = segmentBoxHit(p, line[i - 1]!, box);
			if (exit) current.push(exit);
			if (current.length > 1) out.push(current);
			current = [];
		}
	}
	if (current.length > 1) out.push(current);
	return out;
}

/** Where the segment from an outside point `a` to an inside point `b` crosses into the box. */
function segmentBoxHit(a: Position, b: Position, box: WorldExtent): Position | undefined {
	let best = 1;
	const try_ = (t: number) => {
		if (t >= 0 && t <= 1) {
			const x = a[0] + (b[0] - a[0]) * t;
			const y = a[1] + (b[1] - a[1]) * t;
			if (
				x >= box.minX - 1e-9 &&
				x <= box.maxX + 1e-9 &&
				y >= box.minY - 1e-9 &&
				y <= box.maxY + 1e-9
			) {
				best = Math.min(best, t);
			}
		}
	};
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	if (dx !== 0) {
		try_((box.minX - a[0]) / dx);
		try_((box.maxX - a[0]) / dx);
	}
	if (dy !== 0) {
		try_((box.minY - a[1]) / dy);
		try_((box.maxY - a[1]) / dy);
	}
	return best < 1 ? [a[0] + dx * best, a[1] + dy * best] : undefined;
}
