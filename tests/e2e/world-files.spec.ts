import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { openContainer, packContainer } from '../../src/lib/world/serialization/container.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';

const FIXTURE = 'tests/unit/fixtures/world-v1-region.world.json';

async function openApp(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
}

const importFile = (
	page: Page,
	files: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]
) => page.getByTestId('import-file').setInputFiles(files);

async function clickDownload(page: Page, button: string): Promise<Download> {
	const download = page.waitForEvent('download');
	await page.getByTestId(button).click();
	return download;
}

test('reloading an older JSON export', async ({ page }) => {
	await openApp(page);
	await importFile(page, FIXTURE);
	await expect(page.getByTestId('status')).toContainText('Loaded world');
	await expect(page.getByTestId('seed-input')).toHaveValue('fixture-v1');
	await expect(page.getByTestId('edit-count')).toHaveText('2');
	for (const stage of ['controlPoints', 'regions', 'height', 'rivers']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid');
	}

	// Exporting it converts it: the same world, in the current format.
	const download = await clickDownload(page, 'export-world');
	expect(download.suggestedFilename()).toMatch(/^[^.]+\.world$/);
	const { world, kind } = await worldSerializer.decode(await readFile((await download.path())!));
	expect(kind).toBe('full');
	expect(world.metadata.seed).toBe('fixture-v1');
	expect(world.edits).toHaveLength(2);
});

test('reloading a recipe', async ({ page }) => {
	await openApp(page);
	// A world with a moved control point and a moved hotspot, regenerated here:
	// the fixture was made by Node, whose maths rounds some last digits
	// otherwise than a browser's.
	const { world: original } = await worldSerializer.decode(await readFile(FIXTURE));
	const made = Buffer.from(await worldSerializer.encode(original, { kind: 'recipe' }));
	await importFile(page, { name: 'made.recipe.world', mimeType: 'text/plain', buffer: made });
	await expect(page.getByTestId('status')).toHaveText(/^Loaded recipe/, { timeout: 40_000 });
	const counts = ['region-node-count', 'region-edge-count', 'geometry-count'];
	const before = await Promise.all(counts.map((id) => page.getByTestId(id).innerText()));
	const download = await clickDownload(page, 'export-recipe');
	expect(download.suggestedFilename()).toMatch(/^[^.]+\.recipe\.world$/);
	const recipe = await readFile((await download.path())!);
	expect(recipe.length).toBeLessThan(64 * 1024);

	// Opened by the same build, it gives the same world.
	await openApp(page);
	await importFile(page, { name: 'a.recipe.world', mimeType: 'text/plain', buffer: recipe });
	await expect(page.getByTestId('status')).toHaveText(/^Loaded recipe "[^"]*"\.$/, {
		timeout: 40_000
	});
	await expect(page.getByTestId('edit-count')).toHaveText('2');
	for (const [i, id] of counts.entries()) {
		await expect(page.getByTestId(id)).toHaveText(before[i]!);
	}
	const again = await clickDownload(page, 'export-world');
	const { world } = await worldSerializer.decode(await readFile((await again.path())!));
	const points = (w: typeof world) => w.graphs.require('controlPoints').export().nodes;
	expect(points(world)).toEqual(points(original));

	// Saved by a generator that made other rivers, it says so.
	const { header } = await openContainer(recipe);
	(header.outputHashes as Record<string, string>).rivers = 'of another generator';
	const buffer = Buffer.from(await packContainer(header, []));
	await importFile(page, { name: 'b.recipe.world', mimeType: 'text/plain', buffer });
	await expect(page.getByTestId('status')).toHaveText(
		/^Loaded recipe "[^"]*"; regenerated with differences in: Rivers\.$/,
		{ timeout: 40_000 }
	);
});

test('a file that is not a world', async ({ page }) => {
	await openApp(page);
	await importFile(page, FIXTURE);
	await expect(page.getByTestId('status')).toContainText('Loaded world');
	const download = await clickDownload(page, 'export-world');
	const file = await readFile((await download.path())!);

	for (const [buffer, message] of [
		[Buffer.from('just some text'), 'Import failed: Not a world file'],
		[file.subarray(0, -100), /^Import failed: .*damaged.*geometries/]
	] as const) {
		await importFile(page, { name: 'broken.world', mimeType: 'text/plain', buffer });
		await expect(page.getByTestId('status')).toHaveText(message);
		await expect(page.getByTestId('seed-input')).toHaveValue('fixture-v1');
		await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	}
});
