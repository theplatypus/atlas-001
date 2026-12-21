import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { WorldPatch } from '../../pipeline/patch.js';
import { ARTIFACT_CONTROL_POINTS, GRAPH_CONTROL_POINTS } from '../../model/types.js';
import { generatedControlPointId } from '../../model/ids.js';
import { sampleSpacedPoints } from '../sampling.js';

const STEP_ID = 'controlPoints';

export interface ControlPointParams extends Record<string, unknown> {
	count: number;
	minSpacing: number;
	margin: number;
	attemptsPerPoint: number;
}

export interface ControlPointAttributes {
	x: number;
	y: number;
	locked: boolean;
	manual: boolean;
	/** True once a moveControlPoint edit has been replayed onto this node. */
	moved?: boolean;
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
		attemptsPerPoint: 30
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
			summary: 'Closest two control points may lie, in world units; 0 picks it from the count.',
			kind: 'number',
			min: 0,
			max: 10,
			step: 0.1,
			help: '0 derives the spacing from the extent and the point count.'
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
			summary: 'Tries to place each point before giving up; more packs points more evenly.',
			kind: 'number',
			min: 1,
			max: 200,
			step: 1
		}
	],

	run(world, params, context): WorldPatch {
		const rng = context.rng.forStep(STEP_ID);
		const positions = sampleSpacedPoints(rng, {
			extent: world.metadata.extent,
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
