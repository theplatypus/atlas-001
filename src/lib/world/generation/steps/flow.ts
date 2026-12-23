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
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_ACCUMULATION,
	FIELD_FLOW_DIFFUSE,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT
} from '../../model/types.js';
import { getFlowGenerator } from '../flow/generator.js';
import type { FlowParams } from '../flow/types.js';
import { gridGeometry } from '../gridGeometry.js';
import { hashString } from '../rng.js';
import { landFromElevation } from '../land.js';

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
	description: 'Fills depressions, then finds which way water runs and how much gathers.',
	inputs: [ARTIFACT_HEIGHT, ARTIFACT_SKELETON],
	outputs: [ARTIFACT_FLOW_DIRECTION, ARTIFACT_FLOW_ACCUMULATION],
	contents: {
		// The filled surface is what the directions descend, so it goes with them.
		[ARTIFACT_FLOW_DIRECTION]: {
			fields: [FIELD_FLOW_DIRECTION, FIELD_FILLED_HEIGHT, FIELD_FLOW_DIFFUSE]
		},
		[ARTIFACT_FLOW_ACCUMULATION]: { fields: [FIELD_FLOW_ACCUMULATION] }
	},

	defaultParams: {
		fillEpsilon: 0.01,
		drainAtBorder: true,
		wander: 1,
		diffuseFlow: 1,
		channelArea: 0.3
	},

	paramSpecs: [
		{
			key: 'fillEpsilon',
			label: 'Fill epsilon',
			summary: 'Slope left across a filled basin so water still drains through it.',
			unit: 'm',
			scale: 'log',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.005
		},
		{
			key: 'drainAtBorder',
			label: 'Drain at world edge',
			summary: 'Lets water leave at the edge of the world as well as into the sea.',
			kind: 'boolean'
		},
		{
			key: 'wander',
			label: 'Wander',
			summary: 'How freely water picks between nearly equal ways down, joining streams.',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05
		},
		{
			key: 'diffuseFlow',
			label: 'Diffuse flow',
			summary: 'How broadly water spreads over gentle ground before it gathers into channels.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'channelArea',
			label: 'Channel area',
			summary: 'Land it takes to gather a channel, below which water still spreads.',
			unit: 'deg²',
			scale: 'log',
			kind: 'number',
			min: 0.05,
			max: 5,
			step: 0.05
		}
	],

	async run(world, params, context): Promise<WorldPatch> {
		const height = world.fields.get(FIELD_HEIGHT);
		if (!height) {
			return {
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_FLOW_DIRECTION },
					{ kind: 'removeField', fieldId: FIELD_FLOW_ACCUMULATION },
					{ kind: 'removeField', fieldId: FIELD_FILLED_HEIGHT },
					{ kind: 'removeField', fieldId: FIELD_FLOW_DIFFUSE }
				],
				counts: { cells: 0 }
			};
		}

		// Land is the ground above the sea, islands included: they drain to
		// their own shores.
		const mask = landFromElevation(world, height.width, height.height);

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
				},
				output.diffuse
					? {
							kind: 'setField',
							fieldId: FIELD_FLOW_DIFFUSE,
							width: output.width,
							height: output.height,
							extent,
							data: output.diffuse
						}
					: { kind: 'removeField', fieldId: FIELD_FLOW_DIFFUSE }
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
