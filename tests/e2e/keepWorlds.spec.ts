import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { contentHashes } from '../../src/lib/world/bench/contentHashes.js';
import type { World } from '../../src/lib/world/model/types.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { openPreferences, showRegionsAndPoints, openExport } from './layers.js';
import { showParam } from './params.js';

async function openApp(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
}

const made = (page: Page) =>
	expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');

const saved = (page: Page) =>
	expect(page.getByTestId('save-state')).toHaveAttribute('data-state', 'saved');

/** Generates a world from the World panel, and waits until it is made. */
async function generate(page: Page, seed: string): Promise<void> {
	await page.getByTestId('seed-input').fill(seed);
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('status')).toHaveText(/^Computed/);
	await made(page);
}

/** Changes a parameter late in the pipeline, and waits for the stages it reruns. */
async function edit(page: Page, value: string): Promise<void> {
	const field = await showParam(page, 'rivers', 'rivers', 'deltaCatchment');
	await field.fill(value);
	await field.press('Enter');
	await expect(page.getByTestId('status')).toHaveText(/^Computed/);
}

const editCount = (page: Page) => page.getByTestId('edit-count');
/** Those of the World panel: the welcome card has a list too. */
const recent = (page: Page) => page.locator('aside.left').getByTestId('recent-world');
const recentSeeds = (page: Page) => recent(page).locator('.seed').allInnerTexts();

/** The world on the map, as Export writes it. */
async function exported(page: Page): Promise<World> {
	const download = page.waitForEvent('download');
	await openExport(page);
	await page.getByTestId('export-world').click();
	const path = await (await download).path();
	return (await worldSerializer.decode(await readFile(path))).world;
}

/** When each stage last ran: the same times mean that none ran again. */
const ranAt = (world: World) =>
	Object.entries(world.pipeline.provenance).map(([stage, { generatedAt }]) => [stage, generatedAt]);

/** Reloads the page, and returns whether the browser asked first. */
async function reload(page: Page): Promise<boolean> {
	let asked = false;
	const onDialog = (dialog: import('@playwright/test').Dialog) => {
		asked ||= dialog.type() === 'beforeunload';
		void dialog.accept();
	};
	page.on('dialog', onDialog);
	await page.reload();
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	page.off('dialog', onDialog);
	return asked;
}

/** Drags the control point nearest the middle of the map. */
async function moveControlPoint(page: Page): Promise<void> {
	await showRegionsAndPoints(page);
	await page.waitForFunction(
		() => window.__atlas001Map.queryRenderedFeatures({ layers: ['control-points'] }).length > 0
	);
	const at = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const [x, y] = [rect.width / 2, rect.height / 2];
		const [best] = map
			.queryRenderedFeatures({ layers: ['control-points'] })
			.map((f) => map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]))
			.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
		return { x: rect.left + best!.x, y: rect.top + best!.y };
	});
	await page.mouse.move(at.x, at.y);
	await page.mouse.down();
	await page.mouse.move(at.x + 30, at.y + 20, { steps: 6 });
	await page.mouse.up();
	await expect(editCount(page)).toHaveText('1');
	await expect(page.getByTestId('status')).toHaveText(/^Computed/);
}

test('an edited world is there after a reload, exactly as it was', async ({ page }) => {
	await openApp(page);
	// A first visit has nothing to continue.
	await expect(page.getByTestId('welcome')).toBeVisible();
	await expect(page.getByTestId('welcome-continue')).toHaveCount(0);
	await page.getByTestId('welcome-generate').click();
	await made(page);
	await moveControlPoint(page);
	await saved(page);
	const before = await exported(page);
	const seed = await page.getByTestId('seed-input').inputValue();

	expect(await reload(page)).toBe(false);
	// Nothing is loaded before it is asked for.
	await expect(page.getByTestId('welcome-continue')).toContainText(seed);
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'missing');
	await page.screenshot({ path: test.info().outputPath('continue.png') });
	await page.getByTestId('welcome-continue').click();
	await expect(page.getByTestId('status')).toHaveText(/^Loaded world/);
	await expect(page.getByTestId('welcome')).toHaveCount(0);
	await expect(page.getByTestId('seed-input')).toHaveValue(seed);
	await expect(editCount(page)).toHaveText('1');
	const after = await exported(page);
	expect(after.edits).toEqual(before.edits);
	expect(contentHashes(after)).toEqual(contentHashes(before));
	expect(ranAt(after)).toEqual(ranAt(before));
});

