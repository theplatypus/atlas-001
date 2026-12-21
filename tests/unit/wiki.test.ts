import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGE_PARTS, classifyLink, outlineOf } from '../../src/lib/wiki/anchors.js';
import { PLACEMENTS, TOPICS, paramsOfTopic, topicById } from '../../src/lib/editor/paramLayout.js';
import type { TopicId } from '../../src/lib/editor/paramLayout.js';

/**
 * The wiki keeps up with the parameters: every topic has its page, every
 * parameter its one section in its own topic's page, and every link and
 * image a page uses leads somewhere.
 */
const WIKI = new URL('../../src/lib/wiki/', import.meta.url);
const read = (topic: string) => readFileSync(new URL(`pages/${topic}.md`, WIKI), 'utf8');
const known = new Set(PLACEMENTS.map((p) => `${p.step}.${p.key}`));

describe.each(TOPICS.map((t) => [t.label, t.id] as const))('the %s page', (label, id) => {
	const path = new URL(`pages/${id}.md`, WIKI);

	it('exists, titled with the topic', () => {
		expect(existsSync(path), `src/lib/wiki/pages/${id}.md`).toBe(true);
		expect(outlineOf(read(id)).title).toBe(label);
	});

	it('has its three parts, in order', () => {
		expect(outlineOf(read(id)).parts).toEqual([...PAGE_PARTS]);
	});

	it("has one section for each of the topic's parameters, all under Parameters", () => {
		const outline = outlineOf(read(id));
		const keys = outline.sections.map((s) => `${s.step}.${s.key}`);
		const expected = paramsOfTopic(topicById(id)).map((p) => `${p.step}.${p.key}`);
		expect(new Set(keys).size, 'no parameter twice').toBe(keys.length);
		expect([...keys].sort()).toEqual([...expected].sort());
		expect(outline.sections.every((s) => s.part === 'Parameters')).toBe(true);
	});

	it('links to an outside source in "In the real world"', () => {
		const outside = outlineOf(read(id)).links.filter(
			(l) => l.part === PAGE_PARTS[0] && classifyLink(l.href).kind === 'outside'
		);
		expect(outside.length).toBeGreaterThan(0);
	});

	it('only links to parameters and topics that exist', () => {
		for (const link of outlineOf(read(id)).links) {
			const target = classifyLink(link.href);
			if (target.kind === 'param')
				expect(known, link.href).toContain(`${target.step}.${target.key}`);
			if (target.kind === 'topic') expect(() => topicById(target.id as TopicId)).not.toThrow();
			expect(target.kind, `${link.href} is neither internal nor outside`).not.toBe('other');
		}
	});

	it('uses only images that exist, each with a text alternative', () => {
		for (const image of outlineOf(read(id)).images) {
			expect(image.src).toMatch(/^img\//);
			expect(existsSync(new URL(image.src, WIKI)), image.src).toBe(true);
			expect(image.alt.trim().length, `${image.src} alt`).toBeGreaterThan(0);
		}
	});
});
