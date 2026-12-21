import { expect, test, type Page } from '@playwright/test';
import { openLayers } from './layers.js';
import { openTopic, showParam } from './params.js';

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

test('opens one topic at a time, on its own view', async ({ page }) => {
	await generateWorld(page);
	const climate = page.getByTestId('topic-climate');
	const biomes = page.getByTestId('topic-biomes');

	await climate.click();
	await expect(climate).toHaveAttribute('aria-expanded', 'true');
	await openLayers(page);
	await expect(page.getByTestId('map-temperature')).toHaveAttribute('aria-pressed', 'true');

	await biomes.click();
	await expect(biomes).toHaveAttribute('aria-expanded', 'true');
	await expect(climate).toHaveAttribute('aria-expanded', 'false');

	await biomes.click();
	await expect(biomes).toHaveAttribute('aria-expanded', 'false');
	// Clicking the panel closed the layers menu; the view is back to the one from before.
	await openLayers(page);
	await expect(page.getByTestId('map-temperature')).toHaveAttribute('aria-pressed', 'false');
});

test('keeps the rest of a topic behind More', async ({ page }) => {
	await generateWorld(page);
	await openTopic(page, 'terrain');
	await expect(page.getByTestId('param-height-baseRelief')).toBeVisible();
	await expect(page.getByTestId('param-height-noiseScale')).toHaveCount(0);

	const more = page.getByTestId('more-terrain');
	await expect(more).toContainText('More (14)');
	await more.click();
	await expect(page.getByTestId('param-height-noiseScale')).toBeVisible();
	await expect(page.getByTestId('topic-body-terrain')).toContainText('Terrain noise');
});

test('clamps a typed value into the range', async ({ page }) => {
	await generateWorld(page);
	const field = await showParam(page, 'plates', 'height', 'maxElevation');
	await field.fill('50000');
	await field.blur();
	await expect(field).toHaveValue('12000');
	await expect(page.getByTestId('param-height-maxElevation-slider')).toHaveValue('12000');
	await expect(page.getByTestId('reset-height-maxElevation')).toBeVisible();
	await expect(page.getByTestId('topic-plates')).toContainText('1');
});

test('changes the parameter on release, not while dragging', async ({ page }) => {
	await generateWorld(page);
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid');
	await showParam(page, 'plates', 'height', 'maxElevation');
	const slider = page.getByTestId('param-height-maxElevation-slider');
	const field = page.getByTestId('param-height-maxElevation');
	await slider.scrollIntoViewIfNeeded();
	const box = (await slider.boundingBox())!;
	const y = box.y + box.height / 2;

	await page.mouse.move(box.x + box.width * 0.55, y);
	await page.mouse.down();
	for (const f of [0.6, 0.7, 0.8, 0.9]) {
		await page.mouse.move(box.x + box.width * f, y, { steps: 3 });
		// The field follows the slider, but nothing regenerates yet.
		await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid');
	}
	const held = await field.inputValue();
	expect(Number(held)).toBeGreaterThan(7000);
	await page.mouse.up();

	await expect(page.getByTestId('reset-height-maxElevation')).toBeVisible();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid', {
		timeout: 60_000
	});
	await expect(field).toHaveValue(held);
});

test('changes a parameter on the stage that owns it', async ({ page }) => {
	await generateWorld(page);
	await page.getByTestId('live-update').uncheck();
	const relief = await showParam(page, 'volcanoes', 'height', 'hotspotRelief');
	await relief.fill('1000');
	await relief.blur();

	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'dirty');
	await expect(page.getByTestId('stage-hotspots')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-intraplate')).toHaveAttribute('data-state', 'valid');
});

test('shows one long help at a time', async ({ page }) => {
	await generateWorld(page);
	await openTopic(page, 'valleys');
	await page.getByTestId('help-skeleton-glaciation').click();
	await expect(page.getByTestId('help-text-skeleton-glaciation')).toBeVisible();
	await page.getByTestId('help-skeleton-erosion').click();
	await expect(page.getByTestId('help-text-skeleton-erosion')).toBeVisible();
	await expect(page.getByTestId('help-text-skeleton-glaciation')).toHaveCount(0);
});

test('finds scattered parameters by search', async ({ page }) => {
	await generateWorld(page);
	await page.getByTestId('param-search').fill('hotspot');
	const results = page.getByTestId('param-results');
	for (const id of [
		'hotspots-count',
		'intraplate-trackAge',
		'height-hotspotRelief',
		'height-hotspotIslands'
	]) {
		await expect(results.getByTestId(`param-${id}`)).toBeVisible();
		await expect(page.getByTestId(`result-topic-${id}`)).toHaveText('Volcanoes & islands');
	}

	await page.getByTestId('result-topic-hotspots-count').click();
	await expect(page.getByTestId('param-search')).toHaveValue('');
	await expect(page.getByTestId('topic-volcanoes')).toHaveAttribute('aria-expanded', 'true');
});

test('shares Detail between Map drawing and the layers panel', async ({ page }) => {
	await generateWorld(page);
	await openTopic(page, 'drawing');
	await page.getByTestId('topic-geometry-detail').selectOption('coarse');
	await openLayers(page);
	await expect(page.getByTestId('geometry-detail')).toHaveValue('coarse');
	await page.getByTestId('more-drawing').click();
	await expect(page.getByTestId('param-coastline-simplify')).toHaveValue('0.75');
});

test("shows stage states and where a stage's parameters went", async ({ page }) => {
	await generateWorld(page);
	await page.getByTestId('live-update').uncheck();
	const catchment = await showParam(page, 'rivers', 'rivers', 'minCatchment');
	await catchment.fill('8');
	await catchment.blur();
	await expect(page.getByTestId('stage-rivers')).toHaveAttribute('data-state', 'dirty');
	await expect(page.getByTestId('stage-flow')).toHaveAttribute('data-state', 'valid');

	await page.getByTestId('stage-height').click();
	const details = page.getByTestId('stage-details-height');
	for (const label of ['Plates & mountains', 'Volcanoes & islands', 'Terrain texture', 'Quality']) {
		await expect(details).toContainText(label);
	}
	await page.getByTestId('stage-topic-terrain').click();
	await expect(page.getByTestId('topic-terrain')).toHaveAttribute('aria-expanded', 'true');
});
