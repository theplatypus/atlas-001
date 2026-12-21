import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import { ARTIFACT_HEIGHT, ARTIFACT_RELIEF, FIELD_HEIGHT, GRAPH_RELIEF } from '../../model/types.js';
import { quantize } from '../../geometry/simplify.js';
import { gridGeometry } from '../gridGeometry.js';
import { traceAreaLevels } from '../vector/contour.js';

const STEP_ID = 'relief';
export const RELIEF_GEOMETRY_PREFIX = 'relief/';

/**
 * Where the tint changes, in metres.
 *
 * Closer together low down, where most land is and where small differences
 * matter - the line between a coastal plain and the hills behind it - and
 * further apart high up, as on any printed relief map. Sea level is not here:
 * the coastline stage draws it, from the land mask.
 */
export const RELIEF_LEVELS: readonly number[] = [
	-4000, -3000, -2000, -1000, -500, -200, -50, 100, 200, 350, 500, 750, 1000, 1250, 1500, 2000,
	2500, 3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000, 9000, 10000
];

export interface ReliefParams extends Record<string, unknown> {
	/** How far an outline may move to drop a vertex, in grid cells. */
	simplify: number;
}

export interface ReliefAttributes {
	/** Everything at or above this height, in metres, is inside the shape. */
	level: number;
	geometryId: string;
	polygons: number;
	vertices: number;
}

/**
 * Relief as vector shapes: the ground above each of a set of heights.
 *
 * Not bands between two heights but everything above one, so that drawn from
 * the lowest level up each covers the one before except where the ground is
 * lower. The stack then reads as banded relief - a hypsometric tint - with
 * edges as sharp at any zoom as the coastline, where the raster it replaces
 * dissolves into cells.
 *
 * Shading stays raster: light on a slope is a continuous quantity, and a
 * translucent shade over sharp bands is how printed relief maps are made too.
 */
export const reliefStep: GenerationStep<ReliefParams> = {
	id: STEP_ID,
	label: 'Relief',
	description: 'Traces the ground above each relief level as vector shapes, for banded relief.',
	inputs: [ARTIFACT_HEIGHT],
	outputs: [ARTIFACT_RELIEF],
	contents: {
		[ARTIFACT_RELIEF]: { graphs: [GRAPH_RELIEF], geometryPrefixes: [RELIEF_GEOMETRY_PREFIX] }
	},

	defaultParams: { simplify: 0.25 },

	paramSpecs: [
		{
			key: 'simplify',
			label: 'Relief band simplification',
			summary: 'How far relief band outlines may move to drop a vertex.',
			unit: 'cells',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05,
			help: 'How far an outline may move to drop a vertex, in grid cells. 0 keeps every crossing.'
		}
	],

	run(world, params): WorldPatch {
		const height = world.fields.get(FIELD_HEIGHT);
		const removeAll: GeometryPatch = {
			kind: 'removeGeometryPrefix',
			prefix: RELIEF_GEOMETRY_PREFIX
		};
		if (!height) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_RELIEF }],
				geometryChanges: [removeAll],
				counts: { levels: 0 }
			};
		}

		const [min, max] = height.minMax();
		const levels = RELIEF_LEVELS.filter((level) => level > min && level < max);
		const extent = world.metadata.extent;
		const cellSize = Math.max(
			(extent.maxX - extent.minX) / height.width,
			(extent.maxY - extent.minY) / height.height
		);
		const traced = traceAreaLevels(
			{
				values: height.data,
				width: height.width,
				height: height.height,
				extent,
				wrapX: gridGeometry(extent, height.width, height.height).wrapX
			},
			levels,
			Math.max(0, params.simplify) * cellSize
		);

		const graph = new Graph({ type: 'undirected' });
		const geometryChanges: GeometryPatch[] = [removeAll];
		let vertices = 0;
		for (const level of levels) {
			const polygons = traced.get(level) ?? [];
			if (polygons.length === 0) continue;
			const geometryId = `${RELIEF_GEOMETRY_PREFIX}${level}`;
			const coordinates = polygons.map((polygon) => polygon.rings.map(quantize));
			const count = coordinates.reduce(
				(n, rings) => n + rings.reduce((m, r) => m + r.length, 0),
				0
			);
			const attributes: ReliefAttributes = {
				level,
				geometryId,
				polygons: polygons.length,
				vertices: count
			};
			graph.addNode(`rl_${level < 0 ? 'm' : ''}${Math.abs(level)}`, attributes);
			geometryChanges.push({
				kind: 'setGeometry',
				geometryId,
				geometry: { type: 'MultiPolygon', coordinates }
			});
			vertices += count;
		}

		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_RELIEF, graph: graph.export() }],
			geometryChanges,
			counts: { levels: graph.order, vertices },
			notes: [`${graph.order} levels, ${vertices} vertices`]
		};
	}
};
