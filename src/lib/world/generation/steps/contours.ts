import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_CONTOURS,
	ARTIFACT_HEIGHT,
	FIELD_HEIGHT,
	GRAPH_CONTOURS
} from '../../model/types.js';
import { gridGeometry } from '../gridGeometry.js';
import { traceLines } from '../vector/contour.js';
import { quantize } from '../../geometry/simplify.js';

const STEP_ID = 'contours';
export const CONTOUR_GEOMETRY_PREFIX = 'contours/';

/** More levels than this would draw a solid mat of lines, not a map. */
const MAX_LEVELS = 200;

export interface ContourParams extends Record<string, unknown> {
	/** Height between contours above sea level, in metres. 0 draws none. */
	interval: number;
	/** Every this many contours is an index contour, drawn heavier. */
	indexEvery: number;
	/** Depth between contours below sea level, in metres. 0 draws none. */
	depthInterval: number;
	/** How far a line may move to drop a vertex, in grid cells. */
	simplify: number;
}

export interface ContourAttributes {
	/** Height of the line, in metres; negative for depths. */
	level: number;
	kind: 'elevation' | 'depth';
	/** An index contour: every nth line, drawn heavier so heights can be counted. */
	index: boolean;
	geometryId: string;
	lines: number;
	vertices: number;
}

/**
 * Contour lines of the terrain above sea level and, more sparsely, below it.
 *
 * Sea level itself is left to the coastline stage, which draws it from the
 * land mask so that it agrees exactly with what every other stage calls land.
 * One node per level, so a renderer or an exporter has the level, its kind and
 * whether it is an index line without reading anything back out of an id.
 */
export const contoursStep: GenerationStep<ContourParams> = {
	id: STEP_ID,
	label: 'Contours',
	description: 'Traces contour lines of the height field above and below sea level.',
	inputs: [ARTIFACT_HEIGHT],
	outputs: [ARTIFACT_CONTOURS],

	defaultParams: { interval: 250, indexEvery: 4, depthInterval: 1000, simplify: 0.25 },

	paramSpecs: [
		{
			key: 'interval',
			label: 'Interval (m)',
			kind: 'number',
			min: 0,
			max: 2000,
			step: 25,
			help: 'Height between contour lines on land. 0 draws none.'
		},
		{
			key: 'indexEvery',
			label: 'Index every',
			kind: 'number',
			min: 1,
			max: 10,
			step: 1,
			help: 'Every this many lines is drawn heavier, so heights can be counted off the map.'
		},
		{
			key: 'depthInterval',
			label: 'Depth interval (m)',
			kind: 'number',
			min: 0,
			max: 4000,
			step: 100,
			help: 'Depth between contour lines at sea. 0 draws none.'
		},
		{
			key: 'simplify',
			label: 'Simplify (cells)',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05,
			help: 'How far a line may move to drop a vertex, in grid cells. 0 keeps every crossing.'
		}
	],

	run(world, params): WorldPatch {
		const height = world.fields.get(FIELD_HEIGHT);
		const removeAll: GeometryPatch = {
			kind: 'removeGeometryPrefix',
			prefix: CONTOUR_GEOMETRY_PREFIX
		};
		if (!height) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_CONTOURS }],
				geometryChanges: [removeAll],
				counts: { levels: 0 }
			};
		}

		const [min, max] = height.minMax();
		const levels = [
			...series(params.interval, max).map((level) => ({ level, kind: 'elevation' as const })),
			...series(params.depthInterval, -min).map((depth) => ({
				level: -depth,
				kind: 'depth' as const
			}))
		];

		const extent = world.metadata.extent;
		const cellSize = Math.max(
			(extent.maxX - extent.minX) / height.width,
			(extent.maxY - extent.minY) / height.height
		);
		const traced = traceLines(
			{
				values: height.data,
				width: height.width,
				height: height.height,
				extent,
				wrapX: gridGeometry(extent, height.width, height.height).wrapX
			},
			levels.map((l) => l.level),
			Math.max(0, params.simplify) * cellSize
		);

		const graph = new Graph({ type: 'undirected' });
		const geometryChanges: GeometryPatch[] = [removeAll];
		const every = Math.max(1, Math.round(params.indexEvery));
		let vertices = 0;
		for (const { level, kind } of levels) {
			const lines = traced.get(level) ?? [];
			if (lines.length === 0) continue;
			const magnitude = Math.abs(level);
			const id = `ct_${kind === 'elevation' ? 'e' : 'd'}${magnitude}`;
			const geometryId = `${CONTOUR_GEOMETRY_PREFIX}${kind}/${magnitude}`;
			const step = kind === 'elevation' ? params.interval : params.depthInterval;
			const count = lines.reduce((n, line) => n + line.length, 0);
			const attributes: ContourAttributes = {
				level,
				kind,
				index: Math.round(magnitude / step) % every === 0,
				geometryId,
				lines: lines.length,
				vertices: count
			};
			graph.addNode(id, attributes);
			geometryChanges.push({
				kind: 'setGeometry',
				geometryId,
				geometry: { type: 'MultiLineString', coordinates: lines.map(quantize) }
			});
			vertices += count;
		}

		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_CONTOURS, graph: graph.export() }],
			geometryChanges,
			counts: { levels: graph.order, vertices },
			notes: [`${graph.order} levels, ${vertices} vertices`]
		};
	}
};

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
