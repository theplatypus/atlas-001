import { describe, expect, it } from 'vitest';
import { en } from '../../src/lib/i18n/en.js';
import { STEPS } from '../../src/lib/world/pipeline/registry.js';
import {
	PLACEMENTS,
	TOPICS,
	paramsOfTopic,
	topicById,
	topicOfParam,
	topicsOfStep
} from '../../src/lib/editor/paramLayout.js';

const id = (step: string, key: string) => `${step}.${key}`;

/**
 * The panel builds its controls from the layout, so a parameter left out of it
 * has no control at all, and one placed twice changes from two places. Types
 * cannot see either: this is the check.
 */
describe('parameter layout', () => {
	it('places every declared parameter exactly once', () => {
		const placed = PLACEMENTS.map((p) => id(p.step, p.key));
		const declared = STEPS.flatMap((step) => step.paramSpecs.map((s) => id(step.id, s.key)));
		const counts = new Map<string, number>();
		for (const entry of placed) counts.set(entry, (counts.get(entry) ?? 0) + 1);

		for (const entry of declared) expect(counts.get(entry), `${entry} placed`).toBe(1);
		for (const entry of placed) expect(declared, `${entry} declared`).toContain(entry);
	});

	it('lists the topics in their order', () => {
		expect(TOPICS.map((t) => en.topics[t.id])).toEqual([
			'Land & sea',
			'Plates & mountains',
			'Volcanoes & islands',
			'Terrain texture',
			'Valleys & erosion',
			'Rivers & lakes',
			'Climate',
			'Biomes',
			'Map drawing',
			'Quality'
		]);
	});

	it('gives every topic a main parameter, except Map drawing whose head is Detail', () => {
		for (const topic of TOPICS) {
			if (topic.id === 'drawing') continue;
			expect(
				paramsOfTopic(topic).some((p) => p.main),
				topic.id
			).toBe(true);
		}
	});

	it('keeps border points with the region borders they shape, not with the drawing', () => {
		expect(topicOfParam('regions', 'borderPoints')?.id).toBe('land');
		expect(topicOfParam('regions', 'curvature')?.id).toBe('land');
	});

	it('focuses each topic on a stage that exists', () => {
		const steps = STEPS.map((s) => s.id);
		for (const topic of TOPICS) expect(steps).toContain(topic.focusStep);
	});

	it('gathers the hotspot and island parameters of four stages in one topic', () => {
		const volcanoes = paramsOfTopic(topicById('volcanoes')).map((p) => id(p.step, p.key));
		expect(volcanoes.sort()).toEqual(
			[
				'hotspots.count',
				'intraplate.trackAge',
				'height.hotspotRelief',
				'height.hotspotIslands',
				'height.arcVolcanoes',
				'height.coastalIslands',
				'landMask.continentalIslands',
				'landMask.straitWidth'
			].sort()
		);
	});

	it('keeps the ancient ranges together', () => {
		const group = topicById('plates').groups.find((g) => g.id === 'ancientRanges');
		expect(group?.params.map((p) => id(p.step, p.key))).toEqual([
			'intraplate.olderPlateCount',
			'intraplate.sutureWidth',
			'height.ancientRelief'
		]);
	});

	it("finds the topics holding a stage's parameters", () => {
		expect(topicsOfStep('height').map((t) => en.topics[t.id])).toEqual([
			'Land & sea',
			'Plates & mountains',
			'Volcanoes & islands',
			'Terrain texture',
			'Valleys & erosion',
			'Quality'
		]);
	});

	it('maps every placement back to its topic', () => {
		for (const placed of PLACEMENTS) {
			expect(topicOfParam(placed.step, placed.key)?.id).toBe(placed.topic.id);
		}
		expect(topicOfParam('climate', 'noSuchKey')).toBeUndefined();
	});
});
