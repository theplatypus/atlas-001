import { describe, expect, it } from 'vitest';
import { GEOMETRY_DETAIL, matchingDetail } from '../../src/lib/editor/geometryDetail.js';
import { STEPS, getStep } from '../../src/lib/world/pipeline/registry.js';

const defaults = (step: string) => getStep(step).defaultParams;

describe('geometry detail presets', () => {
	it('calls the stages own defaults standard', () => {
		expect(matchingDetail(defaults)).toBe('standard');
	});

	it('only names parameters the stages actually have', () => {
		for (const preset of Object.values(GEOMETRY_DETAIL)) {
			for (const [step, key] of preset.settings) {
				expect(
					STEPS.some((s) => s.id === step),
					step
				).toBe(true);
				expect(Object.keys(defaults(step)), `${step}.${key}`).toContain(key);
			}
		}
	});

	it('recognises each preset, and anything else as custom', () => {
		for (const [level, preset] of Object.entries(GEOMETRY_DETAIL)) {
			const values = new Map(preset.settings.map(([s, k, v]) => [`${s}.${k}`, v]));
			const params = (step: string) => {
				const out: Record<string, unknown> = { ...defaults(step) };
				for (const key of Object.keys(out)) {
					const v = values.get(`${step}.${key}`);
					if (v !== undefined) out[key] = v;
				}
				return out;
			};
			expect(matchingDetail(params)).toBe(level);
		}
		expect(
			matchingDetail((step) => ({
				...defaults(step),
				...(step === 'relief' ? { simplify: 0.4 } : {})
			}))
		).toBe('custom');
	});

	it('runs from finest to coarsest in every setting', () => {
		const { fine, standard, coarse } = GEOMETRY_DETAIL;
		fine.settings.forEach(([step, key, value], i) => {
			const [, , mid] = standard.settings[i]!;
			const [, , rough] = coarse.settings[i]!;
			// Simplification grows coarser; smoothing passes and border points shrink.
			if (key === 'simplify') expect(value < mid! && mid! < rough!, `${step}.${key}`).toBe(true);
			else expect(value > mid! && mid! > rough!, `${step}.${key}`).toBe(true);
		});
	});
});
