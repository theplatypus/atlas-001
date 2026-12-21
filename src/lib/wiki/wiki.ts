import { Marked } from 'marked';
import type { Tokens } from 'marked';
import { getStep } from '$world/pipeline/registry.js';
import type { StepId } from '$world/model/ids.js';
import type { ParamSpec } from '$world/pipeline/step.js';
import { topicById, topicOfParam } from '$editor/paramLayout.js';
import type { TopicId } from '$editor/paramLayout.js';
import { classifyLink, factsLine, headingId, paramOfHeading, sectionId } from './anchors.js';

/**
 * The parameter wiki's pages, rendered. Loaded only when the wiki is first
 * opened: this module, `marked` and each page are chunks of their own.
 *
 * The HTML returned here is shown with `{@html}`. That is safe only because
 * every page is a first-party file bundled with the application: nothing a
 * user types or imports is ever rendered. If that changes, sanitise first.
 */

const PAGES = import.meta.glob<string>('./pages/*.md', { query: '?raw', import: 'default' });
const IMAGES = import.meta.glob<string>('./img/*', {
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
	html: string;
	headings: WikiHeading[];
}

/** The source of a topic's page, or null when it has none yet. */
export async function pageSource(topic: TopicId): Promise<string | null> {
	const load = PAGES[`./pages/${topic}.md`];
	return load ? load() : null;
}

/** A page's image by its name in the markdown (`img/name.svg`). */
export function imageUrl(src: string): string | undefined {
	return src.startsWith('img/') ? IMAGES[`./${src}`] : undefined;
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
 * - outside links open in a new tab;
 * - `img/…` images resolve to their bundled files.
 */
export function renderPage(topic: TopicId, markdown: string): RenderedPage {
	const headings: WikiHeading[] = [];
	const marked = new Marked({ gfm: true });
	marked.use({
		renderer: {
			heading(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token) {
				const { depth, text } = token as Tokens.Heading;
				const param = depth === 3 ? paramOfHeading(text) : null;
				if (param) {
					const found = specOf(param.step, param.key);
					const id = sectionId(param.step, param.key);
					if (!found) {
						return `<h3 id="${id}" class="unknown">Unknown parameter ${escapeHtml(text)}</h3>\n`;
					}
					const { spec, fallback } = found;
					headings.push({ id, text: spec.label, depth: 3 });
					return (
						`<h3 id="${id}" class="param" data-testid="wiki-section-${param.step}-${param.key}">` +
						`${escapeHtml(spec.label)}</h3>\n` +
						`<p class="facts">${escapeHtml(factsLine(spec, fallback))}</p>\n`
					);
				}
				const inner = this.parser.parseInline(token.tokens as Tokens.Generic[]);
				const id = headingId(text);
				if (depth === 2) headings.push({ id, text, depth: 2 });
				return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
			},
			link(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token) {
				const { href, title, tokens } = token as Tokens.Link;
				const inner = this.parser.parseInline(tokens as Tokens.Generic[]);
				const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
				const link = classifyLink(href);
				if (link.kind === 'outside') {
					return `<a href="${escapeHtml(href)}"${titleAttr} target="_blank" rel="noopener noreferrer" class="outside">${inner}</a>`;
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
				const { href, title, text } = token as Tokens.Image;
				const url = imageUrl(href);
				if (!url) return `<span class="broken">Missing image ${escapeHtml(href)}</span>`;
				// A span, not a figure: marked wraps images in a paragraph.
				const caption = title ? `<span class="caption">${escapeHtml(title)}</span>` : '';
				return `<span class="figure"><img src="${escapeHtml(url)}" alt="${escapeHtml(text)}" loading="lazy" />${caption}</span>`;
			}
		}
	});
	const html = marked.parse(markdown, { async: false }) as string;
	return { topic, html, headings };
}

/** A topic's page, loaded and rendered; a placeholder when it has none yet. */
export async function loadPage(topic: TopicId): Promise<RenderedPage> {
	const source = await pageSource(topic);
	const markdown = source ?? `# ${topicById(topic).label}\n\nThis page has not been written yet.\n`;
	return renderPage(topic, markdown);
}
