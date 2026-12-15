import type { ReadonlyWorld, WorldExtent } from '../model/types.js';
import { extentHeight, extentWidth } from '../model/types.js';
import type { RegionAttributes } from './steps/regions.js';
import type { SurfaceNoise } from './surfaceNoise.js';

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
 * The region each cell centre falls in, by scanline over the region polygons.
 *
 * From the polygons rather than the nearest site, so whatever is drawn from
 * this follows the regions as they appear on the map, curved borders
 * included. Rings run continuously across the antimeridian on a planet, so
 * columns are wrapped there. Cells no polygon covers are -1.
 */
export function rasterizeRegions(
	world: ReadonlyWorld,
	regions: RegionGraph,
	extent: WorldExtent,
	width: number,
	height: number,
	wrapX: boolean
): Int32Array {
	const owner = new Int32Array(width * height).fill(-1);
	const cellX = extentWidth(extent) / width;
	const cellY = extentHeight(extent) / height;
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
		const r1 = Math.min(height - 1, Math.floor((maxY - extent.minY) / cellY - 0.5));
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
					const c = wrapX ? ((col % width) + width) % width : col;
					if (c < 0 || c >= width) continue;
					owner[row * width + c] = index;
				}
			}
		}
	});
	return owner;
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
	extent: WorldExtent,
	width: number,
	height: number,
	wrapX: boolean,
	reach: number,
	scale: number,
	noiseX: SurfaceNoise,
	noiseY: SurfaceNoise
): Int32Array {
	return warpedSourceRows(extent, width, height, wrapX, reach, scale, noiseX, noiseY, 0, height);
}

/** The same for rows `from` to `to - 1` alone: entry `k` is cell `from * width + k`'s source. */
export function warpedSourceRows(
	extent: WorldExtent,
	width: number,
	height: number,
	wrapX: boolean,
	reach: number,
	scale: number,
	noiseX: SurfaceNoise,
	noiseY: SurfaceNoise,
	from: number,
	to: number
): Int32Array {
	const sources = new Int32Array((to - from) * width);
	const spanX = extentWidth(extent);
	const spanY = extentHeight(extent);
	const params = { octaves: 3, frequency: 1 / scale, persistence: 0.5, lacunarity: 2 };
	for (let row = from; row < to; row++) {
		const y = extent.minY + ((row + 0.5) / height) * spanY;
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const o = i - from * width;
			if (reach <= 0) {
				sources[o] = i;
				continue;
			}
			const x = extent.minX + ((col + 0.5) / width) * spanX;
			const dx = reach * noiseX.fbm(x, y, params);
			const dy = reach * noiseY.fbm(x, y, params);
			let c = Math.round(col + (dx / spanX) * width);
			const r = Math.min(height - 1, Math.max(0, Math.round(row + (dy / spanY) * height)));
			c = wrapX ? ((c % width) + width) % width : Math.min(width - 1, Math.max(0, c));
			sources[o] = r * width + c;
		}
	}
	return sources;
}
