import { CubeSphereGrid, FACE_FRAMES } from '../fields/cubeSphere.js';
import { asLonLat } from '../fields/grid.js';
import type { FieldGrid } from '../fields/grid.js';
import type { LonLatGrid } from '../fields/lonLatGrid.js';
import type { Position } from '../geometry/geometry.js';
import type { ReadonlyWorld } from '../model/types.js';
import { extentHeight, extentWidth } from '../model/types.js';
import type { RegionAttributes } from './steps/regions.js';
import type { SurfaceNoise } from './surfaceNoise.js';

const RADIANS = Math.PI / 180;

type RegionGraph = NonNullable<ReturnType<ReadonlyWorld['graphs']['get']>>;

/**
 * Region ids in the order region-indexed rasters number them.
 *
 * Sorted rather than in insertion order, so a stage reading a raster another
 * stage wrote maps index to region the same way without being told.
 */
export function regionOrder(regions: RegionGraph): string[] {
	return regions.nodes().slice().sort();
}

/**
 * The region each cell centre falls in, by scanline over the region polygons:
 * they are drawn in longitude and latitude, and so is the raster.
 *
 * From the polygons rather than the nearest site, so whatever is drawn from
 * this follows the regions as they appear on the map, curved borders
 * included. Rings run continuously across the antimeridian on a planet, so
 * columns are wrapped there. Cells no polygon covers are -1; on a cube-sphere
 * there are none.
 */
export function rasterizeRegions(
	world: ReadonlyWorld,
	regions: RegionGraph,
	on: FieldGrid
): Int32Array {
	if (on instanceof CubeSphereGrid) return rasterizeOnFaces(world, regions, on);
	const grid = asLonLat(on);
	const { extent, columns, rows, columnDegrees: cellX, cellHeight: cellY } = grid;
	const owner = new Int32Array(grid.cellCount).fill(-1);
	regionOrder(regions).forEach((regionId, index) => {
		const raw = regions.getNodeAttributes(regionId) as unknown as RegionAttributes;
		const geometry = world.geometries.get(raw.geometryId);
		if (!geometry || geometry.type !== 'Polygon') return;
		const ring = geometry.coordinates[0]!;
		let minY = Infinity;
		let maxY = -Infinity;
		for (const [, y] of ring) {
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
		}
		const r0 = Math.max(0, Math.ceil((minY - extent.minY) / cellY - 0.5));
		const r1 = Math.min(rows - 1, Math.floor((maxY - extent.minY) / cellY - 0.5));
		const xs: number[] = [];
		for (let row = r0; row <= r1; row++) {
			const y = extent.minY + (row + 0.5) * cellY;
			xs.length = 0;
			for (let k = 1; k < ring.length; k++) {
				const [ax, ay] = ring[k - 1]!;
				const [bx, by] = ring[k]!;
				if (ay > y !== by > y) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
			}
			xs.sort((a, b) => a - b);
			for (let k = 0; k + 1 < xs.length; k += 2) {
				const c0 = Math.ceil((xs[k]! - extent.minX) / cellX - 0.5);
				const c1 = Math.floor((xs[k + 1]! - extent.minX) / cellX - 0.5);
				for (let col = c0; col <= c1; col++) {
					const c = grid.column(col);
					if (c >= 0) owner[row * columns + c] = index;
				}
			}
		}
	});
	return owner;
}

function rasterizeOnFaces(
	world: ReadonlyWorld,
	regions: RegionGraph,
	grid: CubeSphereGrid
): Int32Array {
	const owner = new Int32Array(grid.cellCount).fill(-1);
	regionOrder(regions).forEach((regionId, index) => {
		const raw = regions.getNodeAttributes(regionId) as unknown as RegionAttributes;
		const geometry = world.geometries.get(raw.geometryId);
		if (geometry?.type === 'Polygon')
			cellsInRing(grid, geometry.coordinates[0]!, (i) => (owner[i] = index));
	});
	// A centre right on a border can fall to neither side: it takes a neighbour's.
	let missing: number[] = [];
	for (let i = 0; i < owner.length; i++) if (owner[i]! < 0) missing.push(i);
	while (missing.length > 0 && missing.length < owner.length) {
		missing = missing.filter((i) => {
			for (let d = 1; d <= 8; d++) {
				const j = grid.neighbour(i, d);
				if (j < 0 || owner[j]! < 0) continue;
				owner[i] = owner[j]!;
				return false;
			}
			return true;
		});
	}
	return owner;
}

