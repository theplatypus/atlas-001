/// <reference lib="webworker" />
import { heightSteps } from './computeHeight.js';
import { takeRowThreads } from '../../parallel/browserPool.js';
import type { RowThreadsMessage } from '../../parallel/browserPool.js';
import { runRows } from '../../parallel/rows.js';
import type { HeightInput, HeightOutput } from './types.js';

export interface HeightRequest {
	id: number;
	input: HeightInput;
}

export type HeightResponse = { id: number; output: HeightOutput } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<HeightRequest | RowThreadsMessage>) => {
	if (takeRowThreads(event.data)) return;
	const { id, input } = event.data;
	try {
		const output = await runRows(heightSteps(input));
		// The result buffer is transferred, not copied.
		scope.postMessage({ id, output } satisfies HeightResponse, [
			output.data.buffer,
			output.regionMin.buffer,
			output.regionMean.buffer,
			output.regionMax.buffer,
			output.islands.buffer,
			output.sediment.buffer,
			...(output.deltaLand ? [output.deltaLand.buffer] : []),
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
