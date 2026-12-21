import { expect, test, type Page, type Response } from '@playwright/test';
import { closeLayers, openLayers, showRegionsAndPoints } from './layers.js';
import { openTopic } from './params.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

async function generateWorld(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid', {
		timeout: 60_000
	});
}

/** Whether a section's heading sits inside the wiki's scrolling page, in view. */
async function inView(page: Page, testId: string): Promise<boolean> {
	return page.getByTestId(testId).evaluate((heading) => {
		const pane = heading.closest('article')!.getBoundingClientRect();
		const box = heading.getBoundingClientRect();
		return box.top >= pane.top - 1 && box.bottom <= pane.bottom + 1;
	});
}

test('opens on a parameter, at its section', async ({ page }) => {
	await generateWorld(page);
	await openTopic(page, 'valleys');
	await page.getByTestId('help-skeleton-glaciation').click();

	await expect(page.getByTestId('wiki')).toBeVisible();
	await expect(page.getByTestId('wiki-page-valleys')).toBeVisible();
	await expect(page.getByTestId('wiki-section-skeleton-glaciation')).toBeVisible();
	expect(await inView(page, 'wiki-section-skeleton-glaciation')).toBe(true);
	// The panel itself only ever shows the summary.
	await expect(page.locator('.param[data-param="skeleton.glaciation"] .summary')).toBeVisible();
});

test('opens a topic at its top, and moves between pages', async ({ page }) => {
	await generateWorld(page);
	await openTopic(page, 'climate');
	await page.getByTestId('wiki-topic-climate').click();
	await expect(page.getByTestId('wiki-page-climate')).toBeVisible();
	expect(await page.locator('dialog article').evaluate((el) => el.scrollTop)).toBe(0);

	await page.getByTestId('wiki-nav-biomes').click();
	await expect(page.getByTestId('wiki-page-biomes')).toBeVisible();
	await expect(page.getByTestId('wiki-nav-biomes')).toHaveAttribute('aria-current', 'page');

	// A link to a parameter on another page goes there, inside the wiki.
	await page.locator('dialog a[data-wiki-section="climate.baseRainfall"]').first().click();
	await expect(page.getByTestId('wiki-page-climate')).toBeVisible();
	await expect.poll(() => inView(page, 'wiki-section-climate-baseRainfall')).toBe(true);

	// An outside source opens in a new tab.
	const outside = page.locator('dialog a.outside').first();
	await expect(outside).toHaveAttribute('target', '_blank');
	await expect(outside).toHaveAttribute('rel', /noopener/);
});

test('Escape closes the wiki only, and gives focus back', async ({ page }) => {
	await generateWorld(page);
	// The default view hides region borders; selecting a region needs them.
	await showRegionsAndPoints(page);
	await openLayers(page);
	await page.getByTestId('show-rivers').uncheck();
	await closeLayers(page);
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('rivers').length === 0
	);
	const box = (await page.getByTestId('map').boundingBox())!;
	await expect(async () => {
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		await expect(page.getByTestId('region-inspector')).toBeVisible({ timeout: 1_000 });
	}).toPass({ timeout: 10_000 });
	const region = await page.getByTestId('region-id').innerText();

	await openTopic(page, 'climate');
	const opener = page.getByTestId('help-climate-axialTilt');
	await opener.click();
	await expect(page.getByTestId('wiki-section-climate-axialTilt')).toBeVisible();
	await page.keyboard.press('Escape');

	await expect(page.getByTestId('wiki')).toBeHidden();
	await expect(opener).toBeFocused();
	await expect(page.getByTestId('region-inspector')).toBeVisible();
	await expect(page.getByTestId('region-id')).toHaveText(region);
});

test('fetches the wiki only when it is first opened', async ({ page }) => {
	// A phrase every page has: no script fetched before opening may carry it.
	const marker = 'How the generator does it';
	let opened = false;
	const before: string[] = [];
	const after: string[] = [];
	page.on('response', async (response: Response) => {
		if (!response.url().endsWith('.js')) return;
		const body = await response.text().catch(() => '');
		if (body.includes(marker)) (opened ? after : before).push(response.url());
	});

	await generateWorld(page);
	await page.waitForTimeout(500);
	expect(before).toEqual([]);

	opened = true;
	await openTopic(page, 'climate');
	await page.getByTestId('wiki-topic-climate').click();
	await expect(page.getByTestId('wiki-page-climate')).toBeVisible();
	await expect.poll(() => after.length).toBeGreaterThan(0);
});
