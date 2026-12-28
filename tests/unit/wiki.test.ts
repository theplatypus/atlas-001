import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '../../src/lib/i18n/en.js';
import { PAGE_PARTS, classifyLink, outlineOf } from '../../src/lib/wiki/anchors.js';
import { PLACEMENTS, TOPICS, paramsOfTopic, topicById } from '../../src/lib/editor/paramLayout.js';
import type { TopicId } from '../../src/lib/editor/paramLayout.js';

/**
 * The wiki keeps up with the parameters: every topic has its page, every
 * parameter its one section in its own topic's page, and every link and
 * image a page uses leads somewhere.
 */
const WIKI = new URL('../../src/lib/wiki/', import.meta.url);
const known = new Set(PLACEMENTS.map((p) => `${p.step}.${p.key}`));

const pages = TOPICS.map((t) => ['en', t.id] as const);

describe.each(pages)('the page in %s on %s', (language, id) => {
	const path = `pages/${id}.md`;
	const read = () => readFileSync(new URL(path, WIKI), 'utf8');
	const parts = PAGE_PARTS[language];

	it('exists, titled with the topic', () => {
		expect(existsSync(new URL(path, WIKI)), path).toBe(true);
		expect(outlineOf(read()).title).toBe(en.topics[id]);
	});

	it('has its three parts, in order', () => {
		expect(outlineOf(read()).parts).toEqual([...parts]);
	});

	it("has one section for each of the topic's parameters, all under its last part", () => {
		const outline = outlineOf(read());
		const keys = outline.sections.map((s) => `${s.step}.${s.key}`);
		const expected = paramsOfTopic(topicById(id)).map((p) => `${p.step}.${p.key}`);
		expect(new Set(keys).size, 'no parameter twice').toBe(keys.length);
		expect([...keys].sort()).toEqual([...expected].sort());
		expect(outline.sections.every((s) => s.part === parts[2])).toBe(true);
	});

	it('links to an outside source in its first part', () => {
		const outside = outlineOf(read()).links.filter(
			(l) => l.part === parts[0] && classifyLink(l.href).kind === 'outside'
		);
		expect(outside.length).toBeGreaterThan(0);
	});

	it('only links to parameters and topics that exist', () => {
		for (const link of outlineOf(read()).links) {
			const target = classifyLink(link.href);
			if (target.kind === 'param')
				expect(known, link.href).toContain(`${target.step}.${target.key}`);
			if (target.kind === 'topic') expect(() => topicById(target.id as TopicId)).not.toThrow();
			expect(target.kind, `${link.href} is neither internal nor outside`).not.toBe('other');
		}
	});

	it('uses only images that exist, each with a text alternative', () => {
		for (const image of outlineOf(read()).images) {
			expect(image.src).toMatch(/^img\//);
			expect(existsSync(new URL(image.src, WIKI)), image.src).toBe(true);
			expect(image.alt.trim().length, `${image.src} alt`).toBeGreaterThan(0);
		}
	});
});
