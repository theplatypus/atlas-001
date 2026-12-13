/// <reference lib="webworker" />
import { computeHeight } from './computeHeight.js';
import type { HeightInput, HeightOutput } from './types.js';

export interface HeightRequest {
	id: number;
	input: HeightInput;
}

export type HeightResponse = { id: number; output: HeightOutput } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<HeightRequest>) => {
	const { id, input } = event.data;
	try {
		const output = computeHeight(input);
		// The result buffer is transferred, not copied.
		scope.postMessage({ id, output } satisfies HeightResponse, [
			output.data.buffer,
			output.regionMin.buffer,
			output.regionMean.buffer,
			output.regionMax.buffer,
			output.islands.buffer,
			...(output.skeleton
				? [output.skeleton.target.buffer, output.skeleton.base.buffer, output.skeleton.share.buffer]
				: [])
		]);
	} catch (error) {
		scope.postMessage({
			id,
			error: error instanceof Error ? error.message : String(error)
		} satisfies HeightResponse);
	}
};
