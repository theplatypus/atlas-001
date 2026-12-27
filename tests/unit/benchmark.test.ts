import { describe, expect, it } from 'vitest';
import { formatTimings } from '../../src/lib/world/bench/benchmark.js';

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
