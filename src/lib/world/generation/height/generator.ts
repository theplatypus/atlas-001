import { heightSteps } from './computeHeight.js';
import { lendRowThreads } from '../../parallel/browserPool.js';
import { runRows } from '../../parallel/rows.js';
import type { HeightGenerator, HeightInput, HeightOutput } from './types.js';
import type { HeightResponse } from './height.worker.js';
import { curveTransfers } from '../../skeleton/curves.js';

/**
 * Runs the computation from the calling thread: its rows on the thread's row
 * pool if it has one, else inline. Used in tests and as a fallback.
 */
export const inlineHeightGenerator: HeightGenerator = {
	label: 'main thread',
	generate: (input) => runRows(heightSteps(input))
};

/**
 * Runs the computation in a Web Worker.
 *
 * The land mask is copied before being posted so transferring its buffer can
 * never detach the field the world still owns.
 */
export function createWorkerHeightGenerator(): HeightGenerator {
	const worker = new Worker(new URL('./height.worker.ts', import.meta.url), { type: 'module' });
	lendRowThreads(worker);
	const pending = new Map<
		number,
		{ resolve: (value: HeightOutput) => void; reject: (reason: Error) => void }
	>();
	let nextId = 0;

	worker.onmessage = (event: MessageEvent<HeightResponse>) => {
		const message = event.data;
		const entry = pending.get(message.id);
		if (!entry) return;
		pending.delete(message.id);
		if ('error' in message) entry.reject(new Error(message.error));
		else entry.resolve(message.output);
	};
	worker.onerror = (event) => {
		const error = new Error(event.message || 'Height worker failed');
		for (const entry of pending.values()) entry.reject(error);
		pending.clear();
	};

	return {
		label: 'web worker',
		generate(input: HeightInput): Promise<HeightOutput> {
			const id = nextId++;
			return new Promise<HeightOutput>((resolve, reject) => {
				pending.set(id, { resolve, reject });
				// Copied before transfer: transferring the caller's buffers would
				// detach the field and the region sites the world still owns.
				const landMask = new Float32Array(input.landMask);
				const sites = new Float64Array(input.sites);
				const tectonics = input.tectonics ? new Float32Array(input.tectonics) : undefined;
				const hotspotRelief = input.hotspotRelief
					? new Float32Array(input.hotspotRelief)
					: undefined;
				const sutureRelief = input.sutureRelief ? new Float32Array(input.sutureRelief) : undefined;
				const arcRelief = input.arcRelief ? new Float32Array(input.arcRelief) : undefined;
				const runoff = input.runoff
					? { ...input.runoff, data: new Float32Array(input.runoff.data) }
					: undefined;
				worker.postMessage(
					{
						id,
						input: {
							...input,
							landMask,
							sites,
							...(tectonics ? { tectonics } : {}),
							...(hotspotRelief ? { hotspotRelief } : {}),
							...(sutureRelief ? { sutureRelief } : {}),
							...(arcRelief ? { arcRelief } : {}),
							...(runoff ? { runoff } : {})
						}
					},
					[
						landMask.buffer,
						sites.buffer,
						...(tectonics ? [tectonics.buffer] : []),
						...(hotspotRelief ? [hotspotRelief.buffer] : []),
						...(sutureRelief ? [sutureRelief.buffer] : []),
						...(arcRelief ? [arcRelief.buffer] : []),
						...(runoff ? [runoff.data.buffer] : []),
						// Made for this run alone: sent without a copy.
						...(input.skeleton ? curveTransfers(input.skeleton.curves) : [])
					]
				);
			});
		},
		dispose() {
			worker.terminate();
			pending.clear();
		}
	};
}

let cached: HeightGenerator | undefined;

/**
 * Picks the best available generator once and reuses it.
 *
 * Node (unit tests) has no `Worker`, and worker construction can still fail in
 * a browser, so the inline generator is always the fallback: terrain generation
 * degrades to a slower path rather than breaking.
 */
export function getHeightGenerator(): HeightGenerator {
	if (cached) return cached;
	if (typeof Worker === 'undefined' || typeof window === 'undefined') {
		cached = inlineHeightGenerator;
		return cached;
	}
	try {
		cached = createWorkerHeightGenerator();
	} catch {
		cached = inlineHeightGenerator;
	}
	return cached;
}

/** Stops the generator; the next use makes another. */
export function resetHeightGenerator(): void {
	cached?.dispose?.();
	cached = undefined;
}
