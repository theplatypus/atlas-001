import type { GenerationStep } from '../../pipeline/step.js';
import type { WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_FLOW_ACCUMULATION,
	ARTIFACT_FLOW_DIRECTION,
	ARTIFACT_HEIGHT,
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
	inputs: [ARTIFACT_LAND_MASK, ARTIFACT_HEIGHT],
	outputs: [ARTIFACT_FLOW_DIRECTION, ARTIFACT_FLOW_ACCUMULATION],

	defaultParams: { fillEpsilon: 0.01, drainAtBorder: true },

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
		}
	],

	async run(world, params): Promise<WorldPatch> {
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
		const mask = resample(
			landMask.data,
			landMask.width,
			landMask.height,
			height.width,
			height.height
		);

		const generator = getFlowGenerator();
		const output = await generator.generate({
			extent: world.metadata.extent,
			height: height.data,
			width: height.width,
			height_: height.height,
			landMask: mask,
			params,
			geometry: gridGeometry(world.metadata.extent, height.width, height.height)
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

/** Nearest-neighbour resample onto the terrain grid. */
function resample(
	data: Float32Array,
	fromWidth: number,
	fromHeight: number,
	toWidth: number,
	toHeight: number
): Float32Array {
	if (fromWidth === toWidth && fromHeight === toHeight) return data;
	const out = new Float32Array(toWidth * toHeight);
	for (let row = 0; row < toHeight; row++) {
		const sourceRow = Math.min(fromHeight - 1, Math.floor(((row + 0.5) / toHeight) * fromHeight));
		for (let col = 0; col < toWidth; col++) {
			const sourceCol = Math.min(fromWidth - 1, Math.floor(((col + 0.5) / toWidth) * fromWidth));
			out[row * toWidth + col] = data[sourceRow * fromWidth + sourceCol]!;
		}
	}
	return out;
}
