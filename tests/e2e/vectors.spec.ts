import { expect, test, type Page } from '@playwright/test';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

async function generateWorld(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['landMask', 'height', 'coastline', 'contours']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
}

/** Features of a source, however MapLibre has tiled them. */
async function featureCount(page: Page, source: string, part?: string): Promise<number> {
	return page.evaluate(
		([id, wanted]) =>
			window.__atlas001Map
				.querySourceFeatures(id!)
				.filter((f) => !wanted || f.properties?.part === wanted).length,
		[source, part]
	);
}

test('draws the traced coastline by default', async ({ page }) => {
	await generateWorld(page);
	await expect(page.getByTestId('show-coastline')).toBeChecked();
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('coastline').length > 0,
		undefined,
		{ timeout: 20_000 }
	);
	expect(await featureCount(page, 'coastline', 'shore')).toBeGreaterThan(0);
	expect(
		await page.evaluate(() => Boolean(window.__atlas001Map.getLayer('coastline-line')))
	).toBe(true);
});

test('shows contour lines only when asked, and hides the coast on request', async ({ page }) => {
	await generateWorld(page);
	// Off by default: they compete with the colour ramps.
	await expect(page.getByTestId('show-contours')).not.toBeChecked();
	expect(await featureCount(page, 'contours')).toBe(0);

	await page.getByTestId('show-contours').check();
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('contours').length > 0,
		undefined,
		{ timeout: 20_000 }
	);
	const kinds = await page.evaluate(() =>
		[
			...new Set(
				window.__atlas001Map.querySourceFeatures('contours').map((f) => f.properties?.kind)
			)
		].sort()
	);
	expect(kinds).toContain('elevation');

	await page.getByTestId('show-coastline').uncheck();
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('coastline').length === 0,
		undefined,
		{ timeout: 20_000 }
	);
});
