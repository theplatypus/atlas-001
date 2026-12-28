import type { World } from '$world/model/types.js';
import { partsOf, transferable } from '$world/serialization/worldParts.js';
import { encodeAtOnce } from './encodeAtOnce.js';
import type { WorldFiles } from './encodeAtOnce.js';
import type { EncodeRequest, EncodeResponse } from './encode.worker.js';

/** How long the page may be held up at a time while a world is copied. */
const SLICE_MS = 8;

/**
 * The two files of a world, made on a thread of their own. The world is copied
 * to it a little at a time, and `changed` says whether it has been edited, or
 * run, since the start: the copy is then of no use, and the answer is null.
 * Once copied, it may change.
 */
export async function encodeWorld(
	world: World,
	changed: () => boolean
): Promise<WorldFiles | null> {
	try {
		return await encodeOnThread(world, changed);
	} catch (error) {
		// A thread that does not start must not cost the world: the site may have
		// been updated since the page was opened, and its old files be gone.
		console.warn('Saving on the page itself:', error);
		return changed() ? null : encodeAtOnce(world);
	}
}

async function encodeOnThread(world: World, changed: () => boolean): Promise<WorldFiles | null> {
	// One per save: a planet's copy is freed with it.
	const worker = new Worker(new URL('./encode.worker.ts', import.meta.url), { type: 'module' });
	try {
		const answer = new Promise<WorldFiles>((resolve, reject) => {
			worker.onmessage = ({ data }: MessageEvent<EncodeResponse>) => {
				if ('files' in data) resolve(data.files);
				else reject(new Error(data.error));
			};
			worker.onerror = (event) => reject(new Error(event.message || 'The thread did not start'));
		});
		// Awaited below, unless the copy is given up.
		answer.catch(() => {});
		const send = (part: EncodeRequest, handed: Transferable[] = []): void =>
			worker.postMessage(part, handed);
		let since = performance.now();
		for (const part of partsOf(world)) {
			send(part, transferable(part));
			if (performance.now() - since < SLICE_MS) continue;
			await nextTask();
			if (changed()) return null;
			since = performance.now();
		}
		send(null);
		return await answer;
	} finally {
		worker.terminate();
	}
}

/** Lets the page draw and answer. Unlike a timer, it is not slowed down in a hidden tab. */
function nextTask(): Promise<void> {
	return new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			resolve();
		};
		port2.postMessage(null);
	});
}
