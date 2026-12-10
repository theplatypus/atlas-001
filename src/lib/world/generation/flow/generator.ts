import { computeFlow } from './computeFlow.js';
import type { FlowGenerator, FlowInput, FlowOutput } from './types.js';
import type { FlowResponse } from './flow.worker.js';

export const inlineFlowGenerator: FlowGenerator = {
	label: 'main thread',
	generate: async (input) => computeFlow(input)
};

export function createWorkerFlowGenerator(): FlowGenerator {
	const worker = new Worker(new URL('./flow.worker.ts', import.meta.url), { type: 'module' });
	const pending = new Map<
		number,
		{ resolve: (value: FlowOutput) => void; reject: (reason: Error) => void }
	>();
	let nextId = 0;

	worker.onmessage = (event: MessageEvent<FlowResponse>) => {
		const message = event.data;
		const entry = pending.get(message.id);
		if (!entry) return;
		pending.delete(message.id);
		if ('error' in message) entry.reject(new Error(message.error));
		else entry.resolve(message.output);
	};
	worker.onerror = (event) => {
		const error = new Error(event.message || 'Flow worker failed');
		for (const entry of pending.values()) entry.reject(error);
		pending.clear();
	};

	return {
		label: 'web worker',
		generate(input: FlowInput): Promise<FlowOutput> {
			const id = nextId++;
			return new Promise<FlowOutput>((resolve, reject) => {
				pending.set(id, { resolve, reject });
				// Copied before transfer so the world keeps its own fields.
				const height = new Float32Array(input.height);
				const landMask = new Float32Array(input.landMask);
				// The burned valleys and their route are made for this run alone: sent without a copy.
				worker.postMessage({ id, input: { ...input, height, landMask } }, [
					height.buffer,
					landMask.buffer,
					...(input.burn ? [input.burn.buffer as ArrayBuffer] : []),
					...(input.route ? [input.route.buffer as ArrayBuffer] : [])
				]);
			});
		},
		dispose() {
			worker.terminate();
			pending.clear();
		}
	};
}

let cached: FlowGenerator | undefined;

export function getFlowGenerator(): FlowGenerator {
	if (cached) return cached;
	if (typeof Worker === 'undefined' || typeof window === 'undefined') {
		cached = inlineFlowGenerator;
		return cached;
	}
	try {
		cached = createWorkerFlowGenerator();
	} catch {
		cached = inlineFlowGenerator;
	}
	return cached;
}

export function resetFlowGenerator(): void {
	cached?.dispose?.();
	cached = undefined;
}
