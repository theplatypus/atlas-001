import { availableParallelism, loadavg } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	BUDGETS,
	benchPreset,
	formatTimings,
	stagesTotal
} from '../../src/lib/world/bench/benchmark.js';
import type { PresetTiming } from '../../src/lib/world/bench/benchmark.js';
import { defaultThreads, installNodeRowPool } from '../../scripts/nodeRowPool.js';

/**
 * Generation time budgets, measured as `npm run bench -- --threads` measures
 * them: `npm run budget`, on its own and never in `npm test`.
 *
 * The budgets hold on the reference machine (Apple M3 Pro) with little else
 * running. A slower machine can scale them with `BENCH_FACTOR`.
 */
const FACTOR = Number(process.env.BENCH_FACTOR ?? 1) || 1;

/** Load per core from which other programs, and not the code, may be what is slow. */
const BUSY = 0.5;

describe('generation time budget', () => {
	const timings: PresetTiming[] = [];
	const [load] = loadavg() as [number, number, number];
	let stopPool = () => {};

	beforeAll(async () => {
		stopPool = await installNodeRowPool(defaultThreads());
	});

	afterAll(() => {
		stopPool();
		if (timings.length) console.log(formatTimings(timings));
		const busy = load > BUSY * availableParallelism();
		console.log(
			`load average ${load.toFixed(1)} at the start` +
				(busy ? ': the machine was busy, so run this again before trusting a failure' : '')
		);
	});

	async function measure(preset: string): Promise<PresetTiming> {
		const timing = await benchPreset(preset);
		timings.push(timing);
		return timing;
	}

	it.each(['region', 'continent', 'planet'])('generates a %s within its budget', async (preset) => {
		const { total } = await measure(preset);
		expect(total, `${preset} budget, in ms`).toBeLessThanOrEqual(BUDGETS.total[preset]! * FACTOR);
	});

	it("generates a planet's relief and rivers within their budget", () => {
		const planet = timings.find((t) => t.preset === 'planet')!;
		expect(
			stagesTotal(planet, BUDGETS.reliefStages),
			'planet relief and rivers budget, in ms'
		).toBeLessThanOrEqual(BUDGETS.planetRelief * FACTOR);
	});
});
