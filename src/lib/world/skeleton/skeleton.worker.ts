/// <reference lib="webworker" />
import { takeRowThreads } from '../parallel/browserPool.js';
import type { RowThreadsMessage } from '../parallel/browserPool.js';
import { runRows } from '../parallel/rows.js';
import { skeletonSteps } from './generate.js';
import { skeletonTransfers } from './transfer.js';
import type { SkeletonInput, SkeletonOutput } from './types.js';

export interface SkeletonRequest {
	id: number;
	input: SkeletonInput;
}

export type SkeletonResponse =
	{ id: number; output: SkeletonOutput } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<SkeletonRequest | RowThreadsMessage>) => {
	if (takeRowThreads(event.data)) return;
	const { id, input } = event.data;
	try {
		const output = await runRows(skeletonSteps(input), input.landMaskWidth * input.landMaskHeight);
		// The result's buffers are transferred, not copied.
		scope.postMessage({ id, output } satisfies SkeletonResponse, skeletonTransfers(output));
	} catch (error) {
		scope.postMessage({
			id,
			error: error instanceof Error ? error.message : String(error)
		} satisfies SkeletonResponse);
	}
};
