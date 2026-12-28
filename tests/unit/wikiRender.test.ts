import { describe, expect, it } from 'vitest';
import { en } from '../../src/lib/i18n/en.js';
import { fr } from '../../src/lib/i18n/fr.js';
import { classifyLink, factsLine, outlineOf, paramOfHeading } from '../../src/lib/wiki/anchors.js';
import { loadPage, renderPage } from '../../src/lib/wiki/wiki.js';
import { getStep } from '../../src/lib/world/pipeline/registry.js';

const FIXTURE = `# Climate

## In the real world

The tilt of the axis sets the seasons ([obliquity](https://en.wikipedia.org/wiki/Axial_tilt)).

\`\`\`
### climate.notASection
\`\`\`

## How the generator does it

See [base rainfall](#climate.baseRainfall), [biomes](#topic:biomes) and [nothing](#climate.nope).

## Parameters

### climate.axialTilt

Earth is 23.4.

### climate.noSuchParameter

Gone.
`;

describe('wiki outline', () => {
	it('reads the title, parts, sections and links, skipping fenced code', () => {
		const outline = outlineOf(FIXTURE);
		expect(outline.title).toBe('Climate');
		expect(outline.parts).toEqual(['In the real world', 'How the generator does it', 'Parameters']);
		expect(outline.sections.map((s) => `${s.step}.${s.key}`)).toEqual([
			'climate.axialTilt',
			'climate.noSuchParameter'
		]);
		expect(outline.links.find((l) => l.part === 'In the real world')?.href).toMatch(/^https:/);
	});

	it('finds images whatever quotes their caption uses', () => {
		const outline = outlineOf(`![a](img/a.svg "One.")\n![b](img/b.svg 'Two.')\n![c](img/c.svg)`);
		expect(outline.images).toEqual([
			{ alt: 'a', src: 'img/a.svg' },
			{ alt: 'b', src: 'img/b.svg' },
			{ alt: 'c', src: 'img/c.svg' }
		]);
	});

	it('tells links apart', () => {
		expect(classifyLink('https://example.org').kind).toBe('outside');
		expect(classifyLink('#climate.axialTilt')).toEqual({
			kind: 'param',
			step: 'climate',
			key: 'axialTilt'
		});
		expect(classifyLink('#topic:biomes')).toEqual({ kind: 'topic', id: 'biomes' });
		expect(classifyLink('#elsewhere').kind).toBe('other');
		expect(paramOfHeading('Axial tilt')).toBeNull();
	});

	it('writes facts from the specification', () => {
		const tilt = getStep('climate').paramSpecs.find((s) => s.key === 'axialTilt')!;
		expect(factsLine(en, 'climate', tilt, 23.4)).toBe('0–90°, default 23.4°');
		const biomes = getStep('biomes');
		const borders = biomes.paramSpecs.find((s) => s.kind === 'choice')!;
		expect(factsLine(en, 'biomes', borders, biomes.defaultParams[borders.key])).toMatch(
			/^One of: .*\(default\)/
		);
		const toggle = getStep('landMask').paramSpecs.find((s) => s.kind === 'boolean');
		if (toggle) expect(factsLine(en, 'landMask', toggle, true)).toBe('On by default');
	});
});

describe('wiki rendering', () => {
	const page = renderPage('climate', FIXTURE, en);

	it('heads a parameter section with its current label and facts', () => {
		expect(page.html).toContain(
			'<h3 id="wiki-climate-axialTilt" class="param" data-testid="wiki-section-climate-axialTilt">Axial tilt</h3>'
		);
		expect(page.html).toContain('<p class="facts">0–90°, default 23.4°</p>');
		expect(page.html).toContain('Unknown parameter climate.noSuchParameter');
	});

	it('lists the parts and parameters for the contents column', () => {
		expect(page.headings).toEqual([
			{ id: 'wiki-h-in-the-real-world', text: 'In the real world', depth: 2 },
			{ id: 'wiki-h-how-the-generator-does-it', text: 'How the generator does it', depth: 2 },
			{ id: 'wiki-h-parameters', text: 'Parameters', depth: 2 },
			{ id: 'wiki-climate-axialTilt', text: 'Axial tilt', depth: 3 }
		]);
	});

	it('keeps internal links in the wiki and sends outside ones to a new tab', () => {
		expect(page.html).toContain(
			'data-wiki-topic="climate" data-wiki-section="climate.baseRainfall"'
		);
		expect(page.html).toContain('data-wiki-topic="biomes"');
		expect(page.html).toContain('<span class="broken">nothing</span>');
		expect(page.html).toContain('target="_blank" rel="noopener noreferrer"');
		expect(page.html).not.toContain('notASection"');
	});
});

describe('the language of a page', () => {
	it('is the interface’s, where the page exists in it', async () => {
		const page = await loadPage('climate', fr);
		expect(page).toMatchObject({ language: 'fr', translated: true });
		expect(page.html).toContain('Dans le monde réel');
	});

	it('is English otherwise, and the page says so', async () => {
		// A language whose pages are still to be written.
		const page = await loadPage('climate', { ...en, id: 'xx' } as unknown as typeof en);
		expect(page.translated).toBe(false);
		expect(page.html).toContain('In the real world');
	});
});