test('a page closed while a planet regenerates leaves the world from before', async ({ page }) => {
	await openApp(page);
	await page.getByTestId('welcome-size').selectOption('planet');
	await page.getByTestId('welcome-generate').click();
	await made(page);
	await saved(page);
	const before = await exported(page);

	const field = await showParam(page, 'plates', 'plates', 'plateCount');
	await field.fill('9');
	await field.press('Enter');
	await expect(page.getByTestId('stage-plates')).toHaveAttribute('data-state', 'computing');
	// Longer than the wait before a save.
	await page.waitForTimeout(2000);
	await expect(page.getByTestId('stage-biomeMap')).not.toHaveAttribute('data-state', 'valid');
	expect(await reload(page)).toBe(true);

	await page.getByTestId('welcome-continue').click();
	await expect(page.getByTestId('status')).toHaveText(/^Loaded world/);
	await made(page);
	const after = await exported(page);
	expect(after.edits).toEqual([]);
	expect(contentHashes(after)).toEqual(contentHashes(before));
});

test('two tabs keep their own worlds', async ({ context }) => {
	const tabs = [await context.newPage(), await context.newPage()];
	for (const [i, tab] of tabs.entries()) {
		await openApp(tab);
		await generate(tab, `tab-${i}`);
		await saved(tab);
	}
	for (const tab of tabs) await tab.close();

	const page = await context.newPage();
	await openApp(page);
	expect((await recentSeeds(page)).sort()).toEqual(['tab-0', 'tab-1']);
	await page.getByTestId('welcome-continue').click();
	await expect(page.getByTestId('status')).toHaveText(/^Loaded world/);

	// The same world in a second tab is saved as another.
	const second = await context.newPage();
	await openApp(second);
	await second.getByTestId('welcome-continue').click();
	await expect(second.getByTestId('status')).toHaveText(/^Loaded world/);
	await saved(second);
	expect(await recentSeeds(second)).toEqual(['tab-1', 'tab-1', 'tab-0']);
});

test('the dice keeps the world it replaces, with a way back', async ({ page }) => {
	await openApp(page);
	await generate(page, 'slip');
	await edit(page, '30000');
	const before = await exported(page);
	// Pressed before the edit is saved.
	await page.getByTestId('random-seed').click();
	await expect(page.getByTestId('previous-world')).toContainText('World "slip" was kept.');
	await made(page);
	await saved(page);
	const other = await page.getByTestId('seed-input').inputValue();
	expect(await recentSeeds(page)).toEqual([other, 'slip']);

	// By keyboard.
	await page.getByTestId('previous-world-back').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('seed-input')).toHaveValue('slip');
	await expect(page.getByTestId('status')).toHaveText(/^Loaded world/);
	const after = await exported(page);
	expect(after.edits).toEqual(before.edits);
	expect(contentHashes(after)).toEqual(contentHashes(before));
	expect(ranAt(after)).toEqual(ranAt(before));
	// It goes both ways.
	await expect(page.getByTestId('previous-world')).toContainText(`World "${other}" was kept.`);
	expect((await recentSeeds(page)).sort()).toEqual([other, 'slip'].sort());
});

test('an older world opens from the list, and worlds can be removed from it', async ({ page }) => {
	await openApp(page);
	const seeds = ['one', 'two', 'three', 'four', 'five'];
	for (const seed of seeds) {
		if (seed === 'one') await page.getByTestId('world-size').selectOption('custom');
		await generate(page, seed);
		if (seed === 'one') {
			await edit(page, '30000');
			await page.getByTestId('world-size').selectOption('region');
		}
		await saved(page);
	}
	expect(await recentSeeds(page)).toEqual([...seeds].reverse());
	await expect(recent(page).first()).toHaveAttribute('aria-current', 'true');

	// By keyboard, from the first to the last.
	await recent(page).first().focus();
	for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('seed-input')).toHaveValue('one');
	// Regenerated from its recipe, by the build that saved it.
	await expect(page.getByTestId('status')).toHaveText('Loaded recipe "World one".');
	await expect(page.getByTestId('world-size')).toHaveValue('region');
	await expect(editCount(page)).toHaveText('1');
	await saved(page);
	expect(await recentSeeds(page)).toEqual(['one', 'five', 'four', 'three', 'two']);

	// Removing goes on from the next one.
	await page.getByTestId('remove-world').nth(1).focus();
	await page.keyboard.press('Enter');
	await expect.poll(() => recentSeeds(page)).toEqual(['one', 'four', 'three', 'two']);
	await expect(page.getByTestId('remove-world').nth(1)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect.poll(() => recentSeeds(page)).toEqual(['one', 'three', 'two']);
	await reload(page);
	await expect(page.getByTestId('welcome-continue')).toContainText('one');
	expect(await recentSeeds(page)).toEqual(['one', 'three', 'two']);
	// The card lists those after the one it continues.
	const card = page.getByTestId('welcome');
	await card.locator('summary').click();
	await expect(card.locator('.seed')).toHaveText(['three', 'two']);
});

