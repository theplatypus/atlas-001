/// <reference lib="webworker" />
import { computeFlow } from './computeFlow.js';
import type { FlowInput, FlowOutput } from './types.js';

export interface FlowRequest {
	id: number;
	input: FlowInput;
}

export type FlowResponse = { id: number; output: FlowOutput } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<FlowRequest>) => {
	const { id, input } = event.data;
	try {
		const output = computeFlow(input);
		scope.postMessage({ id, output } satisfies FlowResponse, [
			output.direction.buffer,
			output.accumulation.buffer,
			output.filled.buffer,
			...(output.diffuse ? [output.diffuse.buffer] : [])
		]);
	} catch (error) {
		scope.postMessage({
			id,
			error: error instanceof Error ? error.message : String(error)
		} satisfies FlowResponse);
	}
};
