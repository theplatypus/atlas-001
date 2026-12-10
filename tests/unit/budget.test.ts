import { describe, expect, it } from 'vitest';
import { BUDGETS, benchPreset, stagesTotal } from '../../src/lib/world/bench/benchmark.js';

/**
 * Generation time budgets, measured as `npm run bench` measures them.
 *
 * The budgets hold on the reference machine (Apple M3 Pro). A slower
 * machine or a loaded test run can scale them with `BENCH_FACTOR`.
 */
const FACTOR = Number(process.env.BENCH_FACTOR ?? 1) || 1;
const TIMEOUT = 300_000;

describe('generation time budget', () => {
	it(
		'generates a region within its budget',
		async () => {
			const timing = await benchPreset('region');
			expect(timing.total).toBeLessThanOrEqual(BUDGETS.total.region! * FACTOR);
		},
		TIMEOUT
	);

	it(
		'generates a continent within its budget',
		async () => {
			const timing = await benchPreset('continent');
			expect(timing.total).toBeLessThanOrEqual(BUDGETS.total.continent! * FACTOR);
		},
		TIMEOUT
	);

	// Expected to fail until the planet is brought within 5 s (tasks group 10).
	it.fails(
		'generates a planet within its budget, its relief and river stages within theirs',
		async () => {
			const timing = await benchPreset('planet');
			expect(stagesTotal(timing, BUDGETS.reliefStages)).toBeLessThanOrEqual(
				BUDGETS.planetRelief * FACTOR
			);
			expect(timing.total).toBeLessThanOrEqual(BUDGETS.total.planet! * FACTOR);
		},
		TIMEOUT
	);
});
