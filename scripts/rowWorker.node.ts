// A row-pool thread under Node: what `rows.worker.ts` is in the browser.
// Bundled by `nodeRowPool.ts` before it is started.
import { parentPort } from 'node:worker_threads';
import { serveRows } from '../src/lib/world/parallel/pool.js';
import type { PoolRequest } from '../src/lib/world/parallel/pool.js';

const port = parentPort!;
const handle = serveRows((reply, transfer) => port.postMessage(reply, transfer));
port.on('message', (request: PoolRequest) => handle(request));
