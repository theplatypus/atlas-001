/// <reference lib="webworker" />
import { serveRows } from './pool.js';
import type { PoolReply, PoolRequest } from './pool.js';

/**
 * A row-pool thread in the browser. It answers the page that started it, and
 * whoever is at the other end of each port the page hands it: the stage
 * workers, which share the same threads.
 */

/** Sent by the page: a stage worker's line to this thread. */
export interface ConnectRequest {
	type: 'connect';
	port: MessagePort;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

const own = serveRows((reply, transfer) => scope.postMessage(reply, transfer));

scope.onmessage = (event: MessageEvent<PoolRequest | ConnectRequest>) => {
	const message = event.data;
	if (message.type !== 'connect') {
		own(message);
		return;
	}
	const { port } = message;
	const handle = serveRows((reply: PoolReply, transfer) => port.postMessage(reply, transfer));
	port.onmessage = (request: MessageEvent<PoolRequest>) => handle(request.data);
};