test('saved worlds are offered in French, and keep the detail they were made at', async ({
	page
}) => {
	await openApp(page);
	await page.getByTestId('welcome-language').selectOption('fr');
	// A detail chosen before there is a world is no work to lose.
	await openPreferences(page);
	await page.getByTestId('geometry-detail').selectOption('coarse');
	await page.keyboard.press('Escape');
	expect(await reload(page)).toBe(false);
	await expect(page.getByTestId('welcome-continue')).toHaveCount(0);

	await page.getByTestId('welcome-generate').click();
	await made(page);
	await saved(page);
	await expect(page.getByTestId('save-state')).toHaveText('Enregistré');
	const seed = await page.getByTestId('seed-input').inputValue();
	await page.getByTestId('random-seed').click();
	await expect(page.getByTestId('previous-world')).toContainText(
		`Le monde «\u00a0${seed}\u00a0» a été gardé.`
	);
	await made(page);
	await saved(page);

	await reload(page);
	await expect(page.getByTestId('welcome-continue')).toContainText('Continuer');
	await expect(page.getByTestId('welcome-continue')).toContainText('Région (60 x 40)');
	await page.screenshot({ path: test.info().outputPath('continuer.png') });
	await page.getByTestId('welcome-continue').click();
	await expect(page.getByTestId('status')).toHaveText(/^Monde «.*» chargé\.$/);
	await openPreferences(page);
	await expect(page.getByTestId('geometry-detail')).toHaveValue('coarse');
	expect((await exported(page)).edits).toHaveLength(0);
});

test('leaving asks only while something is not saved', async ({ page }) => {
	await openApp(page);
	await generate(page, 'leaving');
	await saved(page);
	await edit(page, '30000');
	expect(await reload(page)).toBe(true);

	await page.getByTestId('welcome-continue').click();
	await expect(page.getByTestId('status')).toHaveText(/^Loaded world/);
	await edit(page, '40000');
	await saved(page);
	expect(await reload(page)).toBe(false);
});

/** Makes the browser refuse to store, as a private window or a full disk may. */
const refuse = (context: BrowserContext, how: 'closed' | 'full') =>
	context.addInitScript((how) => {
		if (how === 'closed') {
			IDBFactory.prototype.open = () => {
				throw new DOMException('Storage is turned off', 'SecurityError');
			};
		} else {
			IDBObjectStore.prototype.put = () => {
				throw new DOMException('No room left', 'QuotaExceededError');
			};
		}
	}, how);

for (const how of ['closed', 'full'] as const) {
	test(`a browser whose storage is ${how} asks before edits are lost`, async ({
		context,
		page
	}) => {
		await refuse(context, how);
		await openApp(page);
		const status = page.getByTestId('status');
		if (how === 'closed') await expect(status).toContainText('cannot save worlds');
		await generate(page, 'nowhere');
		if (how === 'full') await expect(status).toContainText('no room left');
		await expect(page.getByTestId('save-state')).toHaveText('Cannot be saved here');

		// Without edits there is nothing to ask about.
		const dialogs: string[] = [];
		page.on('dialog', (dialog) => {
			dialogs.push(dialog.type());
			void (dialog.type() === 'beforeunload' ? dialog.accept() : dialog.dismiss());
		});
		await generate(page, 'nowhere-2');
		expect(dialogs).toEqual([]);

		await edit(page, '30000');
		await page.getByTestId('random-seed').click();
		await expect.poll(() => dialogs).toEqual(['confirm']);
		await expect(page.getByTestId('seed-input')).toHaveValue('nowhere-2');
		await made(page);

		// Exported, it is safe.
		expect((await exported(page)).edits).toHaveLength(1);
		await page.getByTestId('random-seed').click();
		await expect(page.getByTestId('seed-input')).not.toHaveValue('nowhere-2');
		await made(page);
		await edit(page, '30000');
		await page.reload();
		expect(dialogs).toEqual(['confirm', 'beforeunload']);
	});
}
