import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/** Whether the page has left a note of the world it is working on. */
const noted = (page: Page) =>
	page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('atlas-001:run:')));
const made = (page: Page) =>
	expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');

async function open(context: BrowserContext): Promise<Page> {
	const page = await context.newPage();
	await page.goto('/');
	await expect(page.getByTestId('welcome')).toBeVisible();
	return page;
}
/** Ends the page's process, as a browser does to one that takes too much. */
async function crash(page: Page): Promise<void> {
	const session = await page.context().newCDPSession(page);
	const gone = page.waitForEvent('crash');
	session.send('Page.crash').catch(() => {});
	await gone;
}
/** Presses - or + in the World panel until the grid is `cells`. */
async function pickGrid(page: Page, towards: 'coarser' | 'finer', cells: string): Promise<void> {
	const grid = page.getByTestId('world-grid');
	for (let presses = 0; presses < 12 && (await grid.textContent()) !== cells; presses++) {
		await page.getByTestId(`world-grid-${towards}`).click();
	}
	await expect(grid).toHaveText(cells);
}
async function startPlanet(page: Page): Promise<void> {
	await page.getByTestId('welcome-size').selectOption('planet');
	await page.getByTestId('welcome-generate').click();
	await expect.poll(() => noted(page)).toBe(true);
}

test('a planet is made on the grid picked beside its seed, which the card leaves out', async ({
	page
}) => {
	await page.goto('/');
	const grid = page.getByTestId('world-grid');
	await expect(page.getByLabel('Grid', { exact: true })).toBeVisible();
	await expect(page.getByTestId('welcome')).not.toContainText('Grid');
	await page.getByTestId('welcome-size').selectOption('planet');
	await expect(grid).toHaveText('1536');
	await expect(page.getByTestId('world-grid-note')).toHaveCount(0);
	await page.getByTestId('world-grid-finer').click();
	await expect(grid).toHaveText('2048');
	await expect(page.getByTestId('world-grid-finer')).toBeDisabled();
	await pickGrid(page, 'coarser', '512');
	await page.getByTestId('welcome-generate').click();
	await made(page);
	await expect(page.getByTestId('world-grid')).toHaveText('512');
	await expect(page.getByTestId('edit-count')).toHaveText('0');
	await page.getByTestId('world-size').selectOption('continent');
	await expect(page.getByTestId('world-grid')).toHaveText('512');
	await page.getByTestId('world-size').selectOption('region');
	await expect(page.getByTestId('world-grid')).toHaveText('256');
});

test('a crash while a planet is made lowers the grid, until one works', async ({ context }) => {
	const first = await open(context);
	await startPlanet(first);
	await crash(first);

	const page = await open(context);
	await expect(page.getByTestId('welcome-crash')).toContainText('coarser grid');
	await page.getByTestId('welcome-size').selectOption('planet');
	await expect(page.getByTestId('world-grid')).toHaveText('768');
	await expect(page.getByTestId('world-grid-note')).toContainText('1536');

	await pickGrid(page, 'finer', '1536');
	await expect(page.getByTestId('world-grid-note')).toHaveCount(0);
	await page.getByTestId('welcome-generate').click();
	await made(page);
	await expect.poll(() => noted(page), { timeout: 60_000 }).toBe(false);
	await page.getByTestId('world-size').selectOption('region');
	await page.getByTestId('world-size').selectOption('planet');
	await expect(page.getByTestId('world-grid')).toHaveText('1536');
});

test('a crash while the planet is first drawn is noticed, on a lowered grid too', async ({
	context
}) => {
	const first = await open(context);
	await first.getByTestId('welcome-size').selectOption('planet');
	await pickGrid(first, 'coarser', '768');
	await first.getByTestId('welcome-generate').click();
	await first.waitForFunction(
		() =>
			document.querySelector('[data-testid="stage-biomeMap"]')?.getAttribute('data-state') ===
				'valid' && Object.keys(localStorage).some((key) => key.startsWith('atlas-001:run:')),
		undefined,
		{ polling: 20 }
	);
	await crash(first);
	const page = await open(context);
	await expect(page.getByTestId('welcome-crash')).toContainText('smaller size');
});

test('a reload, and another tab at work, are no crash', async ({ context }) => {
	const first = await open(context);
	await startPlanet(first);
	const second = await open(context);
	await expect(second.getByTestId('welcome-crash')).toHaveCount(0);

	first.on('dialog', (dialog) => void dialog.accept());
	await first.reload();
	await expect(first.getByTestId('welcome')).toBeVisible();
	await expect(first.getByTestId('welcome-crash')).toHaveCount(0);
	await first.getByTestId('welcome-size').selectOption('planet');
	await expect(first.getByTestId('world-grid')).toHaveText('1536');
});

test.describe('on a phone with little memory', () => {
	test.use({ viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true });

	test('768 cells are suggested for a planet, and the World panel says why', async ({ page }) => {
		await page.addInitScript(() =>
			Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 2 })
		);
		await page.goto('/');
		await page.getByTestId('welcome-language').selectOption('fr');
		await page.getByTestId('welcome-size').selectOption('planet');
		const fits = (id: string) =>
			page.getByTestId(id).evaluate((e) => e.scrollWidth <= e.clientWidth);
		expect(await fits('welcome')).toBe(true);
		await page.screenshot({ path: 'test-results/grid-phone.png' });
		await page.getByTestId('toggle-left-panel').click();
		await expect(page.getByTestId('world-grid')).toHaveText('768');
		await expect(page.getByTestId('world-grid-note')).toContainText('Adaptée à cet appareil');
		expect(await page.locator('aside.left').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
			true
		);
		await page.screenshot({ path: 'test-results/grid-phone-panel.png' });
	});
});
