// Starts a row pool of Node threads for the scripts that generate worlds
// outside the browser (bench, profile, hashes).
//
// The thread's entry is bundled with esbuild first: Node threads cannot load
// the TypeScript sources as Vite serves them to the scripts.

import { rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { build } from 'esbuild';
import { createRowPool } from '../src/lib/world/parallel/pool.js';
import type { PoolPort, PoolReply } from '../src/lib/world/parallel/pool.js';
import { setRowPoolFactory } from '../src/lib/world/parallel/rows.js';

/** Threads to use when none is asked for: every core but the calling thread's. */
export function defaultThreads(): number {
	return Math.max(1, availableParallelism() - 1);
}

/**
 * Makes the generation kernels run their rows on `threads` Node threads.
 * Returns a function that stops them; 0 threads leaves everything inline.
 */
export async function installNodeRowPool(threads: number): Promise<() => void> {
	if (threads <= 0) {
		setRowPoolFactory(undefined);
		return () => {};
	}
	const outfile = join(tmpdir(), `atlas-001-row-worker-${process.pid}.mjs`);
	await build({
		entryPoints: [fileURLToPath(new URL('./rowWorker.node.ts', import.meta.url))],
		bundle: true,
		format: 'esm',
		platform: 'node',
		target: 'node22',
		outfile,
		logLevel: 'error'
	});
	const workers = Array.from({ length: threads }, () => new Worker(outfile));
	const ports: PoolPort[] = workers.map((worker) => ({
		post: (message) => worker.postMessage(message),
		listen(onMessage, onError) {
			worker.on('message', (reply: PoolReply) => onMessage(reply));
			worker.on('error', onError);
		},
		terminate: () => void worker.terminate()
	}));
	const pool = createRowPool(ports);
	setRowPoolFactory(() => pool);
	return () => {
		setRowPoolFactory(undefined);
		pool.dispose();
		rmSync(outfile, { force: true });
	};
}

/** The `--threads N` option of a script's arguments: the default if given bare or absent, unless `fallback` says otherwise. */
export function threadsOption(argv: string[], fallback = 0): number {
	const at = argv.indexOf('--threads');
	if (at < 0) return fallback;
	const next = argv[at + 1];
	return next !== undefined && /^\d+$/.test(next) ? Number(next) : defaultThreads();
}
