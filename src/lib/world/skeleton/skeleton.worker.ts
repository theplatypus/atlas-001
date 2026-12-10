/// <reference lib="webworker" />
import { generateSkeleton } from './generate.js';
import { skeletonTransfers } from './transfer.js';
import type { SkeletonInput, SkeletonOutput } from './types.js';

export interface SkeletonRequest {
	id: number;
	input: SkeletonInput;
}

export type SkeletonResponse =
	{ id: number; output: SkeletonOutput } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<SkeletonRequest>) => {
	const { id, input } = event.data;
	try {
		const output = generateSkeleton(input);
		// The result's buffers are transferred, not copied.
		scope.postMessage({ id, output } satisfies SkeletonResponse, skeletonTransfers(output));
	} catch (error) {
		scope.postMessage({
			id,
			error: error instanceof Error ? error.message : String(error)
		} satisfies SkeletonResponse);
	}
};
