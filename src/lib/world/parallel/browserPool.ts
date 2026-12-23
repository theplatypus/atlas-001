import { createRowPool } from './pool.js';
import type { PoolPort, PoolReply } from './pool.js';
import type { ConnectRequest } from './rows.worker.js';
import { setRowPoolFactory } from './rows.js';

/**
 * The browser's row threads: one set for the whole app, started by the page
 * and shared with the workers that run whole stages, which would otherwise
 * each need a set of their own.
 */

/** More threads than this gain little: a few rows of mountains hold the last one up. */
const MOST_THREADS = 8;

let threads: Worker[] | undefined;

/** The page's threads, started on first use; none where workers are missing or fail to start. */
function rowThreads(): Worker[] {
	if (threads) return threads;
	threads = [];
	if (typeof Worker === 'undefined' || typeof window === 'undefined') return threads;
	// One core is left to the page and one to the stage's own worker.
	const count = Math.min(MOST_THREADS, (navigator.hardwareConcurrency || 1) - 2);
	if (count < 2) return threads;
	try {
		for (let k = 0; k < count; k++) {
			threads.push(new Worker(new URL('./rows.worker.ts', import.meta.url), { type: 'module' }));
		}
	} catch {
		for (const thread of threads) thread.terminate();
		threads = [];
	}
	return threads;
}

/** Lets the page's own row kernels run on the threads, and starts them: a world made at once then finds them ready. */
export function installBrowserRowPool(): void {
	const workers = rowThreads();
	if (workers.length === 0) return;
	// Listening from the start: a thread that cannot load says so once.
	const pool = createRowPool(
		workers.map((worker) => ({
			post: (message) => worker.postMessage(message),
			listen(onMessage, onError) {
				worker.addEventListener('message', (event: MessageEvent<PoolReply>) =>
					onMessage(event.data)
				);
				worker.addEventListener('error', (event) =>
					onError(new Error(event.message || 'Row thread failed'))
				);
			},
			// The stage workers use the threads too.
			terminate() {}
		}))
	);
	setRowPoolFactory(() => pool);
}

/** The first message a stage worker gets, when there are threads for it to use. */
export interface RowThreadsMessage {
	rowThreads: MessagePort[];
}

/** Gives a stage worker its own line to each of the page's threads. */
export function lendRowThreads(stage: Worker): void {
	const ports = rowThreads().map((thread) => {
		const { port1, port2 } = new MessageChannel();
		thread.postMessage({ type: 'connect', port: port1 } satisfies ConnectRequest, [port1]);
		return port2;
	});
	if (ports.length > 0) stage.postMessage({ rowThreads: ports } satisfies RowThreadsMessage, ports);
}

/** In a stage worker: takes the threads lent. False if `message` is something else. */
export function takeRowThreads(message: object): message is RowThreadsMessage {
	if (!('rowThreads' in message)) return false;
	const ports = (message as RowThreadsMessage).rowThreads.map((port): PoolPort => ({
		post: (request) => port.postMessage(request),
		listen(onMessage) {
			port.onmessage = (event: MessageEvent<PoolReply>) => onMessage(event.data);
		},
		terminate: () => port.close()
	}));
	setRowPoolFactory(() => createRowPool(ports));
	return true;
}
