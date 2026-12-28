import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { WorldPatch } from '../../pipeline/patch.js';
import { ARTIFACT_CONTROL_POINTS, GRAPH_CONTROL_POINTS } from '../../model/types.js';
import type { ReadonlyWorld } from '../../model/types.js';
import { generatedControlPointId } from '../../model/ids.js';
import { sampleSpacedPoints, withinLatitude, type Sampler } from '../sampling.js';

const STEP_ID = 'controlPoints';

export interface ControlPointParams extends Record<string, unknown> {
	count: number;
	minSpacing: number;
	margin: number;
	attemptsPerPoint: number;
	sampler: Sampler;
	/** How far from the equator a planet's points are placed, in degrees. */
	latitudeLimit: number;
}

export interface ControlPointAttributes {
	x: number;
	y: number;
	locked: boolean;
	manual: boolean;
	/** True once a moveControlPoint edit has been replayed onto this node. */
	moved?: boolean;
}

/** A world's "Latitude limit", for the stages that place things after the points. */
export function latitudeLimitOf(world: ReadonlyWorld): number {
	const params = { ...controlPointsStep.defaultParams, ...world.pipeline.stepParams[STEP_ID] };
	return params.latitudeLimit;
}

/**
 * Phase 1 — control points.
 *
 * Produces the `controlPoints` graph. It carries no edges yet: the relational
 * structure appears one stage later, in the region graph.
 */
export const controlPointsStep: GenerationStep<ControlPointParams> = {
	id: STEP_ID,
	label: 'Control points',
	description: 'Seeds the world with well-spread control points.',
	inputs: [],
	outputs: [ARTIFACT_CONTROL_POINTS],
	contents: {
		[ARTIFACT_CONTROL_POINTS]: { graphs: [GRAPH_CONTROL_POINTS] }
	},

	defaultParams: {
		count: 180,
		minSpacing: 0,
		margin: 0.5,
		attemptsPerPoint: 30,
		sampler: 'poisson',
		latitudeLimit: 90
	},

	paramSpecs: [
		{
			key: 'count',
			label: 'Control point count',
			summary: 'Seeds of the regions; fewer points make bigger regions and chunkier land.',
			scale: 'log',
			kind: 'number',
			min: 4,
			max: 2000,
			step: 1
		},
		{
			key: 'minSpacing',
			label: 'Min spacing',
			summary: 'Least distance between control points, in world units; 0 leaves it to the count.',
			kind: 'number',
			min: 0,
			max: 10,
			step: 0.1
		},
		{
			key: 'margin',
			label: 'Border margin',
			summary: 'Gap kept free of control points along the edge of the world, in world units.',
			kind: 'number',
			min: 0,
			max: 10,
			step: 0.1
		},
		{
			key: 'attemptsPerPoint',
			label: 'Attempts / point',
			summary: 'Tries around each point before moving on; more pack the points a little closer.',
			kind: 'number',
			min: 1,
			max: 200,
			step: 1
		},
		{
			key: 'sampler',
			label: 'Point sampler',
			summary: 'How points are scattered; dart throwing is how worlds saved earlier were made.',
			kind: 'choice',
			options: [
				{ value: 'poisson', label: 'Poisson disc' },
				{ value: 'dart', label: 'Dart throwing' }
			]
		},
		{
			key: 'latitudeLimit',
			label: 'Latitude limit',
			summary: "How far from the equator a planet's control points and hotspots are placed.",
			unit: '°',
			kind: 'number',
			min: 10,
			max: 90,
			step: 1
		}
	],

	run(world, params, context): WorldPatch {
		const rng = context.rng.forStep(STEP_ID);
		const positions = sampleSpacedPoints(rng, {
			sampler: params.sampler,
			extent: withinLatitude(world.metadata.extent, params.latitudeLimit),
			count: Math.max(0, Math.floor(params.count)),
			minSpacing: params.minSpacing,
			margin: params.margin,
			attemptsPerPoint: Math.max(1, Math.floor(params.attemptsPerPoint))
		});

		const graph = new Graph({ type: 'undirected' });
		positions.forEach(([x, y], index) => {
			const attributes: ControlPointAttributes = {
				x,
				y,
				locked: false,
				manual: false
			};
			graph.addNode(generatedControlPointId(index), attributes);
		});

		return {
			graphChanges: [
				{ kind: 'replaceGraph', graphId: GRAPH_CONTROL_POINTS, graph: graph.export() }
			],
			counts: { points: graph.order, requested: Math.floor(params.count) }
		};
	}
};
