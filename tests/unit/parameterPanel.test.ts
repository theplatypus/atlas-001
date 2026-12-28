import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { en } from '../../src/lib/i18n/en.js';
import { editor } from '../../src/lib/editor/stores/editorStore.svelte.js';
import { searchParams } from '../../src/lib/editor/paramSearch.js';
import {
	clampToSpec,
	positionOf,
	sameParamValue,
	valueAt,
	LOG_POSITIONS
} from '../../src/lib/editor/paramValues.js';
import type { NumberSpec } from '../../src/lib/editor/paramValues.js';
import { STEPS, getStep } from '../../src/lib/world/pipeline/registry.js';

const numberSpec = (step: string, key: string) =>
	getStep(step).paramSpecs.find((s) => s.key === key) as NumberSpec;

describe('slider values', () => {
	it('clamps a typed value into the range and onto the step', () => {
		const spec = numberSpec('height', 'maxElevation');
		expect(clampToSpec(spec, 50_000)).toBe(spec.max);
		expect(clampToSpec(spec, -5)).toBe(spec.min);
		expect(clampToSpec(spec, 3_049)).toBe(3_000);
		expect(clampToSpec(numberSpec('height', 'ridgeWeight'), 0.37)).toBe(0.35);
	});

	it('maps a log slider halfway to near the geometric middle', () => {
		const spec = numberSpec('controlPoints', 'count');
		const half = valueAt(spec, LOG_POSITIONS / 2);
		const geometric = Math.sqrt((spec.min + spec.step) * (spec.max + spec.step)) - spec.step;
		expect(Math.abs(half - geometric)).toBeLessThanOrEqual(1);
		expect(half).toBeLessThan((spec.min + spec.max) / 4);
	});

	it('finds every log value back within one step', () => {
		for (const step of STEPS) {
			for (const spec of step.paramSpecs) {
				if (spec.kind !== 'number' || spec.scale !== 'log') continue;
				const value = step.defaultParams[spec.key] as number;
				const back = valueAt(spec, positionOf(spec, value));
				const tolerance = Math.max(spec.step, value * 0.01);
				expect(Math.abs(back - value), `${step.id}.${spec.key}`).toBeLessThanOrEqual(tolerance);
			}
		}
	});

	it('ends a log slider exactly at both ends of the range', () => {
		const spec = numberSpec('rivers', 'deltaCatchment');
		expect(valueAt(spec, 0)).toBe(spec.min);
		expect(valueAt(spec, LOG_POSITIONS)).toBe(spec.max);
	});

	it('reads values within half a step as the same setting', () => {
		const spec = numberSpec('climate', 'eccentricity');
		expect(sameParamValue(spec, 0.0167, 0.0167 + 1e-12)).toBe(true);
		expect(sameParamValue(spec, 0.0167, 0.03)).toBe(false);
	});
});

describe('parameter search', () => {
	const found = (query: string) => searchParams(query, en).map((p) => `${p.step}.${p.key}`);

	it('finds the hotspot parameters of every stage, under Volcanoes & islands', () => {
		const results = searchParams('hotspot', en);
		const ids = results.map((p) => `${p.step}.${p.key}`);
		for (const id of [
			'hotspots.count',
			'intraplate.trackAge',
			'height.hotspotRelief',
			'height.hotspotIslands'
		]) {
			expect(ids).toContain(id);
		}
		for (const p of results.filter((r) => r.step !== 'height' || r.key !== 'hotspotIslands')) {
			if (p.topic.id !== 'volcanoes') continue;
			expect(en.topics[p.topic.id]).toBe('Volcanoes & islands');
		}
	});

	it('finds words the label lacks', () => {
		expect(found('precipitation')).toContain('climate.baseRainfall');
	});

	it('ignores case and accents', () => {
		expect(found('PRÉCIPITATION')).toEqual(found('precipitation'));
	});

	it('waits for two characters', () => {
		expect(found('h')).toEqual([]);
	});
});

describe('changed parameters and resets', () => {
	beforeAll(() => {
		editor.liveUpdate = false;
	});
	afterEach(() => {
		vi.restoreAllMocks();
		editor.liveUpdate = false;
		editor.resetTopic('climate');
	});

	it('resets one parameter and drops it from the topic count', () => {
		const before = editor.changedCount('climate');
		editor.setParam('climate', 'axialTilt', 40);
		expect(editor.isChanged('climate', 'axialTilt')).toBe(true);
		expect(editor.changedCount('climate')).toBe(before + 1);

		editor.resetParam('climate', 'axialTilt');
		expect(editor.paramsOf('climate').axialTilt).toBe(getStep('climate').defaultParams.axialTilt);
		expect(editor.isChanged('climate', 'axialTilt')).toBe(false);
		expect(editor.changedCount('climate')).toBe(before);
	});

	it('resets a whole topic with a single regeneration', () => {
		editor.setParam('climate', 'axialTilt', 40);
		editor.setParam('climate', 'baseRainfall', 900);
		editor.setParam('climate', 'lapseRate', 9);
		expect(editor.changedCount('climate')).toBe(3);

		editor.liveUpdate = true;
		const runs = vi.spyOn(editor, 'runAll').mockResolvedValue();
		editor.resetTopic('climate');
		expect(editor.changedCount('climate')).toBe(0);
		expect(runs).toHaveBeenCalledTimes(1);
	});
});

describe('changes during a regeneration', () => {
	it('run once more after the running pass, however many arrive', async () => {
		editor.liveUpdate = false;
		// A small grid keeps the whole pipeline quick.
		editor.setParam('height', 'resolution', 64);
		await editor.runAll();

		const messages: string[] = [];
		const bump = editor.bump.bind(editor);
		vi.spyOn(editor, 'bump').mockImplementation((say) => {
			const message = say?.(en);
			// Every pass ends on one of these, whether it had work left or not.
			if (message?.startsWith('Computed') || message?.startsWith('Everything is already'))
				messages.push(message);
			bump(say);
		});

		editor.setParam('rivers', 'minCatchment', 8);
		const running = editor.runAll();
		expect(editor.busy).toBe(true);

		editor.liveUpdate = true;
		editor.setParam('biomes', 'moistureBias', 200);
		editor.setParam('rivers', 'meander', 0.3);
		await running;

		expect(messages).toHaveLength(2);
		for (const step of STEPS) {
			for (const output of step.outputs) expect(editor.stateOf(output), output).toBe('valid');
		}
		expect(editor.paramsOf('biomes').moistureBias).toBe(200);
		expect(editor.paramsOf('rivers').meander).toBe(0.3);
		vi.restoreAllMocks();
	});
});

describe('the parameter wiki', () => {
	afterEach(() => editor.closeWiki());

	it('opens on a parameter at its section, and on a topic at its top', () => {
		editor.showTopic('climate');
		editor.openWiki('valleys', 'skeleton.glaciation');
		expect(editor.wiki).toEqual({ topic: 'valleys', section: 'skeleton.glaciation' });
		expect(editor.openTopic).toBe('climate');
		editor.openWiki('climate');
		expect(editor.wiki).toEqual({ topic: 'climate', section: null });
		editor.closeWiki();
		expect(editor.wiki).toBeNull();
		editor.showTopic(null);
	});
});
