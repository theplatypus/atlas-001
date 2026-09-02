import { describe, expect, it } from 'vitest';
import {
	RngSource,
	digestJson,
	rngFromString,
	stableStringify
} from '../../src/lib/world/generation/rng.js';

describe('deterministic RNG', () => {
	it('produces the same sequence for the same seed', () => {
		const a = Array.from({ length: 8 }, () => rngFromString('seed-a').next());
		const b = Array.from({ length: 8 }, () => rngFromString('seed-a').next());
		expect(a).toEqual(b);
	});

	it('produces different sequences for different seeds', () => {
		const a = rngFromString('seed-a');
		const b = rngFromString('seed-b');
		expect(a.next()).not.toBe(b.next());
	});

	it('gives independent streams per step and per entity', () => {
		const source = new RngSource('world-1');
		expect(source.forStep('regions').next()).not.toBe(source.forStep('terrain').next());
		expect(source.forEntity('settlements', 'rg_0001').next()).not.toBe(
			source.forEntity('settlements', 'rg_0002').next()
		);
		// Same namespace, fresh stream: identical.
		expect(source.forStep('regions').next()).toBe(source.forStep('regions').next());
	});

	it('stays inside [0, 1)', () => {
		const rng = rngFromString('range-check');
		for (let i = 0; i < 5000; i++) {
			const v = rng.next();
			expect(v).toBeGreaterThanOrEqual(0);
			expect(v).toBeLessThan(1);
		}
	});

	it('hashes JSON independently of key order', () => {
		expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
		expect(digestJson({ b: 1, a: 2 })).toBe(digestJson({ a: 2, b: 1 }));
		expect(digestJson({ a: 1 })).not.toBe(digestJson({ a: 2 }));
	});
});
