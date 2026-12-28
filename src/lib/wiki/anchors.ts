import type { ParamSpec } from '$world/pipeline/step.js';
import { decimalsOf } from '$editor/paramValues.js';
import type { Catalogue } from '$i18n/en.js';
import { kindOf } from '$i18n/numbers.js';
import type { LanguageId } from '$i18n/numbers.js';
import { paramTexts } from '$i18n/worldTexts.js';

/**
 * The plain parts of the parameter wiki: reading a page's outline, telling
 * its links apart, and writing a parameter's facts line from its
 * specification. No markdown library here, so the completeness test and the
 * panel can use it without loading the wiki.
 */

/** The three parts every topic page has, in this order, in each language. */
export const PAGE_PARTS: Record<LanguageId, readonly [string, string, string]> = {
	en: ['In the real world', 'How the generator does it', 'Parameters'],
	fr: ['Dans le monde réel', 'Comment procède le générateur', 'Paramètres']
};

/** The language of an outside source: English unless its address says French. */
export function languageOfSource(href: string): LanguageId {
	const { hostname } = new URL(href);
	return /^fr\.|\.fr$/.test(hostname) ? 'fr' : 'en';
}

/** The English page a translation was made from: the start of its SHA-256. */
export function reviewedHash(markdown: string): string | null {
	return /^<!-- Made from the English page ([0-9a-f]{16})\. -->$/m.exec(markdown)?.[1] ?? null;
}

/** A parameter section's heading text: `<step>.<key>`, nothing else. */
const PARAM_KEY = /^([a-z][A-Za-z]*)\.([a-z][A-Za-z0-9]*)$/;

export interface ParamRef {
	step: string;
	key: string;
}

/** The `<step>.<key>` a heading names, or null when it is ordinary text. */
export function paramOfHeading(text: string): ParamRef | null {
	const match = PARAM_KEY.exec(text.trim());
	return match ? { step: match[1]!, key: match[2]! } : null;
}

/** The element id of a parameter's section. */
export function sectionId(step: string, key: string): string {
	return `wiki-${step}-${key}`;
}

/** The element id of one of a page's parts or other headings. */
export function headingId(text: string): string {
	const slug = text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
	return `wiki-h-${slug}`;
}

export type WikiLink =
	| { kind: 'param'; step: string; key: string }
	| { kind: 'topic'; id: string }
	| { kind: 'outside'; href: string }
	| { kind: 'other'; href: string };

/**
 * What a link in a page points at: `#step.key` is a parameter's section,
 * `#topic:id` a topic page, `http(s)://` an outside source.
 */
export function classifyLink(href: string): WikiLink {
	if (/^https?:\/\//.test(href)) return { kind: 'outside', href };
	if (href.startsWith('#topic:')) return { kind: 'topic', id: href.slice('#topic:'.length) };
	if (href.startsWith('#')) {
		const param = paramOfHeading(href.slice(1));
		if (param) return { kind: 'param', ...param };
	}
	return { kind: 'other', href };
}

export interface PageOutline {
	/** The h1. */
	title: string | null;
	/** The h2s, in order. */
	parts: string[];
	/** Parameter sections (h3 `<step>.<key>`), with the part they sit in. */
	sections: (ParamRef & { part: string | null })[];
	/** Every link, with the part it sits in. */
	links: { href: string; text: string; part: string | null }[];
	/** Every image. */
	images: { src: string; alt: string }[];
}

/**
 * A page's structure, read line by line from its markdown. Fenced code is
 * skipped, so an example in a code block is not taken for a section. Titles
 * may be in double or single quotes, as Prettier writes them.
 */
export function outlineOf(markdown: string): PageOutline {
	const outline: PageOutline = { title: null, parts: [], sections: [], links: [], images: [] };
	let part: string | null = null;
	let fenced = false;
	for (const line of markdown.split('\n')) {
		if (/^\s*(```|~~~)/.test(line)) {
			fenced = !fenced;
			continue;
		}
		if (fenced) continue;
		const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
		if (heading) {
			const depth = heading[1]!.length;
			const text = heading[2]!;
			if (depth === 1 && outline.title === null) outline.title = text;
			if (depth === 2) {
				part = text;
				outline.parts.push(text);
			}
			if (depth === 3) {
				const param = paramOfHeading(text);
				if (param) outline.sections.push({ ...param, part });
			}
			continue;
		}
		for (const match of line.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g)) {
			outline.images.push({ alt: match[1]!, src: match[2]! });
		}
		for (const match of line.matchAll(
			/(?<!!)\[([^\]]+)\]\(([^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g
		)) {
			outline.links.push({ text: match[1]!, href: match[2]!, part });
		}
	}
	return outline;
}

/**
 * The facts a parameter declares, as one line under its wiki heading: range,
 * unit and default for a number, options for a choice, default for a switch.
 */
export function factsLine(
	text: Catalogue,
	step: string,
	spec: ParamSpec,
	fallback: unknown
): string {
	const { numbers: n, wiki } = text;
	switch (spec.kind) {
		case 'number': {
			const kind = kindOf(spec);
			// The default as declared: Earth's 0.0167, not rounded to the slider's step.
			const exact = decimalsOf(Number((fallback as number).toPrecision(6)));
			return wiki.numberFacts(
				n.range(kind, spec.min, spec.max, decimalsOf(spec.step)),
				kind ? n.write(kind, fallback as number, exact) : n.plain(fallback as number, exact),
				spec.scale === 'log'
			);
		}
		case 'choice': {
			const label = (value: string) => paramTexts(text, step, spec.key).options?.[value] ?? value;
			return wiki.choiceFacts(
				n.list(
					spec.options.map((o) =>
						o.value === fallback ? wiki.defaultOption(label(o.value)) : label(o.value)
					)
				)
			);
		}
		case 'boolean':
			return fallback === true ? wiki.onByDefault : wiki.offByDefault;
		case 'string':
			return wiki.textFacts(String(fallback ?? ''));
	}
}
