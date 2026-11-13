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
	for (const stage of ['landMask', 'height', 'coastline', 'contours', 'relief', 'biomeMap']) {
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

	// The land and water stay in the source - vector relief and biomes stand
	// on them - so hiding the coast hides its stroke, not its data.
	await page.getByTestId('show-coastline').uncheck();
	await page.waitForFunction(
		() => window.__atlas001Map.getLayoutProperty('coastline-line', 'visibility') === 'none',
		undefined,
		{ timeout: 20_000 }
	);
});

test('draws relief and biomes as vector shapes, each in its own view', async ({ page }) => {
	await generateWorld(page);
	const visible = (layer: string) =>
		page.evaluate(
			(id) => window.__atlas001Map.getLayoutProperty(id, 'visibility') !== 'none',
			layer
		);

	// Elevation is the default view: banded relief over the coastline's land.
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('relief').length > 0,
		undefined,
		{ timeout: 20_000 }
	);
	expect(await visible('relief-land-base')).toBe(true);
	expect(await visible('biome-water')).toBe(false);

	await page.getByTestId('field-layer').selectOption('biomes');
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('biome-map').length > 0,
		undefined,
		{ timeout: 20_000 }
	);
	expect(await visible('biome-water')).toBe(true);
	expect(await visible('relief-land-base')).toBe(false);
	expect(await featureCount(page, 'relief')).toBe(0);
});

test('biomes follow region borders by default, or the climate on request', async ({ page }) => {
	await generateWorld(page);
	await page.getByTestId('field-layer').selectOption('biomes');
	await expect(page.getByTestId('biome-shapes')).toHaveValue('regions');
	const visibility = (layer: string) =>
		page.evaluate((id) => window.__atlas001Map.getLayoutProperty(id, 'visibility'), layer);
	await expect.poll(() => visibility('region-biome')).toBe('visible');
	await expect.poll(() => visibility('biome-land')).toBe('none');
	// Regions are coloured by the biome most of their land is.
	const colours = await page.evaluate(
		() =>
			new Set(
				window.__atlas001Map
					.querySourceFeatures('regions')
					.map((f) => f.properties?.landBiomeColor)
					.filter(Boolean)
			).size
	);
	expect(colours).toBeGreaterThan(1);

	await page.getByTestId('biome-shapes').selectOption('climate');
	await expect.poll(() => visibility('region-biome')).toBe('none');
	await expect.poll(() => visibility('biome-land')).toBe('visible');
});

test('hovering a region outlines it', async ({ page }) => {
	await generateWorld(page);
	await page.getByTestId('show-points').uncheck();
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3);
	await expect
		.poll(() =>
			page.evaluate(() => (window.__atlas001Map.getFilter('region-hover-line') as unknown[])[2])
		)
		.not.toBe('');
});
