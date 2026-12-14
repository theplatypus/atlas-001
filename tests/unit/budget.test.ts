import { describe, expect, it } from 'vitest';
import {
	BUDGETS,
	benchPreset,
	formatTimings,
	stagesTotal
} from '../../src/lib/world/bench/benchmark.js';

/**
 * Generation time budgets, measured as `npm run bench` measures them.
 *
 * The budgets hold on the reference machine (Apple M3 Pro). A slower
 * machine or a loaded test run can scale them with `BENCH_FACTOR`.
 */
const FACTOR = Number(process.env.BENCH_FACTOR ?? 1) || 1;
const TIMEOUT = 300_000;

describe('the benchmark report', () => {
	it('prints every stage’s median for each preset, and the totals', () => {
		const table = formatTimings([
			{ preset: 'region', total: 812.4, stages: { landMask: 12.2, skeleton: 301.6, rivers: 40 } },
			{ preset: 'planet', total: 7310, stages: { landMask: 220, skeleton: 2100.4, flow: 640 } }
		]).split('\n');
		const cells = (line: string) => line.trim().split(/\s+/);
		expect(cells(table[0]!)).toEqual(['stage', 'region', 'planet']);
		expect(table.slice(1).map((line) => cells(line))).toEqual([
			['landMask', '12', '220'],
			['skeleton', '302', '2100'],
			['rivers', '40', '-'],
			['flow', '-', '640'],
			['total', '812', '7310']
		]);
	});
});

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
