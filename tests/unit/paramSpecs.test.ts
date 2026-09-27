import { describe, expect, it } from 'vitest';
import { STEPS } from '../../src/lib/world/pipeline/registry.js';

/**
 * The pipeline panel builds its controls from `paramSpecs` alone, so drift
 * between a step's parameters and its specs is silent: a stale spec writes a
 * key the kernel never reads, and a missing spec hides a parameter entirely.
 *
 * The type of `ParamSpec<P>` already rejects stale keys at compile time; this
 * covers the other direction, which types cannot express.
 */
describe('parameter specs', () => {
	for (const step of STEPS) {
		describe(step.id, () => {
			const specKeys = step.paramSpecs.map((spec) => spec.key);
			const paramKeys = Object.keys(step.defaultParams);

			it('exposes a control for every parameter', () => {
				expect(specKeys.slice().sort()).toEqual(paramKeys.slice().sort());
			});

			it('declares each parameter once', () => {
				expect(new Set(specKeys).size).toBe(specKeys.length);
			});

			it('gives every numeric control a usable range', () => {
				for (const spec of step.paramSpecs) {
					if (spec.kind !== 'number') continue;
					expect(spec.max, spec.key).toBeGreaterThan(spec.min);
					expect(spec.step, spec.key).toBeGreaterThan(0);
				}
			});

			it('starts inside the range it advertises', () => {
				for (const spec of step.paramSpecs) {
					if (spec.kind !== 'number') continue;
					const value = step.defaultParams[spec.key] as number;
					expect(value, spec.key).toBeGreaterThanOrEqual(spec.min);
					expect(value, spec.key).toBeLessThanOrEqual(spec.max);
				}
			});
		});
	}
});
