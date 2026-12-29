import { expect, test, type Page } from '@playwright/test';
import { showRegionsAndPoints } from './layers.js';
import { showParam } from './params.js';

const undoButton = (page: Page) => page.getByTestId('undo');
const redoButton = (page: Page) => page.getByTestId('redo');
const status = (page: Page) => page.getByTestId('status');
const editCount = (page: Page) => page.getByTestId('edit-count');

async function generate(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	await expect(status(page)).toHaveText(/^Computed/);
}

/** Where a control point is drawn on the page: the one named, or the nearest to the middle. */
function pointOnScreen(page: Page, id?: string): Promise<{ id: string; x: number; y: number }> {
	return page.evaluate((id) => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const off = (p: { x: number; y: number }) =>
			Math.hypot(p.x - rect.width / 2, p.y - rect.height / 2);
		const [best] = map
			.querySourceFeatures('control-points')
			.filter((f) => id === undefined || f.properties!.pointId === id)
			.map((f) => ({
				id: f.properties!.pointId as string,
				at: map.project((f.geometry as GeoJSON.Point).coordinates as [number, number])
			}))
			.sort((a, b) => off(a.at) - off(b.at));
		return { id: best!.id, x: rect.left + best!.at.x, y: rect.top + best!.at.y };
	}, id);
}

/** Drags the control point nearest the middle of the map. */
async function dragPoint(page: Page) {
	await showRegionsAndPoints(page);
	await page.waitForFunction(
		() => window.__atlas001Map.queryRenderedFeatures({ layers: ['control-points'] }).length > 0
	);
	const from = await pointOnScreen(page);
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(from.x + 30, from.y + 20, { steps: 6 });
	await page.mouse.up();
	await expect(editCount(page)).toHaveText('1');
	await expect(status(page)).toHaveText(/^Computed/);
	return from;
}

/** How far a control point is drawn from where it was. */
async function movedBy(page: Page, from: { id: string; x: number; y: number }): Promise<number> {
	const now = await pointOnScreen(page, from.id);
	return Math.hypot(now.x - from.x, now.y - from.y);
}

test('a move is undone and redone from the keyboard, and from the buttons', async ({ page }) => {
	await generate(page);
	await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
	await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();
	const from = await dragPoint(page);
	await expect.poll(() => movedBy(page, from)).toBeGreaterThan(25);
	await expect(page.getByRole('button', { name: `Undo: Moved ${from.id}` })).toBeEnabled();
	await page.screenshot({ path: test.info().outputPath('undo.png') });

	await page.keyboard.press('ControlOrMeta+z');
	await expect(status(page)).toHaveText(`Undone: Moved ${from.id}.`);
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await expect(editCount(page)).toHaveText('0');
	await expect.poll(() => movedBy(page, from)).toBeLessThan(1);
	await expect(undoButton(page)).toBeDisabled();
	await expect(page.getByRole('button', { name: `Redo: Moved ${from.id}` })).toBeEnabled();

	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(status(page)).toHaveText(`Redone: Moved ${from.id}.`);
	await expect.poll(() => movedBy(page, from)).toBeGreaterThan(25);

	await undoButton(page).click();
	await expect(status(page)).toHaveText(`Undone: Moved ${from.id}.`);
	await page.keyboard.press('Control+y');
	await expect(status(page)).toHaveText(`Redone: Moved ${from.id}.`);
	await expect(editCount(page)).toHaveText('1');

	await undoButton(page).click();
	await expect(status(page)).toHaveText(`Undone: Moved ${from.id}.`);
	await redoButton(page).click();
	await expect(status(page)).toHaveText(`Redone: Moved ${from.id}.`);
});

test('the shortcuts leave the world alone in a field and under the wiki', async ({ page }) => {
	await generate(page);
	const field = await showParam(page, 'rivers', 'rivers', 'deltaCatchment');
	// The topic shows the rivers' graph, which does not count the edits.
	await page.getByTestId('mode-regions').click();
	const before = await field.inputValue();
	await field.fill('4000');
	await field.press('Enter');
	await expect(editCount(page)).toHaveText('1');
	await expect(status(page)).toHaveText(/^Computed/);
	const edited = await field.inputValue();
	expect(edited).not.toBe(before);

	// In the number field itself, then in the seed.
	await page.keyboard.press('ControlOrMeta+z');
	const seed = page.getByTestId('seed-input');
	const typed = await seed.inputValue();
	await seed.click();
	await page.keyboard.press('End');
	await page.keyboard.type('x');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(seed).toHaveValue(typed);

	await page.getByTestId('help-rivers-deltaCatchment').click();
	await expect(page.getByTestId('wiki')).toBeVisible();
	await page.keyboard.press('ControlOrMeta+z');
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('wiki')).toBeHidden();
	await expect(editCount(page)).toHaveText('1');
	await expect(status(page)).toHaveText(/^Computed/);

	// The focus is back on the button that opened the wiki, where nothing is typed.
	await page.keyboard.press('ControlOrMeta+z');
	await expect(status(page)).toHaveText(/^Undone: /);
	await expect(editCount(page)).toHaveText('0');
	await expect(field).toHaveValue(before);
});
