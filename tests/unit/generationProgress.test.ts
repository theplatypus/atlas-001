import { describe, expect, it } from 'vitest';
import { progressAt } from '../../src/lib/editor/generationProgress.js';
import { orderedSteps } from '../../src/lib/world/pipeline/pipeline.js';

const all = orderedSteps().map((step) => step.id);

describe('generation progress', () => {
	it('grows from nothing with every stage, and ends short of the whole', () => {
		const shares = all.map((step) => progressAt(step, all).share);
		expect(shares[0]).toBe(0);
		for (let k = 1; k < shares.length; k++) expect(shares[k]!).toBeGreaterThan(shares[k - 1]!);
		expect(shares.at(-1)!).toBeLessThan(1);
	});

	it('counts only the stages of the run', () => {
		expect(progressAt('rivers', ['rivers', 'biomes'])).toEqual({ step: 'rivers', share: 0 });
		expect(progressAt('biomes', ['rivers', 'biomes']).share).toBeGreaterThan(0.5);
	});
});
