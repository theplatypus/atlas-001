import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { searchParams } from '../../src/lib/editor/paramSearch.js';
import { importError, runError } from '../../src/lib/editor/errorText.js';
import { writeCounts } from '../../src/lib/editor/stageCounts.js';
import { en } from '../../src/lib/i18n/en.js';
import { ATTRIBUTES, COUNTED, WORDS, fr } from '../../src/lib/i18n/fr.js';
import {
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import { StageError, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { damaged, newer, notWorld } from '../../src/lib/world/serialization/worldFileError.js';

const root = new URL('../../', import.meta.url);
const source = (path: string): string => readFileSync(new URL(path, root), 'utf8');
/** The files of the interface; `/lab` is a page for development, in English. */
const files = (folder: string, extension: string): string[] =>
	readdirSync(new URL(folder, root), { recursive: true, encoding: 'utf8' })
		.filter((name) => name.endsWith(extension) && !name.startsWith('lab'))
		.map((name) => `${folder}/${name}`);
const components = [...files('src/lib/editor', '.svelte'), ...files('src/routes', '.svelte')];
const code = [...files('src/lib/editor', '.ts'), ...files('src/lib/wiki', '.ts')]
	// Its numbers are the coordinates of a drawing.
	.filter((path) => !path.endsWith('/graticule.ts'));

describe('French', () => {
	it('has every stage, parameter, option, biome and size the world declares, and no other', () => {
		const { world } = fr;
		for (const part of ['stages', 'params', 'biomes', 'sizes'] as const) {
			expect(Object.keys(world[part]).sort(), part).toEqual(Object.keys(en.world[part]).sort());
		}
		for (const [id, english] of Object.entries(en.world.params)) {
			const french = world.params[id]!;
			expect(Object.keys(french.options ?? {}), id).toEqual(Object.keys(english.options ?? {}));
			expect(french.label, id).not.toBe('');
			expect(french.summary, id).not.toBe('');
			expect(french.summary.length, `${id}: "${french.summary}"`).toBeLessThanOrEqual(110);
		}
	});

	it('gives no label to two parameters', () => {
		const labels = Object.values(fr.world.params).map((p) => p.label);
		expect(labels.filter((label, i) => labels.indexOf(label) !== i)).toEqual([]);
	});

	it('names everything a world counts and stores', async () => {
		const world = createWorld({ seed: 'langues' });
		setStepParameter(world, 'height', 'resolution', 64);
		for (const { counts } of await runStale(world)) {
			for (const key of Object.keys(counts)) {
				if (!(key in fr.world.biomes)) expect(COUNTED, `count ${key}`).toHaveProperty([key]);
			}
		}
		// Graphs the inspector lists attribute by attribute.
		for (const id of [GRAPH_REGIONS, GRAPH_CONTROL_POINTS, GRAPH_RIVERS]) {
			world.graphs.require(id).forEachNode((_, attributes) => {
				for (const key of Object.keys(attributes)) {
					// Shown apart, under headings of their own.
					if (['temperatureMean', 'moistureMean', 'biome'].includes(key)) continue;
					expect(ATTRIBUTES, `${id}.${key}`).toHaveProperty([key]);
				}
				for (const key of ['kind', 'into']) {
					const word = attributes[key] as string | undefined;
					if (word) expect(WORDS, `${id}.${key}`).toHaveProperty([word]);
				}
			});
		}
	});

	it('is searched in French, without its accents, and by key', () => {
		const found = (query: string) => searchParams(query, fr).map((p) => `${p.step}.${p.key}`);
		expect(found('precipitations')).toContain('climate.baseRainfall');
		expect(found("inclinaison de l'axe")).toEqual(['climate.axialTilt']);
		expect(found('axialTilt')).toEqual(['climate.axialTilt']);
		expect(found('hotspot')).toContain('height.hotspotRelief');
		expect(found('mountains')).toEqual([]);
	});

	it('keeps its punctuation on the line of the word before', () => {
		expect(fr.status.loadedWorld('x')).toBe('Monde «\u00a0x\u00a0» chargé.');
		expect(fr.pipeline.stageState('Climat', 'à jour')).toBe('Climat\u00a0: à jour');
	});

	it('counts in the plural', () => {
		expect(writeCounts(fr, { regions: 1, lakes: 0, plates: 2 })).toBe(
			'1 région, 0 lac et 2 plaques'
		);
		expect(writeCounts(en, { regions: 1200, maxElevation: 4500 })).toBe(
			'1,200 regions, 4,500 m maxElevation'
		);
	});
});

describe('errors a user can cause', () => {
	it.each([
		[notWorld(), 'Not a world file', 'ce fichier n’est pas un monde'],
		[
			damaged('its header cannot be read'),
			'The world file is damaged: its header cannot be read',
			'le fichier du monde est endommagé (its header cannot be read)'
		],
		[
			newer(3, 2),
			'This file was made by a newer version of the app (world format 3)',
			'ce fichier vient d’une version plus récente de l’application (format de monde 3)'
		]
	])('%s', (error, english, french) => {
		expect(importError(en, error)).toBe(english);
		expect(importError(fr, error)).toBe(french);
	});

	it('names the stage that failed, with the cause as it is', () => {
		const error = new StageError('climate', new Error('out of memory'));
		expect(runError(en, error)).toBe('Climate: this stage failed. out of memory');
		expect(runError(fr, error)).toBe('Climat\u00a0: cette étape a échoué. out of memory');
	});
});

interface Node {
	type?: string;
	[key: string]: unknown;
}
const nodesOf = (value: unknown): Node[] =>
	Array.isArray(value)
		? value.flatMap(nodesOf)
		: value && typeof value === 'object'
			? [value as Node, ...Object.values(value).flatMap(nodesOf)]
			: [];
const isWord = (text: unknown): text is string =>
	typeof text === 'string' && /\p{L}{2}/u.test(text);

/** Texts written in a component's markup rather than taken from the catalogue. */
function textsIn(path: string): string[] {
	const { fragment } = parse(source(path), { modern: true });
	const shown = ['title', 'aria-label', 'aria-valuetext', 'placeholder', 'alt'];
	// Not what a value is compared with, nor the kind of a quantity.
	const literals = (value: unknown): unknown[] => {
		if (Array.isArray(value)) return value.flatMap(literals);
		if (!value || typeof value !== 'object') return [];
		const node = value as Node;
		if (node.type === 'Literal') return [node.value];
		if (node.type === 'TemplateElement') return [(node.value as { raw: string }).raw];
		if (node.type === 'BinaryExpression' && /^[!=]==?$/.test(node.operator as string)) return [];
		if (node.type === 'CallExpression') {
			const { property } = node.callee as { property?: { name?: string } };
			const args = node.arguments as unknown[];
			const kind = ['write', 'unit', 'range'].includes(property?.name ?? '');
			return literals(kind ? args.slice(1) : args);
		}
		return Object.values(node).flatMap(literals);
	};
	const found: unknown[] = [];
	const visit = (node: Node): void => {
		if (node.type === 'Text') found.push(node.data);
		if (node.type === 'ExpressionTag') found.push(...literals(node.expression));
		if (node.type === 'Attribute' && shown.includes(node.name as string)) {
			found.push(...nodesOf(node.value).map((n) => (n.type === 'Text' ? n.data : undefined)));
			found.push(...literals(node.value));
		}
		for (const [key, child] of Object.entries(node)) {
			if (key === 'attributes' || key === 'expression') continue;
			for (const next of Array.isArray(child) ? child : [child]) {
				if (next && typeof next === 'object') visit(next as Node);
			}
		}
		for (const attribute of (node.attributes as Node[] | undefined) ?? []) {
			if (attribute.type === 'Attribute' && shown.includes(attribute.name as string)) {
				visit({ ...attribute });
			}
		}
	};
	visit(fragment as unknown as Node);
	return found.filter(isWord).map((text) => text.trim());
}

describe('no text or number is written outside the catalogues', () => {
	it.each(components)('%s holds no text', (path) => {
		// The name of the application is the same in every language.
		expect(textsIn(path).filter((text) => text !== 'atlas-001')).toEqual([]);
	});

	it.each([...components, ...code])('%s sets no text by code', (path) => {
		expect(source(path)).not.toMatch(/\.(title|textContent|innerText|placeholder) = ['"`]\w/);
	});

	it.each([...components, ...code])('%s formats no number itself', (path) => {
		const found = source(path)
			.split('\n')
			.filter((line) => /\.toFixed\(|\.toLocale\w*String\(|\bIntl\./.test(line))
			// A value put on its grid of steps, which is a sum and not a text.
			.filter((line) => !/Number\(bounded\.toFixed\(/.test(line));
		expect(found).toEqual([]);
	});

	it('names no unit in a text of the interface', () => {
		const unit = /(?<![\p{L}\d])(km²?|mm|cm|ms|m³|Myr|deg²)(?![\p{L}])|°/u;
		for (const language of ['en', 'fr']) {
			const text = source(`src/lib/i18n/${language}.ts`);
			const after = text.slice(text.indexOf('};', text.indexOf('const units')));
			const literals = after.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g) ?? [];
			expect(literals.filter((literal) => unit.test(literal.replace(/\$\{[^}]*\}/g, '')))).toEqual(
				[]
			);
		}
	});
});

it('says how many edits an upgraded planet lost, in both languages', () => {
	const said = (lost: number) => [en, fr].map((t) => t.status.upgradedPlanet('X', lost));
	expect(said(0)[0]).toContain('All its edits still apply.');
	expect(said(1)[0]).toContain(
		'1 of its edits no longer finds what it names, and stays in the log.'
	);
	expect(said(2)[0]).toContain(
		'2 of its edits no longer find what they name, and stay in the log.'
	);
	expect(said(1)[1]).toContain('1 de ses modifications ne trouve plus ce qu’elle désigne');
	expect(said(2)[1]).toContain('2 de ses modifications ne trouvent plus ce qu’elles désignent');
});
