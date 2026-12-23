import { bandsFor } from './rows.js';
import type { RowArray, RowBand, RowOutput, RowPool } from './rows.js';
import { ROW_KERNELS } from './kernels.js';

/**
 * Both ends of a row pool, over whatever carries messages between threads:
 * Web Workers in the browser, `worker_threads` under Node.
 *
 * The calling thread sends a job's `shared` value once to every thread, then
 * hands out bands one at a time as threads finish theirs, so a thread given
 * slow rows (mountains) does fewer bands rather than holding the job up.
 */

/** A thread's end of the line, seen from the calling thread. */
export interface PoolPort {
	post(message: PoolRequest): void;
	listen(onMessage: (message: PoolReply) => void, onError: (error: Error) => void): void;
	terminate(): void;
}

export type PoolRequest =
	| { type: 'job'; job: number; kernel: string; shared: unknown }
	| { type: 'rows'; job: number; from: number; to: number }
	| { type: 'end'; job: number };

export type PoolReply =
	{ job: number; from: number; to: number; out: RowOutput } | { job: number; error: string };

interface Job {
	bands: Array<[number, number]>;
	next: number;
	results: RowBand[];
	resolve(bands: RowBand[]): void;
	reject(error: Error): void;
}

/** A pool over threads already started, one port each. */
export function createRowPool(ports: PoolPort[]): RowPool {
	const jobs = new Map<number, Job>();
	let nextJob = 0;
	/** A thread that failed leaves bands undone: the pool takes no more jobs. */
	let failed: Error | undefined;

	const finish = (id: number, error?: Error) => {
		const job = jobs.get(id);
		if (!job) return;
		jobs.delete(id);
		for (const port of ports) port.post({ type: 'end', job: id });
		if (error) job.reject(error);
		else job.resolve(job.results);
	};
	const give = (port: PoolPort, id: number, job: Job) => {
		if (job.next >= job.bands.length) return;
		const [from, to] = job.bands[job.next++]!;
		port.post({ type: 'rows', job: id, from, to });
	};

	for (const port of ports) {
		port.listen(
			(message) => {
				const job = jobs.get(message.job);
				if (!job) return;
				if ('error' in message) {
					finish(message.job, new Error(message.error));
					return;
				}
				job.results.push({ from: message.from, to: message.to, out: message.out });
				if (job.results.length === job.bands.length) finish(message.job);
				else give(port, message.job, job);
			},
			(error) => {
				failed = error;
				for (const id of [...jobs.keys()]) finish(id, error);
			}
		);
	}

	return {
		size: ports.length,
		run(kernel, shared, rows) {
			const id = nextJob++;
			const bands = bandsFor(rows, ports.length);
			if (failed) return Promise.reject(failed);
			if (bands.length === 0) return Promise.resolve([]);
			// Copied once into shared memory, not once per thread.
			const sent = canShare() ? shareArrays(shared) : shared;
			return new Promise<RowBand[]>((resolve, reject) => {
				const job: Job = { bands, next: 0, results: [], resolve, reject };
				jobs.set(id, job);
				for (const port of ports) {
					port.post({ type: 'job', job: id, kernel, shared: sent });
					give(port, id, job);
				}
			});
		},
		dispose() {
			for (const id of [...jobs.keys()]) finish(id, new Error('Row pool disposed'));
			for (const port of ports) port.terminate();
		}
	};
}

/**
 * Whether typed arrays can be shared between threads rather than copied:
 * always under Node, and in a browser page or worker that is cross-origin
 * isolated.
 */
function canShare(): boolean {
	if (typeof SharedArrayBuffer === 'undefined') return false;
	const isolated = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
	return isolated !== false;
}

/**
 * `value` with every typed array in it copied into shared memory, so that
 * posting it to several threads shares one copy instead of cloning one per
 * thread. Row kernels only read their shared value, so no thread can see
 * another's writes. Plain objects, arrays and maps are walked; the original
 * is left as it is.
 */
export function shareArrays<T>(value: T): T {
	const seen = new Map<unknown, unknown>();
	const walk = (item: unknown): unknown => {
		if (item === null || typeof item !== 'object') return item;
		const known = seen.get(item);
		if (known) return known;
		if (ArrayBuffer.isView(item) && !(item instanceof DataView)) {
			const array = item as unknown as RowArray;
			if (array.buffer instanceof SharedArrayBuffer) return array;
			const Type = array.constructor as new (buffer: SharedArrayBuffer) => RowArray;
			const copy = new Type(new SharedArrayBuffer(array.byteLength));
			copy.set(array);
			seen.set(item, copy);
			return copy;
		}
		if (item instanceof Map) {
			const copy = new Map();
			seen.set(item, copy);
			for (const [k, v] of item) copy.set(k, walk(v));
			return copy;
		}
		if (Array.isArray(item)) {
			const copy: unknown[] = [];
			seen.set(item, copy);
			for (const v of item) copy.push(walk(v));
			return copy;
		}
		if (Object.getPrototypeOf(item) !== Object.prototype) return item;
		const copy: Record<string, unknown> = {};
		seen.set(item, copy);
		for (const [k, v] of Object.entries(item)) copy[k] = walk(v);
		return copy;
	};
	return walk(value) as T;
}

/**
 * The thread's side: answers a pool's requests with `post`, which must
 * transfer the buffers it is given. Returns the handler for incoming messages.
 */
export function serveRows(
	post: (reply: PoolReply, transfer: ArrayBuffer[]) => void
): (request: PoolRequest) => void {
	const jobs = new Map<number, { kernel: string; shared: unknown; memo: Map<string, unknown> }>();
	return (request) => {
		if (request.type === 'job') {
			jobs.set(request.job, { kernel: request.kernel, shared: request.shared, memo: new Map() });
			return;
		}
		if (request.type === 'end') {
			jobs.delete(request.job);
			return;
		}
		const job = jobs.get(request.job);
		if (!job) return;
		try {
			const kernel = ROW_KERNELS[job.kernel];
			if (!kernel) throw new Error(`Unknown row kernel: ${job.kernel}`);
			const out = kernel(job.shared as never, request.from, request.to, job.memo);
			const transfer = [
				...new Set(Object.values(out).map((values) => values.buffer as ArrayBuffer))
			];
			post({ job: request.job, from: request.from, to: request.to, out }, transfer);
		} catch (error) {
			post({ job: request.job, error: error instanceof Error ? error.message : String(error) }, []);
		}
	};
}
