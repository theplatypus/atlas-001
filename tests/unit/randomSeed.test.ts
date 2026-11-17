import { describe, expect, it } from 'vitest';
import { randomSeed } from '../../src/lib/editor/randomSeed.js';

describe('random seeds', () => {
	it('are readable words and a number', () => {
		for (let i = 0; i < 50; i++) expect(randomSeed()).toMatch(/^[a-z]+-[a-z]+-\d{1,2}$/);
	});

	it('vary', () => {
		const seeds = new Set(Array.from({ length: 50 }, () => randomSeed()));
		expect(seeds.size).toBeGreaterThan(40);
	});

	it('follow the random source they are given', () => {
		expect(randomSeed(() => 0)).toBe('amber-archipelago-0');
		expect(randomSeed(() => 0.999)).toBe('windy-wastes-99');
	});
});
