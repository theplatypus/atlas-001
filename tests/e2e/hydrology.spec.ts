import { expect, test } from '@playwright/test';
import { openLayers } from './layers.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

test('lakes are drawn by kind, and can be hidden', async ({ page }) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['water', 'rivers', 'biomeMap']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
	const lakes = () =>
		page.evaluate(() => window.__atlas001Map.querySourceFeatures('lakes').length);
	await expect.poll(lakes, { timeout: 20_000 }).toBeGreaterThan(0);
	await page.getByTestId('mode-rivers').click();
	await expect(page.getByTestId('lake-count')).not.toHaveText('0');

	await openLayers(page);
	await page.getByTestId('show-lakes').uncheck();
	await expect.poll(lakes).toBe(0);
});
