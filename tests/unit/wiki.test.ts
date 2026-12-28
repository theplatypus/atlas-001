import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '../../src/lib/i18n/en.js';
import { fr } from '../../src/lib/i18n/fr.js';
import { PAGE_PARTS, classifyLink, outlineOf, reviewedHash } from '../../src/lib/wiki/anchors.js';
import { PLACEMENTS, TOPICS, paramsOfTopic, topicById } from '../../src/lib/editor/paramLayout.js';
import type { TopicId } from '../../src/lib/editor/paramLayout.js';

/**
 * The wiki keeps up with the parameters: every topic has its page, every
 * parameter its one section in its own topic's page, and every link and
 * image a page uses leads somewhere.
 */
const WIKI = new URL('../../src/lib/wiki/', import.meta.url);
/** Where a topic's page is, in a language. */
const pathOf = (id: string, language: string) => `pages/${language === 'en' ? '' : 'fr/'}${id}.md`;
const known = new Set(PLACEMENTS.map((p) => `${p.step}.${p.key}`));

const pages = [en, fr].flatMap((text) => TOPICS.map((t) => [text.id, t.id] as const));

describe.each(pages)('the page in %s on %s', (language, id) => {
	const path = pathOf(id, language);
	const read = () => readFileSync(new URL(path, WIKI), 'utf8');
	const parts = PAGE_PARTS[language];

	it('exists, titled with the topic', () => {
		expect(existsSync(new URL(path, WIKI)), path).toBe(true);
		expect(outlineOf(read()).title).toBe((language === 'fr' ? fr : en).topics[id]);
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

describe.each(TOPICS.map((t) => t.id))('the French page on %s', (id) => {
	const english = () => readFileSync(new URL(pathOf(id, 'en'), WIKI), 'utf8');
	const french = () => readFileSync(new URL(pathOf(id, 'fr'), WIKI), 'utf8');

	it('was reviewed since the English one last changed', () => {
		const hash = createHash('sha256').update(english()).digest('hex').slice(0, 16);
		expect(
			reviewedHash(french()),
			`review pages/fr/${id}.md, then run: npm run wiki:reviewed -- ${id}`
		).toBe(hash);
	});

	it('has the same sections, inside links and images as the English one', () => {
		const shape = (markdown: string) => {
			const { sections, links, images } = outlineOf(markdown);
			return {
				sections: sections.map((s) => `${s.step}.${s.key}`),
				links: links
					.map((l) => l.href)
					.filter((href) => classifyLink(href).kind !== 'outside')
					.sort(),
				outside: links.filter((l) => classifyLink(l.href).kind === 'outside').length,
				images: images.map((i) => i.src)
			};
		};
		expect(shape(french())).toEqual(shape(english()));
	});
});

it('every diagram with words in it has a French one', () => {
	const words = (name: string) => readFileSync(new URL(`img/${name}`, WIKI), 'utf8');
	const labelled = readdirSync(new URL('img/', WIKI)).filter(
		(name) => name.endsWith('.svg') && /<text\b/.test(words(name))
	);
	expect(labelled.length).toBeGreaterThan(0);
	for (const name of labelled) {
		expect(existsSync(new URL(`img/fr/${name}`, WIKI)), `img/fr/${name}`).toBe(true);
		const size = (svg: string) => /viewBox="[^"]*"/.exec(svg)?.[0];
		expect(size(words(`fr/${name}`)), name).toBe(size(words(name)));
	}
});
