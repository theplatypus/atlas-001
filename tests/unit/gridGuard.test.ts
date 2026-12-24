import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * How a field's cells lie on the world is the grid's business (`fields/`): a
 * stage that steps to neighbours or sizes cells by itself only works on a
 * longitude-latitude raster, and would go wrong unseen on any other grid.
 */
const HELPERS = ['wrapColumn', 'DIRECTION_ROW', 'DIRECTION_COL', 'gridGeometry', 'lonScale'];

/** Uses that are not a stage's own copy of the grid, each with its reason. */
const ALLOWED: Record<string, { helpers: string[]; reason: string }> = {
	'model/types.ts': { helpers: ['lonScale'], reason: 'defines it' },
	'generation/steps/rivers.ts': {
		helpers: ['lonScale'],
		reason: 'measures how wide a meander swings on the ground, not a cell'
	}
};

const SRC = join(process.cwd(), 'src/lib');
const WORLD = join(SRC, 'world');

function sources(folder: string): string[] {
	return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const path = join(folder, entry.name);
		if (entry.isDirectory()) return path === join(WORLD, 'fields') ? [] : sources(path);
		return /\.(ts|svelte)$/.test(entry.name) ? [path] : [];
	});
}

/** The helpers a source names, other than as the module `gridGeometry.js`. */
const helpersIn = (text: string) =>
	HELPERS.filter((name) => new RegExp(`\\b${name}\\b(?!\\.js)`).test(text));

describe('grid arithmetic', () => {
	it('stays in the grid modules', () => {
		const copies = sources(SRC).flatMap((path) => {
			const allowed = ALLOWED[relative(WORLD, path)]?.helpers ?? [];
			return helpersIn(readFileSync(path, 'utf8'))
				.filter((name) => !allowed.includes(name))
				.map((name) => `${relative(SRC, path)} uses ${name}`);
		});
		expect(copies, 'use the field’s grid instead (src/lib/world/fields/grid.ts)').toEqual([]);
	});

	it('has no exception left over', () => {
		for (const [file, { helpers }] of Object.entries(ALLOWED)) {
			expect(helpersIn(readFileSync(join(WORLD, file), 'utf8')), file).toEqual(helpers);
		}
	});
});
