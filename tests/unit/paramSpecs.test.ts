import { describe, expect, it } from 'vitest';
import { STEPS } from '../../src/lib/world/pipeline/registry.js';
import type { ParamSpec } from '../../src/lib/world/pipeline/step.js';
import type { ClimateParams } from '../../src/lib/world/generation/climate/types.js';
import { createWorld } from '../../src/lib/world/model/world.js';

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

describe('volcanic islands', () => {
	it('is a switch on the elevation stage, on in a new world', () => {
		const height = STEPS.find((step) => step.id === 'height')!;
		const spec = height.paramSpecs.find((entry) => entry.key === 'hotspotIslands');
		expect(spec?.kind).toBe('boolean');
		expect(spec?.label).toBe('Volcanic islands');
		expect(spec?.help).toBeTruthy();
		expect(createWorld({ seed: 'islands-on' }).pipeline.stepParams.height!.hotspotIslands).toBe(
			true
		);
	});
});

/**
 * The compile-time half of the same guarantee, checked by `npm run check`.
 *
 * A control naming a parameter the step does not declare must fail to type
 * check. It used not to: the params interfaces extend `Record<string, unknown>`,
 * which made every key acceptable, and the climate stage shipped with six
 * controls bound to parameters that had been renamed away. If the guard ever
 * regresses, the directive below becomes unused and the check fails.
 */
export const staleControl: ParamSpec<ClimateParams> = {
	// @ts-expect-error - 'equatorTemperature' was renamed away; no control may name it
	key: 'equatorTemperature',
	label: 'Equator',
	kind: 'boolean'
};

/** And a declared parameter must still be accepted. */
export const liveControl: ParamSpec<ClimateParams> = {
	key: 'axialTilt',
	label: 'Axial tilt',
	kind: 'number',
	min: 0,
	max: 90,
	step: 0.1
};
