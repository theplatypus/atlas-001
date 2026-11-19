import type { Feature, FeatureCollection } from './geojson.js';
import type { WorldExtent } from '$world/model/types.js';
import type { ScalarField } from '$world/fields/scalarField.js';
import { gridGeometry } from '$world/generation/gridGeometry.js';
import { traceLines } from '$world/generation/vector/contour.js';
import { quantize } from '$world/geometry/simplify.js';
import type { Position } from '$world/geometry/geometry.js';
import { sampleBilinear } from '$world/detail/bicubic.js';
import { splitByFacing } from './facing.js';

/** More levels than this would draw a solid mat of lines, not a map. */
const MAX_LEVELS = 200;

export interface ContourOptions {
	/** Height between contours above sea level, in metres. 0 draws none. */
	interval: number;
	/** Every this many contours is an index contour, drawn heavier. */
	indexEvery: number;
	/** Depth between contours below sea level, in metres. 0 draws none. */
	depthInterval: number;
	/** How far a line may move to drop a vertex, in grid cells. */
	simplify: number;
}

export const DEFAULT_CONTOURS: ContourOptions = {
	interval: 250,
	indexEvery: 4,
	depthInterval: 1000,
	simplify: 0.25
};

/**
 * Contour lines of the height field, above sea level and more sparsely below.
 *
 * A way of looking at the terrain, not part of it: traced from the height
 * field when the map asks for them, at whatever interval the view says, and
 * never stored in the world. Sea level itself is left to the coastline, which
 * draws it from the land mask so it agrees with what everything else calls
 * land.
 *
 * Each feature is one level and facing class, with its height, whether it is
 * above or below the sea, and whether it is an index line. Each index level
 * also has one feature of its whole lines, marked `label`, that only the
 * height labels draw.
 */
export function traceContours(
	height: ScalarField,
	extent: WorldExtent,
	options: ContourOptions
): FeatureCollection {
	const [min, max] = height.minMax();
	const levels = [
		...series(options.interval, max).map((level) => ({ level, kind: 'elevation' as const })),
		...series(options.depthInterval, -min).map((depth) => ({
			level: -depth,
			kind: 'depth' as const
		}))
	];
	const cellSize = Math.max(
		(extent.maxX - extent.minX) / height.width,
		(extent.maxY - extent.minY) / height.height
	);
	const traced = traceLines(
		{
			values: height.data as Float32Array,
			width: height.width,
			height: height.height,
			extent,
			wrapX: gridGeometry(extent, height.width, height.height).wrapX
		},
		levels.map((l) => l.level),
		Math.max(0, options.simplify) * cellSize
	);
	const every = Math.max(1, Math.round(options.indexEvery));
	const features: Feature[] = [];
	// The slope under a point, rising per metre east and north: a degree of
	// longitude shrinks with latitude.
	const half = cellSize / 2;
	const field = {
		width: height.width,
		height: height.height,
		extent,
		data: height.data as Float32Array
	};
	const slope = (x: number, y: number): [number, number] => [
		(sampleBilinear(field, x + half, y) - sampleBilinear(field, x - half, y)) /
			Math.max(0.05, Math.cos((y * Math.PI) / 180)),
		sampleBilinear(field, x, y + half) - sampleBilinear(field, x, y - half)
	];
	for (const { level, kind } of levels) {
		const lines = traced.get(level) ?? [];
		if (lines.length === 0) continue;
		const magnitude = Math.abs(level);
		const step = kind === 'elevation' ? options.interval : options.depthInterval;
		// One feature per level and facing class: illuminated contours colour
		// each stretch by how its slope faces the light.
		const byFacing = new Map<number, Position[][]>();
		for (const line of lines) {
			for (const run of splitByFacing(line, slope)) {
				const runs = byFacing.get(run.facing) ?? [];
				runs.push(quantize(run.points));
				byFacing.set(run.facing, runs);
			}
		}
		const index = Math.round(magnitude / step) % every === 0;
		// Index lines also come whole, for their height labels: the facing
		// stretches are too short to carry one.
		if (index) {
			const labelId = `ct_${kind === 'elevation' ? 'e' : 'd'}${magnitude}_label`;
			features.push({
				type: 'Feature',
				id: labelId,
				geometry: { type: 'MultiLineString', coordinates: lines.map((line) => quantize(line)) },
				properties: { contourId: labelId, label: true, level, kind, height: magnitude }
			});
		}
		for (const [facing, runs] of [...byFacing].sort((a, b) => a[0] - b[0])) {
			const contourId = `ct_${kind === 'elevation' ? 'e' : 'd'}${magnitude}_f${facing}`;
			features.push({
				type: 'Feature',
				id: contourId,
				geometry: { type: 'MultiLineString', coordinates: runs },
				properties: {
					contourId,
					level,
					kind,
					index,
					facing
				}
			});
		}
	}
	return { type: 'FeatureCollection', features };
}

/**
 * Multiples of `step` up to `limit`, widened if there would be too many.
 *
 * A one-metre interval on a planet would be four thousand levels; rather than
 * draw a mat of lines, the interval is coarsened to the nearest multiple that
 * keeps the count sensible.
 */
function series(step: number, limit: number): number[] {
	if (!(step > 0) || !(limit > 0)) return [];
	const widen = Math.max(1, Math.ceil(limit / step / MAX_LEVELS));
	const spacing = step * widen;
	const out: number[] = [];
	for (let level = spacing; level < limit; level += spacing) out.push(level);
	return out;
}
