import { burnValleys } from '../../skeleton/burn.js';
import { skeletonCurves } from '../../skeleton/curves.js';
import type { GenerationStep } from '../../pipeline/step.js';
import type { WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_FLOW_ACCUMULATION,
	ARTIFACT_FLOW_DIRECTION,
	ARTIFACT_HEIGHT,
	ARTIFACT_SKELETON,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS,
	ARTIFACT_LAND_MASK,
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_ACCUMULATION,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	FIELD_LAND_MASK
} from '../../model/types.js';
import { getFlowGenerator } from '../flow/generator.js';
import type { FlowParams } from '../flow/types.js';
import { gridGeometry } from '../gridGeometry.js';
import { hashString } from '../rng.js';
import { landMaskWithIslands } from '../land.js';

const STEP_ID = 'flow';

export type { FlowParams };

/**
 * Phase 7a - flow routing.
 *
 * Kept separate from river extraction so that retuning what counts as a river
 * does not redo the expensive depression fill and accumulation.
 */
export const flowStep: GenerationStep<FlowParams> = {
	id: STEP_ID,
	label: 'Flow routing',
	description: 'Fills depressions, then computes D8 flow direction and accumulation.',
	inputs: [ARTIFACT_LAND_MASK, ARTIFACT_HEIGHT, ARTIFACT_SKELETON],
	outputs: [ARTIFACT_FLOW_DIRECTION, ARTIFACT_FLOW_ACCUMULATION],
	contents: {
		// The filled surface is what the directions descend, so it goes with them.
		[ARTIFACT_FLOW_DIRECTION]: { fields: [FIELD_FLOW_DIRECTION, FIELD_FILLED_HEIGHT] },
		[ARTIFACT_FLOW_ACCUMULATION]: { fields: [FIELD_FLOW_ACCUMULATION] }
	},

	defaultParams: { fillEpsilon: 0.01, drainAtBorder: true, wander: 1 },

	paramSpecs: [
		{
			key: 'fillEpsilon',
			label: 'Fill epsilon (m)',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.005,
			help: 'Gradient left across a filled basin so water still drains through it.'
		},
		{
			key: 'drainAtBorder',
			label: 'Drain at world edge',
			kind: 'boolean',
			help: 'Treat the map border as an outlet as well as the ocean.'
		},
		{
			key: 'wander',
			label: 'Wander',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05,
			help: 'How freely water picks between nearly equal ways down. 0 always takes the steepest, which on a plain gives rows of parallel streams that never join; higher makes them wander and run together into networks.'
		}
	],

	async run(world, params, context): Promise<WorldPatch> {
		const height = world.fields.get(FIELD_HEIGHT);
		const landMask = world.fields.get(FIELD_LAND_MASK);
		if (!height || !landMask) {
			return {
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_FLOW_DIRECTION },
					{ kind: 'removeField', fieldId: FIELD_FLOW_ACCUMULATION },
					{ kind: 'removeField', fieldId: FIELD_FILLED_HEIGHT }
				],
				counts: { cells: 0 }
			};
		}

		// The mask is generated at its own resolution; flow must be routed on the
		// terrain grid, so resample once here rather than inside the kernel.
		// Volcanic islands are land too, and drain to their own shores.
		const mask = landMaskWithIslands(world, height.width, height.height);

		// Water in the mountains runs down the skeleton's valleys.
		const valleys = world.graphs.get(GRAPH_SKELETON_VALLEYS);
		const ridges = world.graphs.get(GRAPH_SKELETON_RIDGES);
		const burned =
			valleys && ridges && valleys.order > 0
				? burnValleys(
						skeletonCurves(valleys, ridges),
						world.metadata.extent,
						height.width,
						height.height
					)
				: undefined;
		const generator = getFlowGenerator();
		const output = await generator.generate({
			extent: world.metadata.extent,
			height: height.data,
			width: height.width,
			height_: height.height,
			landMask: mask,
			params,
			geometry: gridGeometry(world.metadata.extent, height.width, height.height),
			seed: hashString(`${context.seedNamespace}::wander`)[0],
			...(burned ? { burn: burned.bed, route: burned.route } : {})
		});

		const extent = world.metadata.extent;
		return {
			fieldChanges: [
				{
					kind: 'setField',
					fieldId: FIELD_FLOW_DIRECTION,
					width: output.width,
					height: output.height,
					extent,
					data: output.direction
				},
				{
					kind: 'setField',
					fieldId: FIELD_FLOW_ACCUMULATION,
					width: output.width,
					height: output.height,
					extent,
					data: output.accumulation
				},
				{
					kind: 'setField',
					fieldId: FIELD_FILLED_HEIGHT,
					width: output.width,
					height: output.height,
					extent,
					data: output.filled
				}
			],
			counts: {
				cells: output.width * output.height,
				filledCells: output.filledCells,
				maxAccumulation: Math.round(output.maxAccumulation)
			},
			notes: [`routed on the ${generator.label} in ${output.computeMs} ms`]
		};
	}
};
