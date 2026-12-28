import { Marked } from 'marked';
import type { Tokens } from 'marked';
import { getStep } from '$world/pipeline/registry.js';
import type { StepId } from '$world/model/ids.js';
import type { ParamSpec } from '$world/pipeline/step.js';
import type { Catalogue } from '$i18n/en.js';
import { spaced } from '$i18n/french.js';
import type { LanguageId } from '$i18n/numbers.js';
import { paramTexts } from '$i18n/worldTexts.js';
import { topicById, topicOfParam } from '$editor/paramLayout.js';
import type { TopicId } from '$editor/paramLayout.js';
import {
	classifyLink,
	factsLine,
	headingId,
	languageOfSource,
	paramOfHeading,
	sectionId
} from './anchors.js';

/**
 * The parameter wiki's pages, rendered. Loaded only when the wiki is first
 * opened: this module, `marked` and each page are chunks of their own.
 *
 * The HTML returned here is shown with `{@html}`. That is safe only because
 * every page is a first-party file bundled with the application: nothing a
 * user types or imports is ever rendered. If that changes, sanitise first.
 */

/** English pages are in `pages/`, another language's in a folder of its id there. */
const PAGES = import.meta.glob<string>('./pages/**/*.md', { query: '?raw', import: 'default' });
/** Images with words in them have another in the folder of each language. */
const IMAGES = import.meta.glob<string>('./img/**/*', {
	query: '?url',
	import: 'default',
	eager: true
});

/** An entry in the contents column: a part of the page, or a parameter. */
export interface WikiHeading {
	id: string;
	text: string;
	depth: 2 | 3;
}

export interface RenderedPage {
	topic: TopicId;
	/** The language of the interface it was rendered for: its facts are in it. */
	language: LanguageId;
	/** Whether the page itself is in that language, or in English for want of it. */
	translated: boolean;
	html: string;
	headings: WikiHeading[];
}

/** The source of a topic's page in a language, or null when it has none yet. */
export async function pageSource(
	topic: TopicId,
	language: LanguageId = 'en'
): Promise<string | null> {
	const load = PAGES[`./pages/${language === 'en' ? '' : `${language}/`}${topic}.md`];
	return load ? load() : null;
}

/**
 * A page's image by its name in the markdown (`img/name.svg`): the one of the
 * page's language, or the one every language shares.
 */
export function imageUrl(src: string, language: LanguageId = 'en'): string | undefined {
	if (!src.startsWith('img/')) return undefined;
	return IMAGES[`./img/${language}/${src.slice('img/'.length)}`] ?? IMAGES[`./${src}`];
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function specOf(step: string, key: string): { spec: ParamSpec; fallback: unknown } | null {
	try {
		const stage = getStep(step as StepId);
		const spec = stage.paramSpecs.find((s) => s.key === key);
		return spec ? { spec, fallback: stage.defaultParams[key] } : null;
	} catch {
		return null;
	}
}

/**
 * Markdown to HTML, with the wiki's conventions applied:
 * - an h3 naming `<step>.<key>` becomes the parameter's label, unit and facts;
 * - `#step.key` and `#topic:id` links become in-wiki links;
 * - outside links open in a new tab, marked when in another language;
 * - `img/…` images resolve to their bundled files;
 * - French gets its no-break spaces.
 */
export function renderPage(
	topic: TopicId,
	markdown: string,
	text: Catalogue,
	translated = true
): RenderedPage {
	const headings: WikiHeading[] = [];
	const written: LanguageId = translated ? text.id : 'en';
	const typeset = written === 'fr' ? spaced : (plain: string) => plain;
	const marked = new Marked({ gfm: true });
	marked.use({
		walkTokens(token) {
			// The words alone: not code, addresses or the marks of a table.
			if (token.type === 'text') token.text = typeset(token.text as string);
		}
	});
	marked.use({
		renderer: {
			heading(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token) {
				const { depth, text: title } = token as Tokens.Heading;
				const param = depth === 3 ? paramOfHeading(title) : null;
				if (param) {
					const found = specOf(param.step, param.key);
					const id = sectionId(param.step, param.key);
					if (!found) {
						return `<h3 id="${id}" class="unknown">${escapeHtml(text.wiki.unknownParam(title))}</h3>\n`;
					}
					const { spec, fallback } = found;
					const { label } = paramTexts(text, param.step, param.key);
					headings.push({ id, text: label, depth: 3 });
					return (
						`<h3 id="${id}" class="param" data-testid="wiki-section-${param.step}-${param.key}">` +
						`${escapeHtml(label)}</h3>\n` +
						`<p class="facts">${escapeHtml(factsLine(text, param.step, spec, fallback))}</p>\n`
					);
				}
				const inner = this.parser.parseInline(token.tokens as Tokens.Generic[]);
				const id = headingId(title);
				if (depth === 2) headings.push({ id, text: typeset(title), depth: 2 });
				return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
			},
			link(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token) {
				const { href, title, tokens } = token as Tokens.Link;
				const inner = this.parser.parseInline(tokens as Tokens.Generic[]);
				const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
				const link = classifyLink(href);
				if (link.kind === 'outside') {
					const its = languageOfSource(href);
					const other = its === written ? '' : ` hreflang="${its}"`;
					const mark = other && ` <span class="source-language">(${its})</span>`;
					return `<a href="${escapeHtml(href)}"${titleAttr} target="_blank" rel="noopener noreferrer" class="outside"${other}>${inner}</a>${mark}`;
				}
				if (link.kind === 'param') {
					const owner = topicOfParam(link.step, link.key);
					if (!owner) return `<span class="broken">${inner}</span>`;
					return `<a href="#${sectionId(link.step, link.key)}"${titleAttr} data-wiki-topic="${owner.id}" data-wiki-section="${link.step}.${link.key}">${inner}</a>`;
				}
				if (link.kind === 'topic') {
					try {
						topicById(link.id as TopicId);
					} catch {
						return `<span class="broken">${inner}</span>`;
					}
					return `<a href="#"${titleAttr} data-wiki-topic="${link.id}">${inner}</a>`;
				}
				return `<a href="${escapeHtml(href)}"${titleAttr}>${inner}</a>`;
			},
			image(token) {
				const { href, title, text: alt } = token as Tokens.Image;
				const url = imageUrl(href, written);
				if (!url) return `<span class="broken">${escapeHtml(text.wiki.missingImage(href))}</span>`;
				// A span, not a figure: marked wraps images in a paragraph.
				const caption = title ? `<span class="caption">${escapeHtml(title)}</span>` : '';
				return `<span class="figure"><img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy" />${caption}</span>`;
			}
		}
	});
	const html = marked.parse(markdown, { async: false }) as string;
	return { topic, language: text.id, translated, html, headings };
}

/**
 * A topic's page, loaded and rendered: in the language of `text` or, when it
 * has none, in English; a placeholder when it has no page at all.
 */
export async function loadPage(topic: TopicId, text: Catalogue): Promise<RenderedPage> {
	const own = await pageSource(topic, text.id);
	const source = own ?? (await pageSource(topic));
	if (source === null) {
		return renderPage(topic, `# ${text.topics[topic]}\n\n${text.wiki.unwritten}\n`, text);
	}
	return renderPage(topic, source, text, own !== null);
}
