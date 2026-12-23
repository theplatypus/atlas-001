import { climateSteps } from './computeClimate.js';
import { lendRowThreads } from '../../parallel/browserPool.js';
import { runRows } from '../../parallel/rows.js';
import type { ClimateGenerator, ClimateInput, ClimateOutput } from './types.js';
import type { ClimateResponse } from './climate.worker.js';

export const inlineClimateGenerator: ClimateGenerator = {
	label: 'main thread',
	generate: (input) => runRows(climateSteps(input), input.width * input.gridHeight)
};

export function createWorkerClimateGenerator(): ClimateGenerator {
	const worker = new Worker(new URL('./climate.worker.ts', import.meta.url), { type: 'module' });
	lendRowThreads(worker);
	const pending = new Map<
		number,
		{ resolve: (value: ClimateOutput) => void; reject: (reason: Error) => void }
	>();
	let nextId = 0;

	worker.onmessage = (event: MessageEvent<ClimateResponse>) => {
		const message = event.data;
		const entry = pending.get(message.id);
		if (!entry) return;
		pending.delete(message.id);
		if ('error' in message) entry.reject(new Error(message.error));
		else entry.resolve(message.output);
	};
	worker.onerror = (event) => {
		const error = new Error(event.message || 'Climate worker failed');
		for (const entry of pending.values()) entry.reject(error);
		pending.clear();
	};

	return {
		label: 'web worker',
		generate(input: ClimateInput): Promise<ClimateOutput> {
			const id = nextId++;
			return new Promise<ClimateOutput>((resolve, reject) => {
				pending.set(id, { resolve, reject });
				// Copied before transfer so the world keeps its own fields.
				const height = new Float32Array(input.height);
				const landMask = new Float32Array(input.landMask);
				const sites = new Float64Array(input.sites);
				worker.postMessage({ id, input: { ...input, height, landMask, sites } }, [
					height.buffer,
					landMask.buffer,
					sites.buffer
				]);
			});
		},
		dispose() {
			worker.terminate();
			pending.clear();
		}
	};
}

let cached: ClimateGenerator | undefined;

export function getClimateGenerator(): ClimateGenerator {
	if (cached) return cached;
	if (typeof Worker === 'undefined' || typeof window === 'undefined') {
		cached = inlineClimateGenerator;
		return cached;
	}
	try {
		cached = createWorkerClimateGenerator();
	} catch {
		cached = inlineClimateGenerator;
	}
	return cached;
}

export function resetClimateGenerator(): void {
	cached?.dispose?.();
	cached = undefined;
}
