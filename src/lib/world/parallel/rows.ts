/**
 * Row-parallel kernels: a grid computed by bands of rows on several threads.
 *
 * A row kernel computes rows `from` to `to - 1` of a grid from a plain,
 * cloneable `shared` value, and returns one typed array per output covering
 * just those rows. It may read nothing from other rows' results, so the bands
 * can run anywhere and in any order: run whole on one thread or band by band
 * on a pool, the grid is the same to the bit.
 *
 * Kernels are named, not passed, so a worker can find them: every kernel is
 * listed in `kernels.ts`, which both the workers and the calling thread load.
 */

export type RowArray =
	| Float32Array
	| Float64Array
	| Int32Array
	| Uint32Array
	| Uint8Array
	| Int16Array
	| Uint16Array
	| Int8Array;

/** One output per name, each holding `(to - from) * width` values, or `to - from`: one per row. */
export type RowOutput = Record<string, RowArray>;

/**
 * Computes rows `from` to `to - 1`. `memo` lives as long as the job on this
 * thread: what a kernel builds from `shared` alone (noise tables, indexes) is
 * built once per thread there, not once per band.
 */
export type RowKernel<S = never> = (
	shared: S,
	from: number,
	to: number,
	memo: Map<string, unknown>
) => RowOutput;

/** A band of rows and what the kernel gave for it. */
export interface RowBand {
	from: number;
	to: number;
	out: RowOutput;
}

/** Threads that run row kernels by bands. */
export interface RowPool {
	/** How many threads run bands at once. */
	readonly size: number;
	/** Runs `kernel` over rows 0 to `rows - 1`, returning every band, in no particular order. */
	run(kernel: string, shared: unknown, rows: number): Promise<RowBand[]>;
	dispose(): void;
}

/** Bands per thread: enough for a slow band (mountain rows) not to hold the rest up. */
const BANDS_PER_THREAD = 6;

/** The bands rows 0 to `rows - 1` are cut into for a pool of `size` threads. */
export function bandsFor(rows: number, size: number): Array<[number, number]> {
	const count = Math.max(1, Math.min(rows, size * BANDS_PER_THREAD));
	const bands: Array<[number, number]> = [];
	for (let k = 0; k < count; k++) {
		const from = Math.floor((k * rows) / count);
		const to = Math.floor(((k + 1) * rows) / count);
		if (to > from) bands.push([from, to]);
	}
	return bands;
}

/**
 * Puts each band's outputs into whole grids: one per output name, of the
 * band arrays' own type. An output holds `width` values per row, or one
 * (a per-row summary such as its largest value). With `starts`, rows have
 * lengths of their own: row `r` holds values `starts[r]` to `starts[r + 1] - 1`.
 */
export function joinBands(
	bands: RowBand[],
	width: number,
	rows: number,
	starts?: Int32Array
): RowOutput {
	const joined: RowOutput = {};
	for (const band of bands) {
		for (const [name, values] of Object.entries(band.out)) {
			const stride = values.length === band.to - band.from ? 1 : width;
			let grid = joined[name];
			if (!grid) {
				const Type = values.constructor as new (length: number) => RowArray;
				grid = new Type(starts ? starts[rows]! : stride * rows);
				joined[name] = grid;
			}
			grid.set(values, starts ? starts[band.from]! : band.from * stride);
		}
	}
	return joined;
}

/**
 * One pass of rows a computation asks for: the kernel (by name for a pool,
 * by reference for the calling thread), its shared value, and the grid.
 */
export interface RowPass {
	name: string;
	kernel: RowKernel<never>;
	shared: unknown;
	rows: number;
	width: number;
	/** For rows of different lengths, where each starts: `rows + 1` values. */
	starts?: Int32Array;
	/** What the calling thread already built for the kernel's memo, when it runs inline. */
	memo?: Map<string, unknown>;
}

/**
 * A computation written once for both ways of running it: a generator that
 * yields each pass of rows it needs and is given back the joined result.
 */
export type RowSteps<T> = Generator<RowPass, T, RowOutput>;

/** Runs every pass whole on the calling thread. */
export function runInline<T>(steps: RowSteps<T>): T {
	let next = steps.next();
	while (!next.done) {
		const pass = next.value;
		const out = pass.kernel(pass.shared as never, 0, pass.rows, pass.memo ?? new Map());
		next = steps.next(out);
	}
	return next.value;
}

/** Runs every pass by bands on `pool`, or here where the pool cannot. */
export async function runOnPool<T>(steps: RowSteps<T>, pool: RowPool): Promise<T> {
	let next = steps.next();
	while (!next.done) {
		const pass = next.value;
		let out: RowOutput;
		if (pass.rows === 0) {
			// No bands to hand out: the kernel alone knows what an empty grid holds.
			next = steps.next(pass.kernel(pass.shared as never, 0, 0, new Map()));
			continue;
		}
		try {
			const bands = await pool.run(pass.name, pass.shared, pass.rows);
			out = joinBands(bands, pass.width, pass.rows, pass.starts);
		} catch {
			// A thread that failed to start or died costs time, not the world.
			out = pass.kernel(pass.shared as never, 0, pass.rows, pass.memo ?? new Map());
		}
		next = steps.next(out);
	}
	return next.value;
}

/** A single pass, as steps. */
export function* onePass(pass: RowPass): RowSteps<RowOutput> {
	return yield pass;
}

/**
 * Cells of a grid from which light per-cell work (some noise, a few sums) is
 * done sooner by threads: below, sending it out and waiting for the answers
 * takes longer than the work.
 */
export const THREADED_CELLS = 700_000;

/**
 * Runs the passes on this thread's pool if it has one, else inline. Light work
 * gives its grid's `cells`, and stays inline when they are few.
 */
export async function runRows<T>(steps: RowSteps<T>, cells = Infinity): Promise<T> {
	const pool = cells >= THREADED_CELLS ? getRowPool() : undefined;
	return pool ? runOnPool(steps, pool) : runInline(steps);
}

let pool: RowPool | undefined;
let factory: (() => RowPool | undefined) | undefined;

/**
 * Sets how this thread gets its pool: called once, by whoever knows how to
 * start threads here (the browser's Web Workers, the benchmark's Node
 * threads). Without it, kernels run whole on the calling thread.
 */
export function setRowPoolFactory(make: (() => RowPool | undefined) | undefined): void {
	pool?.dispose();
	pool = undefined;
	factory = make;
}

/** This thread's pool, started on first use; none if kernels run inline. */
export function getRowPool(): RowPool | undefined {
	if (!pool && factory) {
		try {
			pool = factory();
		} catch {
			pool = undefined;
		}
		// One attempt: a pool that cannot start leaves the inline path.
		factory = undefined;
	}
	return pool;
}
