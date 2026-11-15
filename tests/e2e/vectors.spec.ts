import { expect, test, type Page } from '@playwright/test';
import { openLayers, chooseMap, closeLayers, showRegionsAndPoints } from './layers.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

async function generateWorld(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['landMask', 'height', 'coastline', 'relief', 'biomeMap']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
	// The default view hides region borders and handles; these tests use them.
	await showRegionsAndPoints(page);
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
	await openLayers(page);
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

test('the default view: contours on, no region borders, no handles', async ({ page }) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-relief')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});
	await openLayers(page);
	await expect(page.getByTestId('show-contours')).toBeChecked();
	await expect(page.getByTestId('show-regions')).not.toBeChecked();
	await expect(page.getByTestId('handles-none')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByTestId('tint-plain')).toHaveAttribute('aria-pressed', 'true');
	const visible = (layer: string) =>
		page.evaluate((id) => window.__atlas001Map.getLayoutProperty(id, 'visibility'), layer);
	expect(await visible('region-line')).toBe('none');
	expect(await visible('control-points')).toBe('none');
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('contours').length > 0,
		undefined,
		{ timeout: 20_000 }
	);
});

test('contour lines and the coast can be hidden', async ({ page }) => {
	await generateWorld(page);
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

	// Contours are a view, not a stage: changing their interval redraws them
	// at once, without running anything.
	const levels = () =>
		page.evaluate(
			() =>
				new Set(
					window.__atlas001Map.querySourceFeatures('contours').map((f) => f.properties?.level)
				).size
		);
	const at250 = await levels();
	const status = await page.getByTestId('status').innerText();
	await openLayers(page);
	await page.getByTestId('contour-interval').selectOption('100');
	await expect.poll(levels).toBeGreaterThan(at250);
	// The same interval at sea as on land.
	const depths = await page.evaluate(() =>
		window.__atlas001Map
			.querySourceFeatures('contours')
			.filter((f) => f.properties?.kind === 'depth')
			.map((f) => f.properties?.level as number)
	);
	expect(depths.length).toBeGreaterThan(0);
	expect(depths.some((d) => d % 1000 !== 0)).toBe(true);
	for (const d of depths) expect(Math.abs(d % 100)).toBe(0);
	expect(await page.getByTestId('status').innerText()).toBe(status);
	await openLayers(page);
	await page.getByTestId('show-contours').uncheck();
	await closeLayers(page);
	await expect.poll(() => featureCount(page, 'contours')).toBe(0);

	// The land and water stay in the source - vector relief and biomes stand
	// on them - so hiding the coast hides its stroke, not its data.
	await openLayers(page);
	await page.getByTestId('show-coastline').uncheck();
	await closeLayers(page);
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

	await chooseMap(page, 'biomes');
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('biome-map').length > 0,
		undefined,
		{ timeout: 20_000 }
	);
	expect(await visible('biome-water')).toBe(true);
	expect(await visible('relief-land-base')).toBe(false);
	expect(await featureCount(page, 'relief')).toBe(0);
});

test('biomes follow the climate by default, or the regions when the stage says so', async ({
	page
}) => {
	await generateWorld(page);
	await chooseMap(page, 'biomes');
	const visibility = (layer: string) =>
		page.evaluate((id) => window.__atlas001Map.getLayoutProperty(id, 'visibility'), layer);
	await expect.poll(() => visibility('biome-land')).toBe('visible');
	await expect.poll(() => visibility('region-biome')).toBe('none');
	await expect(page.getByTestId('biome-borders-note')).toContainText('cell by cell');

	const header = page.getByTestId('stage-biomes');
	if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
	await page.getByTestId('param-biomes-shapes').selectOption('regions');
	await expect(page.getByTestId('stage-biomes')).toHaveAttribute('data-state', 'valid', {
		timeout: 20_000
	});
	await expect.poll(() => visibility('region-biome')).toBe('visible');
	await expect.poll(() => visibility('biome-land')).toBe('none');
	// The pipeline panel is outside the menu, so using it closed the menu.
	await openLayers(page);
	await expect(page.getByTestId('biome-borders-note')).toContainText('region borders');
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
});

test('sea ice can be drawn over any map', async ({ page }) => {
	await generateWorld(page);
	await chooseMap(page, 'temperature');
	const visibility = (layer: string) =>
		page.evaluate((id) => window.__atlas001Map.getLayoutProperty(id, 'visibility'), layer);
	await expect(page.getByTestId('show-sea-ice')).toBeChecked();
	expect(await visibility('sea-ice')).not.toBe('none');
	const order = await page.evaluate(() =>
		window.__atlas001Map.getStyle().layers.map((l) => l.id)
	);
	// Over the field raster and the region tint, under the borders.
	expect(order.indexOf('sea-ice')).toBeGreaterThan(order.indexOf('elevation-raster'));
	expect(order.indexOf('sea-ice')).toBeGreaterThan(order.indexOf('region-fill'));
	expect(order.indexOf('sea-ice')).toBeLessThan(order.indexOf('region-line'));
	await page.getByTestId('show-sea-ice').uncheck();
	await closeLayers(page);
	await chooseMap(page, 'biomes');
	await expect.poll(() => visibility('biome-ice')).toBe('none');
});

test('hovering a region outlines it', async ({ page }) => {
	await generateWorld(page);
	await openLayers(page);
	await page.getByTestId('handles-none').click();
	await closeLayers(page);
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 3);
	await expect
		.poll(() =>
			page.evaluate(() => (window.__atlas001Map.getFilter('region-hover-line') as unknown[])[2])
		)
		.not.toBe('');
});
