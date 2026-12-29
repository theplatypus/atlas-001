/// <reference lib="webworker" />
import { encodeHeights } from './encodeHeights.js';
import type { HeightsToEncode } from './encodeHeights.js';

/** Writes one heightmap's file off the main thread: compressing it takes most of a second. */
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async (event: MessageEvent<HeightsToEncode>) => {
	const parts = await encodeHeights(event.data);
	scope.postMessage(
		parts,
		parts.map((part) => part.buffer)
	);
};
