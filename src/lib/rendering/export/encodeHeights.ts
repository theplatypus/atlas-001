import { encodeGrey16 } from './png16.js';

/** Elevations to write as a heightmap, and what black and white stand for, all in metres. */
export interface HeightsToEncode {
	width: number;
	height: number;
	metres: Float32Array;
	min: number;
	max: number;
	text: Record<string, string>;
}

export type HeightsEncoder = (
	heights: HeightsToEncode,
	signal?: AbortSignal
) => Promise<Uint8Array<ArrayBuffer>[]>;

/** The file's parts: `min` and below black, `max` white, even steps between. */
export const encodeHeights: HeightsEncoder = ({ width, height, metres, min, max, text }) => {
	const scale = max > min ? 65535 / (max - min) : 0;
	const row = (y: number, out: Uint16Array) => {
		const from = y * width;
		for (let x = 0; x < width; x++) {
			out[x] = Math.max(0, Math.round((metres[from + x]! - min) * scale));
		}
	};
	return encodeGrey16({ width, height, row, text });
};

/** The same on a thread of its own, which ends with it or once the signal is aborted. */
export const encodeInWorker: HeightsEncoder = async (heights, signal) => {
	const worker = new Worker(new URL('./encode.worker.ts', import.meta.url), { type: 'module' });
	try {
		return await new Promise((resolve, reject) => {
			signal?.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
			worker.onmessage = (event: MessageEvent<Uint8Array<ArrayBuffer>[]>) => resolve(event.data);
			worker.onerror = (event) => reject(new Error(event.message));
			worker.postMessage(heights, [heights.metres.buffer]);
		});
	} finally {
		worker.terminate();
	}
};
