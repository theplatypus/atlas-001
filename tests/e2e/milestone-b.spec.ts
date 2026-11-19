import { expect, test, type Page } from '@playwright/test';
import { openLayers, chooseMap, closeLayers, showRegionsAndPoints } from './layers.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

async function openApp(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
}

/** Generates a full world and waits for every stage to settle. */
async function generateWorld(page: Page): Promise<void> {
	await page.getByTestId('apply-seed').click();
	for (const stage of ['controlPoints', 'regions', 'landMask', 'height']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 30_000
		});
	}
	// The default view hides region borders and handles; these tests use them.
	await showRegionsAndPoints(page);
}

async function openStage(page: Page, stage: string): Promise<void> {
	const header = page.getByTestId(`stage-${stage}`);
	if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
}

test('generates a physical world: land mask, elevation field and raster', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);

	// The relief map is drawn from relief tiles, under the vector regions.
	const layers = await page.evaluate(() =>
		window.__atlas001Map.getStyle().layers.map((layer) => layer.id)
	);
	expect(layers).toContain('relief-raster');
	expect(layers.indexOf('relief-raster')).toBeLessThan(layers.indexOf('region-fill'));

	// Other field maps are a raster image of the field, under the regions too.
	await chooseMap(page, 'temperature');
	await page.waitForFunction(() => Boolean(window.__atlas001Map.getLayer('elevation-raster')));
	const fieldLayers = await page.evaluate(() =>
		window.__atlas001Map.getStyle().layers.map((layer) => layer.id)
	);
	expect(fieldLayers.indexOf('elevation-raster')).toBeLessThan(fieldLayers.indexOf('region-fill'));

	// It carries a decodable image, not a placeholder.
	const raster = await page.evaluate(async () => {
		const source = window.__atlas001Map.getSource('elevation-raster') as {
			url?: string;
		};
		const response = await fetch(source.url!);
		const bitmap = await createImageBitmap(await response.blob());
		return { width: bitmap.width, height: bitmap.height };
	});
	expect(raster.width).toBeGreaterThan(64);
	expect(raster.height).toBeGreaterThan(64);

	// Regions carry a land flag, and the world has both land and ocean.
	const split = await page.evaluate(() => {
		const features = window.__atlas001Map.querySourceFeatures('regions');
		const byId = new Map<string, unknown>();
		for (const feature of features)
			byId.set(feature.properties!.regionId as string, feature.properties!.land);
		let land = 0;
		let ocean = 0;
		for (const value of byId.values()) {
			if (value === true) land += 1;
			else if (value === false) ocean += 1;
		}
		return { land, ocean };
	});
	expect(split.land).toBeGreaterThan(0);
	expect(split.ocean).toBeGreaterThan(0);
});

test('runs the elevation field in a web worker', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await openStage(page, 'height');
	// Phase 6: the expensive per-cell work must not be on the UI thread.
	await expect(page.getByTestId('notes-height')).toContainText('web worker');
});

test('exposes elevation statistics on a selected region', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);

	// Rivers sit on top of the regions and take the click, so hide them - and
	// wait for them to leave the tiles - to make this unambiguous.
	await openLayers(page);
	await page.getByTestId('show-rivers').uncheck();
	await closeLayers(page);
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('rivers').length === 0
	);
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await expect(page.getByTestId('region-inspector')).toBeVisible();
	await expect(page.getByTestId('region-elevation')).toBeVisible();
	await expect(page.getByTestId('region-elevation-mean')).toContainText('m');
});

test('a terrain parameter change recomputes only what depends on it', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	// Manual mode so the dirty states are observable.
	await page.getByTestId('live-update').uncheck();

	await openStage(page, 'height');
	await page.getByTestId('param-height-ridgeWeight').fill('0.1');
	await page.getByTestId('param-height-ridgeWeight').blur();

	// Upstream stays valid; only the elevation is stale.
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-landMask')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'dirty');

	await page.getByTestId('run-all').click();
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid', {
		timeout: 30_000
	});
});

test('a sea level change dirties the land mask and everything below it', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await page.getByTestId('live-update').uncheck();

	await openStage(page, 'landMask');
	await page.getByTestId('param-landMask-seaLevel').fill('0.7');
	await page.getByTestId('param-landMask-seaLevel').blur();

	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-landMask')).toHaveAttribute('data-state', 'dirty');
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'dirty');

	const landBefore = await countLand(page);
	await page.getByTestId('run-all').click();
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid', {
		timeout: 30_000
	});
	// A higher sea level drowns land, never creates it.
	expect(await countLand(page)).toBeLessThanOrEqual(landBefore);
});

test('a manual land override survives regeneration', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);

	// Select an ocean region by clicking until one is found.
	const box = (await page.getByTestId('map').boundingBox())!;
	const regionId = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const ocean = map
			.querySourceFeatures('regions')
			.find((feature) => feature.properties!.land === false);
		return ocean?.properties!.regionId as string;
	});
	expect(regionId).toBeTruthy();

	// Click its centroid on screen.
	await page.evaluate((id) => {
		const map = window.__atlas001Map;
		const feature = map.querySourceFeatures('regions').find((f) => f.properties!.regionId === id)!;
		const ring = (feature.geometry as GeoJSON.Polygon).coordinates[0]!;
		let x = 0;
		let y = 0;
		for (const position of ring) {
			x += position[0]!;
			y += position[1]!;
		}
		const point = map.project([x / ring.length, y / ring.length]);
		const canvas = map.getCanvas();
		const rect = canvas.getBoundingClientRect();
		// Click only: a mousedown/mouseup pair on the canvas can start a control
		// point drag and record an unrelated edit.
		canvas.dispatchEvent(
			new MouseEvent('click', {
				bubbles: true,
				clientX: rect.left + point.x,
				clientY: rect.top + point.y
			})
		);
	}, regionId);

	await expect(page.getByTestId('region-inspector')).toBeVisible();
	await expect(page.getByTestId('region-id')).toHaveText(regionId);
	await page.getByTestId('toggle-land').click();
	await expect(page.getByTestId('edit-count')).toHaveText('1');
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid', {
		timeout: 30_000
	});

	// Regenerating the land mask replays the override instead of losing it.
	await openStage(page, 'landMask');
	await page.getByTestId('run-landMask').click();
	await expect(page.getByTestId('stage-landMask')).toHaveAttribute('data-state', 'valid');

	const land = await page.evaluate((id) => {
		const feature = window.__atlas001Map
			.querySourceFeatures('regions')
			.find((f) => f.properties!.regionId === id);
		return feature?.properties!.land;
	}, regionId);
	expect(land).toBe(true);
	void box;
});

async function countLand(page: Page): Promise<number> {
	return page.evaluate(() => {
		const byId = new Map<string, unknown>();
		for (const feature of window.__atlas001Map.querySourceFeatures('regions')) {
			byId.set(feature.properties!.regionId as string, feature.properties!.land);
		}
		let land = 0;
		for (const value of byId.values()) if (value === true) land += 1;
		return land;
	});
}