/** How near the edge of a face's half of the sphere a ring is cut off: well past the face itself. */
const HORIZON = 0.1;

/**
 * Calls `visit` with every cell of a cube-sphere whose centre lies in a ring
 * of longitudes and latitudes. Drawn on the plane that touches each face at
 * its middle, on which great circles are straight.
 */
export function cellsInRing(
	grid: CubeSphereGrid,
	ring: readonly Position[],
	visit: (cell: number) => void
): void {
	const { size } = grid;
	const points = new Float64Array(3 * ring.length);
	ring.forEach(([lon, lat], k) => {
		const across = Math.cos(lat * RADIANS);
		points[3 * k] = across * Math.cos(lon * RADIANS);
		points[3 * k + 1] = across * Math.sin(lon * RADIANS);
		points[3 * k + 2] = Math.sin(lat * RADIANS);
	});
	/** Where the outline crosses each row it reaches. */
	const crossings: number[][] = [];
	for (let face = 0; face < 6; face++) {
		if (missesFace(points, face)) continue;
		const outline = onFacePlane(points, face);
		if (outline.length === 0) continue;
		let first = size;
		let last = -1;
		let ax = outline[outline.length - 2]!;
		let ay = outline[outline.length - 1]!;
		// The first row at `ay` or above it.
		let from = Math.max(0, Math.min(size, Math.ceil(grid.lineAt(ay) - 0.5)));
		while (from > 0 && grid.tangent(from - 1) >= ay) from--;
		while (from < size && grid.tangent(from) < ay) from++;
		for (let k = 0; k < outline.length; k += 2) {
			const bx = outline[k]!;
			const by = outline[k + 1]!;
			let to = from;
			while (to > 0 && grid.tangent(to - 1) >= by) to--;
			while (to < size && grid.tangent(to) < by) to++;
			for (let row = Math.min(from, to); row < Math.max(from, to); row++) {
				(crossings[row] ??= []).push(ax + ((grid.tangent(row) - ay) / (by - ay)) * (bx - ax));
				if (row < first) first = row;
				if (row > last) last = row;
			}
			[ax, ay, from] = [bx, by, to];
		}
		for (let row = first; row <= last; row++) {
			const xs = crossings[row];
			if (!xs) continue;
			xs.sort((a, b) => a - b);
			for (let k = 0; k + 1 < xs.length; k += 2) {
				const from = Math.max(0, Math.ceil(grid.lineAt(xs[k]!) - 0.5));
				const to = Math.min(size - 1, Math.floor(grid.lineAt(xs[k + 1]!) - 0.5));
				for (let col = from; col <= to; col++) visit((face * size + row) * size + col);
			}
			xs.length = 0;
		}
	}
}

/** Whether a ring lies wholly past one side of a face, so that nothing of it is drawn there. */
function missesFace(points: Float64Array, face: number): boolean {
	const [nx, ny, nz, ux, uy, uz, vx, vy, vz] = FACE_FRAMES[face]!;
	let [right, left, over, under] = [true, true, true, true];
	for (let k = 0; k < points.length; k += 3) {
		const x = points[k]!;
		const y = points[k + 1]!;
		const z = points[k + 2]!;
		const depth = x * nx + y * ny + z * nz;
		const across = x * ux + y * uy + z * uz;
		const up = x * vx + y * vy + z * vz;
		right &&= across > depth;
		left &&= -across > depth;
		over &&= up > depth;
		under &&= -up > depth;
		if (!right && !left && !over && !under) return false;
	}
	return true;
}

