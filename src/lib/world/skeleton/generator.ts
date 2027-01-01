import { lendRowThreads } from '../parallel/browserPool.js';
import { runRows } from '../parallel/rows.js';
import { skeletonSteps } from './generate.js';
import { copyForTransfer } from './transfer.js';
import type { SkeletonGenerator, SkeletonInput, SkeletonOutput } from './types.js';
import type { SkeletonResponse } from './skeleton.worker.js';

/** Runs the skeleton on the calling thread. Used in tests and as a fallback. */
export const inlineSkeletonGenerator: SkeletonGenerator = {
	label: 'main thread',
	generate: (input) => runRows(skeletonSteps(input), input.landMaskWidth * input.landMaskHeight)
};

/** Runs the skeleton in a Web Worker. */
export function createWorkerSkeletonGenerator(): SkeletonGenerator {
	const worker = new Worker(new URL('./skeleton.worker.ts', import.meta.url), { type: 'module' });
	lendRowThreads(worker);
	const pending = new Map<
		number,
		{ resolve: (value: SkeletonOutput) => void; reject: (reason: Error) => void }
	>();
	let nextId = 0;

	worker.onmessage = (event: MessageEvent<SkeletonResponse>) => {
		const message = event.data;
		const entry = pending.get(message.id);
		if (!entry) return;
		pending.delete(message.id);
		if ('error' in message) entry.reject(new Error(message.error));
		else entry.resolve(message.output);
	};
	worker.onerror = (event) => {
		const error = new Error(event.message || 'Skeleton worker failed');
		for (const entry of pending.values()) entry.reject(error);
		pending.clear();
	};

	return {
		label: 'web worker',
		generate(input: SkeletonInput): Promise<SkeletonOutput> {
			const id = nextId++;
			return new Promise<SkeletonOutput>((resolve, reject) => {
				pending.set(id, { resolve, reject });
				const copy = copyForTransfer(input);
				worker.postMessage({ id, input: copy.input }, copy.transfer);
			});
		},
		dispose() {
			worker.terminate();
			pending.clear();
		}
	};
}

let cached: SkeletonGenerator | undefined;

/**
 * Picks the best available generator once and reuses it: a worker in the
 * browser, the calling thread where there is none or it cannot be made.
 */
export function getSkeletonGenerator(): SkeletonGenerator {
	if (cached) return cached;
	if (typeof Worker === 'undefined' || typeof window === 'undefined') {
		cached = inlineSkeletonGenerator;
		return cached;
	}
	try {
		cached = createWorkerSkeletonGenerator();
	} catch {
		cached = inlineSkeletonGenerator;
	}
	return cached;
}

/** Stops the generator; the next use makes another. */
export function resetSkeletonGenerator(): void {
	cached?.dispose?.();
	cached = undefined;
}
