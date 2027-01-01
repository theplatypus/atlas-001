import { createRowPool } from './pool.js';
import type { PoolPort, PoolReply } from './pool.js';
import type { ConnectRequest } from './rows.worker.js';
import { getRowPool, setRowPoolFactory } from './rows.js';
import type { RowPool } from './rows.js';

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

/** The page's own line to the threads; none where there are no threads. */
function pagePool(): RowPool | undefined {
	const workers = rowThreads();
	if (workers.length === 0) return undefined;
	return createRowPool(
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
}

/** Lets the page's own row kernels run on the threads, and starts them: a world made at once then finds them ready. */
export function installBrowserRowPool(): void {
	setRowPoolFactory(pagePool);
	// Listening from the start: a thread that cannot load says so once.
	getRowPool();
}

/**
 * Stops the threads, with all they hold; new ones start when next needed.
 * Only while nothing runs on them, and once the stage workers they were lent
 * to have been stopped as well.
 */
export function stopRowThreads(): void {
	if (!threads?.length) return;
	for (const thread of threads) thread.terminate();
	threads = undefined;
	setRowPoolFactory(pagePool);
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