/** A ring of directions seen on a face's plane, as x and y in turn, without what lies behind it. */
function onFacePlane(points: Float64Array, face: number): number[] {
	const [nx, ny, nz, ux, uy, uz, vx, vy, vz] = FACE_FRAMES[face]!;
	const out: number[] = [];
	const count = points.length / 3;
	let [px, py, pz] = [0, 0, 0];
	for (let k = -1; k < count; k++) {
		const at = 3 * (k < 0 ? count - 1 : k);
		const [x, y, z] = [points[at]!, points[at + 1]!, points[at + 2]!];
		const right = x * ux + y * uy + z * uz;
		const up = x * vx + y * vy + z * vz;
		const depth = x * nx + y * ny + z * nz;
		if (k >= 0) {
			if (depth > HORIZON !== pz > HORIZON) {
				const t = (HORIZON - pz) / (depth - pz);
				out.push((px + t * (right - px)) / HORIZON, (py + t * (up - py)) / HORIZON);
			}
			if (depth > HORIZON) out.push(right / depth, up / depth);
		}
		[px, py, pz] = [right, up, depth];
	}
	return out;
}

/**
 * For each cell, the cell it should read instead: a short, noisy distance
 * away.
 *
 * Region borders are straight or gently curved for long stretches, and
 * anything traced along them - a coast, a mountain belt - looks surveyed.
 * Reading through this map bends those borders into headlands and inlets
 * while keeping what each region is.
 */
export function warpedSources(
	grid: LonLatGrid,
	reach: number,
	scale: number,
	noiseX: SurfaceNoise,
	noiseY: SurfaceNoise
): Int32Array {
	return warpedSourceRows(grid, reach, scale, noiseX, noiseY, 0, grid.rows);
}

/**
 * The same on a cube-sphere: a place is moved along the ground by a noisy
 * vector, of which only what lies along the ground counts. East and north
 * would do but for the poles, about which they turn: a border there would be
 * torn apart.
 */
export function warpedSourcesOnSphere(
	grid: CubeSphereGrid,
	reach: number,
	scale: number,
	noise: readonly [SurfaceNoise, SurfaceNoise, SurfaceNoise],
	from: number,
	to: number
): Int32Array {
	const { columns } = grid;
	const sources = new Int32Array((to - from) * columns);
	const params = { octaves: 3, frequency: 1 / scale, persistence: 0.5, lacunarity: 2 };
	const at: [number, number, number] = [0, 0, 0];
	for (let o = 0; o < sources.length; o++) {
		const i = from * columns + o;
		if (reach <= 0) {
			sources[o] = i;
			continue;
		}
		const [x, y, z] = grid.directionOf(i, at);
		const dx = reach * noise[0].fbmAt(x, y, z, params);
		const dy = reach * noise[1].fbmAt(x, y, z, params);
		const dz = reach * noise[2].fbmAt(x, y, z, params);
		const up = dx * x + dy * y + dz * z;
		sources[o] = grid.cellOf(
			x + (dx - up * x) * RADIANS,
			y + (dy - up * y) * RADIANS,
			z + (dz - up * z) * RADIANS
		);
	}
	return sources;
}

/** The same for rows `from` to `to - 1` alone: entry `k` is cell `from * columns + k`'s source. */
export function warpedSourceRows(
	grid: LonLatGrid,
	reach: number,
	scale: number,
	noiseX: SurfaceNoise,
	noiseY: SurfaceNoise,
	from: number,
	to: number
): Int32Array {
	const { columns, rows } = grid;
	const sources = new Int32Array((to - from) * columns);
	const spanX = extentWidth(grid.extent);
	const spanY = extentHeight(grid.extent);
	const params = { octaves: 3, frequency: 1 / scale, persistence: 0.5, lacunarity: 2 };
	for (let row = from; row < to; row++) {
		const y = grid.latitude(row);
		for (let col = 0; col < columns; col++) {
			const i = row * columns + col;
			const o = i - from * columns;
			if (reach <= 0) {
				sources[o] = i;
				continue;
			}
			const x = grid.longitude(col);
			const dx = reach * noiseX.fbm(x, y, params);
			const dy = reach * noiseY.fbm(x, y, params);
			let c = Math.round(col + (dx / spanX) * columns);
			const r = Math.min(rows - 1, Math.max(0, Math.round(row + (dy / spanY) * rows)));
			c = grid.wrapX ? grid.column(c) : Math.min(columns - 1, Math.max(0, c));
			sources[o] = r * columns + c;
		}
	}
	return sources;
}
