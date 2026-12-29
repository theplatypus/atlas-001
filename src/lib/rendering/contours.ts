import type { Feature, FeatureCollection } from './geojson.js';
import type { ScalarField } from '$world/fields/scalarField.js';
import { newLocated, readBetween } from '$world/fields/grid.js';
import { LonLatGrid } from '$world/fields/lonLatGrid.js';
import { traceLinesOn } from '$world/generation/vector/traceOn.js';
import { quantize } from '$world/geometry/simplify.js';
import type { Position } from '$world/geometry/geometry.js';
import { sampleBilinear } from '$world/detail/bicubic.js';
import type { DetailLakes } from '$world/detail/index.js';
import { splitByAspect } from './aspect.js';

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

/** The contour lines of one height. */
interface ContourLevel {
	/** Metres, negative under the sea. */
	level: number;
	kind: 'elevation' | 'depth';
	/** Whether it is an index line, drawn heavier and labelled. */
	index: boolean;
	lines: Position[][];
}

/** Contour lines as traced, before they are made into shapes to draw. */
export interface ContourLines {
	levels: ContourLevel[];
	/** The rise of the ground east and north under a point of a line, in any one unit. */
	slope(x: number, y: number): [east: number, north: number];
}

/**
 * Contour lines of the height field, above sea level and more sparsely below.
 *
 * A way of looking at the terrain, not part of it: traced from the height
 * field when the map asks for them, at whatever interval the view says, and
 * never stored in the world. Sea level itself is left to the coastline, which
 * draws it from the land mask so it agrees with what everything else calls
 * land. Lakes, when given, are level at their water, so no line crosses one.
 */
export function traceContourLines(
	height: ScalarField,
	options: ContourOptions,
	lakes?: DetailLakes
): ContourLines {
	const values = lakes
		? levelAtLakes(height.data as Float32Array, lakes)
		: (height.data as Float32Array);
	const [min, max] = height.minMax();
	const wanted = [
		...series(options.interval, max).map((level) => ({ level, kind: 'elevation' as const })),
		...series(options.depthInterval, -min).map((depth) => ({
			level: -depth,
			kind: 'depth' as const
		}))
	];
	const { grid } = height;
	const { cellSize } = grid;
	const traced = traceLinesOn(
		grid,
		values,
		wanted.map((l) => l.level),
		Math.max(0, options.simplify) * cellSize
	);
	const every = Math.max(1, Math.round(options.indexEvery));
	const levels: ContourLevel[] = [];
	for (const { level, kind } of wanted) {
		const lines = traced.get(level) ?? [];
		if (lines.length === 0) continue;
		const step = kind === 'elevation' ? options.interval : options.depthInterval;
		const index = Math.round(Math.abs(level) / step) % every === 0;
		levels.push({ level, kind, index, lines });
	}
	// The slope under a point, rising per metre east and north: a degree of
	// longitude shrinks with latitude.
	const half = cellSize / 2;
	const field = { grid: grid.spec, data: values };
	const onMap = (x: number, y: number): [number, number] => [
		(sampleBilinear(field, x + half, y) - sampleBilinear(field, x - half, y)) /
			Math.max(0.05, Math.cos((y * Math.PI) / 180)),
		sampleBilinear(field, x, y + half) - sampleBilinear(field, x, y - half)
	];
	const at = newLocated();
	const read = (x: number, y: number): number => readBetween(values, grid.locate(x, y, 'wrap', at));
	const onSphere = (x: number, y: number): [number, number] => {
		// As far to either side on the ground as up and down, but where the pole is nearer.
		const aside = half / Math.max(half / 90, Math.cos((y * Math.PI) / 180));
		return [
			read(x + aside, y) - read(x - aside, y),
			read(x, Math.min(90, y + half)) - read(x, Math.max(-90, y - half))
		];
	};
	return { levels, slope: grid instanceof LonLatGrid ? onMap : onSphere };
}

/** What a stretch of a contour line is drawn by: `aspect` is missing on flat ground. */
export interface StretchProperties extends Record<string, unknown> {
	level: number;
	kind: ContourLevel['kind'];
	index: boolean;
	aspect?: number;
}

/**
 * Contour lines cut by the way their slope falls, which illuminated contours
 * are coloured by: a height at a time, all its stretches of each aspect. A
 * planet's lines make 170,000 to 900,000 stretches of two points or so, so take
 * them as they come rather than keeping them all.
 */
export function* stretchesByAspect({
	levels,
	slope
}: ContourLines): Generator<{ properties: StretchProperties; stretches: Position[][] }> {
	for (const { level, kind, index, lines } of levels) {
		const cut = new Map<number | undefined, Position[][]>();
		for (const line of lines) {
			for (const run of splitByAspect(line, slope)) {
				const stretches = cut.get(run.aspect) ?? [];
				stretches.push(quantize(run.points));
				cut.set(run.aspect, stretches);
			}
		}
		for (const [aspect, stretches] of [...cut].sort((a, b) => (a[0] ?? -1) - (b[0] ?? -1))) {
			yield {
				properties: { level, kind, index, ...(aspect === undefined ? {} : { aspect }) },
				stretches
			};
		}
	}
}

/**
 * Contour lines as shapes to draw, a feature for each height of its whole
 * lines, with that height, whether it is above or below the sea, and whether
 * it is an index line. Each index height has the same lines once more, marked
 * `label`, that only the height labels draw.
 */
export function contourFeatures({ levels }: ContourLines): FeatureCollection {
	const features: Feature[] = [];
	for (const { level, kind, index, lines } of levels) {
		const name = nameOf(level);
		const whole = lines.map((line) => quantize(line));
		if (index) {
			features.push(
				shape(`${name}_label`, whole, { label: true, level, kind, height: Math.abs(level) })
			);
		}
		features.push(shape(name, whole, { level, kind, index }));
	}
	return { type: 'FeatureCollection', features };
}

/**
 * The lines cut by aspect as shapes to draw, a feature for each height and
 * aspect. For a few lines only: see `ContourTiles` for those of a whole world.
 */
export function stretchFeatures(lines: ContourLines): FeatureCollection {
	const features: Feature[] = [];
	for (const { properties, stretches } of stretchesByAspect(lines)) {
		const id = `${nameOf(properties.level)}_a${properties.aspect ?? 'flat'}`;
		features.push(shape(id, stretches, properties));
	}
	return { type: 'FeatureCollection', features };
}

const nameOf = (level: number): string => `ct_${level > 0 ? 'e' : 'd'}${Math.abs(level)}`;

const shape = (contourId: string, coordinates: Position[][], properties: object): Feature => ({
	type: 'Feature',
	id: contourId,
	geometry: { type: 'MultiLineString', coordinates },
	properties: { contourId, ...properties }
});

/** Those of the lines that come within some degrees of a pole. */
export function linesNearPoles({ levels, slope }: ContourLines, degrees: number): ContourLines {
	const near = (line: Position[]) => line.some(([, lat]) => 90 - Math.abs(lat) < degrees);
	return {
		levels: levels.map((level) => ({ ...level, lines: level.lines.filter(near) })),
		slope
	};
}

/** The heights with every lake cell at its lake's level. */
function levelAtLakes(heights: Float32Array, { field, list }: DetailLakes): Float32Array {
	const levels = new Map(list.map((lake) => [lake.index + 1, lake.level]));
	return heights.map((height, i) => levels.get(field.data[i]!) ?? height);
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
