import { expect, test, type Page } from '@playwright/test';
import { openExport } from './layers.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

/** The world's extent, read from the land and water polygons, which tile it exactly. */
async function worldBounds(page: Page) {
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('coastline').length > 0
	);
	return page.evaluate(() => {
		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		for (const f of window.__atlas001Map.querySourceFeatures('coastline')) {
			const g = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon;
			if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') continue;
			const points = (g.type === 'Polygon' ? g.coordinates.flat() : g.coordinates.flat(2)) as [
				number,
				number
			][];
			for (const [x, y] of points) {
				minX = Math.min(minX, x);
				maxX = Math.max(maxX, x);
				minY = Math.min(minY, y);
				maxY = Math.max(maxY, y);
			}
		}
		return { minX, maxX, minY, maxY };
	});
}

async function waitGenerated(page: Page) {
	await expect(page.getByTestId('stage-coastline')).toHaveAttribute('data-state', 'valid');
}

/** The World panel, whose size control is the one the welcome card mirrors. */
const panel = (page: Page) => page.locator('aside.left');

async function openApp(page: Page) {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
}

test('a world generated at a custom size from the World panel', async ({ page }) => {
	await openApp(page);
	await page.getByTestId('world-size').selectOption('custom');
	await panel(page).getByTestId('size-width').fill('90');
	await panel(page).getByTestId('size-height').fill('30');
	await panel(page).getByTestId('size-lat').fill('10');
	await panel(page).getByTestId('size-lon').fill('20');
	await expect(panel(page).getByTestId('size-footprint')).toHaveText(
		'90 × 30°, 5°S–25°N, 25°W–65°E'
	);
	await page.getByTestId('apply-seed').click();
	await waitGenerated(page);
	const b = await worldBounds(page);
	expect(b.minX).toBeCloseTo(-25, 0);
	expect(b.maxX).toBeCloseTo(65, 0);
	expect(b.minY).toBeCloseTo(-5, 0);
	expect(b.maxY).toBeCloseTo(25, 0);
});

test('a custom size from the welcome card is the World panel size too', async ({ page }) => {
	await openApp(page);
	await page.getByTestId('welcome-size').selectOption('custom');
	await page.getByTestId('welcome').getByTestId('size-width').fill('40');
	await page.getByTestId('welcome').getByTestId('size-height').fill('20');
	await page.getByTestId('welcome-generate').click();
	await waitGenerated(page);
	const b = await worldBounds(page);
	expect(b.maxX - b.minX).toBeCloseTo(40, 0);
	expect(b.maxY - b.minY).toBeCloseTo(20, 0);
	await expect(page.getByTestId('world-size')).toHaveValue('custom');
	await expect(panel(page).getByTestId('size-width')).toHaveValue('40');
	await expect(panel(page).getByTestId('size-height')).toHaveValue('20');
});

test('Custom starts from the previous size, and shows the limits it applies', async ({ page }) => {
	await openApp(page);
	await page.getByTestId('world-size').selectOption('continent');
	await page.getByTestId('world-size').selectOption('custom');
	await expect(panel(page).getByTestId('size-width')).toHaveValue('120');
	await expect(panel(page).getByTestId('size-height')).toHaveValue('80');
	await expect(panel(page).getByTestId('size-lat')).toHaveValue('30');
	await expect(panel(page).getByTestId('size-lon')).toHaveValue('0');
	await panel(page).getByTestId('size-height').fill('40');
	await panel(page).getByTestId('size-lat').fill('80');
	await expect(panel(page).getByTestId('size-footprint')).toContainText('45°N–85°N');
});

test('an imported world of a custom size shows that size', async ({ page }) => {
	await openApp(page);
	await page.getByTestId('world-size').selectOption('custom');
	await panel(page).getByTestId('size-width').fill('50');
	await panel(page).getByTestId('size-height').fill('25');
	await page.getByTestId('apply-seed').click();
	await waitGenerated(page);
	const downloadPromise = page.waitForEvent('download');
	await openExport(page);
	await page.getByTestId('export-world').click();
	const exportPath = (await (await downloadPromise).path())!;

	await openApp(page);
	await expect(page.getByTestId('world-size')).toHaveValue('region');
	await page.getByTestId('import-file').setInputFiles(exportPath);
	await expect(page.getByTestId('status')).toContainText('Loaded world');
	await expect(page.getByTestId('world-size')).toHaveValue('custom');
	await expect(panel(page).getByTestId('size-width')).toHaveValue('50');
	await expect(panel(page).getByTestId('size-height')).toHaveValue('25');
});
