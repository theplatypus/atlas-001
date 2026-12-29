import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { hashArtifact } from '../../src/lib/world/pipeline/pipeline.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import {
	closeLayers,
	openLayers,
	openPreferences,
	showRegionsAndPoints,
	openExport
} from './layers.js';
import { openTopic, showParam } from './params.js';

async function openApp(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
}

async function generateWorld(page: Page): Promise<void> {
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await page.waitForFunction(() => window.__atlas001Map.loaded());
}

async function chooseFrench(page: Page): Promise<void> {
	await openPreferences(page);
	await page.getByTestId('language').selectOption('fr');
	await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
	await page.keyboard.press('Escape');
}
const status = (page: Page) => page.getByTestId('status');

/** Drops a pin at a place of the map. */
async function dropPin(page: Page, lng: number, lat: number): Promise<void> {
	const at = await page.evaluate(
		([x, y]) => {
			const rect = window.__atlas001Map.getCanvas().getBoundingClientRect();
			const point = window.__atlas001Map.project([x!, y!]);
			return { x: rect.left + point.x, y: rect.top + point.y };
		},
		[lng, lat]
	);
	await page.mouse.click(at.x, at.y, { button: 'right' });
	await expect(page.getByTestId('place-details')).toBeVisible();
}

test.describe('in a browser that prefers French', () => {
	test.use({ locale: 'fr-FR' });

	test('starts in English, and fetches French only when it is chosen', async ({ page }) => {
		const scripts: Promise<string>[] = [];
		page.on('response', (response) => {
			if (response.url().endsWith('.js')) scripts.push(response.text().catch(() => ''));
		});
		const fetched = async () =>
			(await Promise.all(scripts)).some((text) => text.includes('Pas encore de monde'));
		await openApp(page);
		await page.waitForLoadState('networkidle');
		await expect(page.getByTestId('welcome-generate')).toHaveText('Generate a world');
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		expect(scripts.length).toBeGreaterThan(0);
		expect(await fetched()).toBe(false);

		const languages = page.getByTestId('welcome-language');
		await expect(languages.locator('option')).toHaveText(['🇬🇧 English', '🇫🇷 Français']);
		await languages.selectOption('fr');
		await expect(page.getByTestId('welcome-generate')).toHaveText('Générer un monde');
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
		await expect(status(page)).toHaveText('Pas encore de monde : générez-en un pour commencer.');
		expect(await fetched()).toBe(true);

		// Remembered.
		await page.reload();
		await expect(page.getByTestId('welcome-generate')).toHaveText('Générer un monde');
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
		await expect(page.getByTestId('welcome-language')).toHaveValue('fr');
	});
});

test('changing the language changes every text and nothing else', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await showRegionsAndPoints(page);

	// A distance measured, a region selected and a pin dropped in the west.
	const extent = await page.evaluate(() => {
		const b = window.__atlas001Map.getBounds();
		return { west: b.getWest(), east: b.getEast(), south: b.getSouth(), north: b.getNorth() };
	});
	const x = extent.west + (extent.east - extent.west) * 0.4;
	const y = (extent.south + extent.north) / 2;
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.55);
	const region = await page.getByTestId('region-id').innerText();
	await page.getByTestId('ruler-toggle').click();
	await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.8);
	await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.8);
	await expect(page.getByTestId('ruler-distance')).toHaveText(/^[\d,]+ km$/);
	const distance = await page.getByTestId('ruler-distance').innerText();
	// Last, as its details cover the map below it.
	await dropPin(page, x, y);
	await openLayers(page);
	const details = page.getByTestId('place-details');
	await expect(details).toContainText('Elevation');

	const view = () =>
		page.evaluate(() => {
			const map = window.__atlas001Map;
			return [map.getCenter().toArray(), map.getZoom(), map.getBearing()];
		});
	const before = await view();
	await page.evaluate(() => {
		const seen = ((window as unknown as { __runs: string[] }).__runs = []) as string[];
		new MutationObserver((changes) => {
			for (const { target } of changes) seen.push((target as HTMLElement).dataset.testid ?? '');
		}).observe(document.body, { subtree: true, attributeFilter: ['data-state'] });
	});
	// A click that presses nothing leaves the layers menu open.
	await page.getByTestId('preferences-toggle').evaluate((b) => (b as HTMLElement).click());
	await page.getByTestId('language').selectOption('fr');

	// Outside Svelte: the pin and its details, the map's buttons, the ruler.
	await expect(details).toContainText('Altitude');
	await expect(details).toContainText('Précipitations');
	await expect(details.locator('h4').first()).toHaveText(/^\d+,\d\d°\s[NS] \d+,\d\d°\s[EO]$/);
	await expect(details).not.toContainText(/Elevation|Rainfall|Land|Sea|Uplift|towards|[\d]\.\d/);
	await expect(page.getByTestId('place-pin')).toHaveAttribute('title', /^Glissez/);
	await expect(page.locator('.maplibregl-popup-close-button')).toHaveAttribute(
		'aria-label',
		'Fermer les détails'
	);
	await expect(page.locator('.maplibregl-ctrl-zoom-in')).toHaveAttribute('title', 'Zoomer');
	await expect(page.locator('.maplibregl-ctrl-zoom-out')).toHaveAttribute('aria-label', 'Dézoomer');
	await expect(page.locator('.maplibregl-canvas')).toHaveAttribute('aria-label', 'Carte');
	await expect(page.getByTestId('ruler-toggle')).toHaveAttribute('title', 'Mesurer une distance');
	await expect(page.getByTestId('ruler-distance')).toHaveText(distance.replace(',', ' '));
	// Drawn by Svelte: the menu still open, the panels, the status line.
	await expect(page.getByTestId('layers-menu')).toContainText('Courbes de niveau');
	await expect(page.getByTestId('region-inspector')).toContainText('Régions voisines');
	await expect(page.getByTestId('stage-climate')).toContainText('Climat');
	await expect(page.getByTestId('topic-land')).toContainText('Terres et mers');
	await expect(status(page)).toHaveText(/^\d+ étapes calculées en [\d\s,]+\sms\.$/);

	await expect(page.getByTestId('region-id')).toHaveText(region);
	expect(await view()).toEqual(before);
	expect(await page.evaluate(() => (window as unknown as { __runs: string[] }).__runs)).toEqual([]);

	// And back.
	await page.getByTestId('language').selectOption('en');
	await expect(details).toContainText('Elevation');
	await expect(page.locator('.maplibregl-ctrl-zoom-in')).toHaveAttribute('title', 'Zoom in');
	await expect(page.getByTestId('ruler-distance')).toHaveText(distance);
});

test('numbers are typed as French writes them', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await page.getByTestId('live-update').uncheck();
	await chooseFrench(page);
	const tilt = await showParam(page, 'climate', 'climate', 'axialTilt');
	await expect(tilt).toHaveValue('23,4');
	const climate = page.getByTestId('stage-climate');

	await tilt.fill('abc');
	await tilt.blur();
	await expect(tilt).toHaveValue('23,4');
	await expect(climate).toHaveAttribute('data-state', 'valid');
	await tilt.fill('');
	await tilt.blur();
	await expect(tilt).toHaveValue('23,4');

	await tilt.fill('30,5');
	await tilt.press('Enter');
	await expect(tilt).toHaveValue('30,5');
	await expect(status(page)).toHaveText('Climat : Inclinaison de l’axe = 30,5°');
	await expect(climate).toHaveAttribute('data-state', 'dirty');
	await expect(climate).toContainText('à refaire');

	// A point works too, and the arrow keys step from it.
	await tilt.fill('23.4');
	await tilt.blur();
	await expect(tilt).toHaveValue('23,4');
	await tilt.press('ArrowUp');
	const step = Number(
		await page.getByTestId('param-climate-axialTilt-slider').getAttribute('step')
	);
	await expect(tilt).toHaveValue(String(Number((23.4 + step).toFixed(2))).replace('.', ','));
	await tilt.press('ArrowDown');
	await expect(tilt).toHaveValue('23,4');
});

test('a moved hotspot keeps its id in the French status line', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await page.getByTestId('live-update').uncheck();
	await openLayers(page);
	await page.getByTestId('handles-hotspots').click();
	await closeLayers(page);
	await chooseFrench(page);
	const find = () =>
		page.evaluate(() => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			return map
				.querySourceFeatures('hotspot-handles')
				.map((f) => {
					const at = (f.geometry as GeoJSON.Point).coordinates as [number, number];
					const { x, y } = map.project(at);
					return { id: f.properties!.hotspotId as string, x, y };
				})
				.filter(({ x, y }) => x > 80 && y > 80 && x < rect.width - 80 && y < rect.height - 80)
				.map((p) => ({ ...p, x: p.x + rect.left, y: p.y + rect.top }))[0];
		});
	await expect.poll(find).toBeTruthy();
	const hotspot = (await find())!;
	await page.mouse.move(hotspot.x, hotspot.y);
	await page.mouse.down();
	await page.mouse.move(hotspot.x + 40, hotspot.y + 30, { steps: 5 });
	await page.mouse.up();
	await expect(status(page)).toHaveText(`Déplacement de ${hotspot.id}.`);
	await expect(page.getByTestId('hotspot-id')).toHaveText(hotspot.id);
});

test('a value typed in English may group its thousands', async ({ page }) => {
	await openApp(page);
	const elevation = await showParam(page, 'plates', 'height', 'maxElevation');
	await elevation.fill('5,000');
	await elevation.blur();
	await expect(elevation).toHaveValue('5000');
});

test('parameters are found by French words', async ({ page }) => {
	await openApp(page);
	await chooseFrench(page);
	await page.getByTestId('param-search').fill('precipitations');
	const found = page.getByTestId('param-results');
	await expect(found.getByTestId('param-climate-baseRainfall')).toBeVisible();
	await expect(found).toContainText('Précipitations de base');
	await expect(page.getByTestId('result-topic-climate-baseRainfall')).toHaveText('Climat · Pluie');
});

test('a file that is not a world says so in French', async ({ page }) => {
	await openApp(page);
	await chooseFrench(page);
	const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
	const open = (name: string, buffer: Buffer) =>
		page
			.getByTestId('import-file')
			.setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
	await open('image.png', image);
	await expect(status(page)).toHaveText('Échec de l’import : ce fichier n’est pas un monde');

	const download = page.waitForEvent('download');
	await openExport(page);
	await page.getByTestId('export-recipe').click();
	const recipe = await readFile((await (await download).path())!);
	await open('cut.world', recipe.subarray(0, 40));
	await expect(status(page)).toHaveText(/^Échec de l’import\s: le fichier du monde est endommagé/);
	const later = Buffer.from(recipe);
	later[8] = 9;
	await open('later.world', later);
	await expect(status(page)).toContainText('version plus récente');
	await expect(status(page)).toContainText('format de monde 9');
});

test('the wiki is in French, its diagrams too, and marks the sources that are not', async ({
	page
}) => {
	await openApp(page);
	await chooseFrench(page);
	await openTopic(page, 'climate');
	await page.getByTestId('help-climate-axialTilt').click();
	const wiki = page.getByTestId('wiki-page-climate');
	await expect(wiki).toContainText('Dans le monde réel');
	await expect(page.getByTestId('wiki-untranslated')).toHaveCount(0);
	await expect(page.getByTestId('wiki-nav-land')).toHaveText('Terres et mers');
	const tilt = page.getByTestId('wiki-section-climate-axialTilt');
	await expect(tilt).toHaveText('Inclinaison de l’axe');
	await expect(tilt.locator('+ .facts')).toContainText('par défaut 23,4°');
	const diagram = await wiki
		.locator('.figure img')
		.first()
		.evaluate(async (img) => (await fetch((img as HTMLImageElement).src)).text());
	expect(diagram).toContain('air humide venu de la mer');
	await expect(wiki.locator('a.outside[hreflang="en"]').first()).toBeVisible();
	await expect(wiki.locator('.source-language').first()).toHaveText('(en)');
	// French sources carry no mark.
	await expect(wiki.locator('a.outside[href*="//fr."][hreflang]')).toHaveCount(0);
});

test('the map detail is a preference: kept for new worlds, not for opened ones', async ({
	page
}) => {
	await openApp(page);
	const saved = page.waitForEvent('download');
	await openExport(page);
	await page.getByTestId('export-recipe').click();
	const recipe = await readFile((await (await saved).path())!);

	await openPreferences(page);
	await page.getByTestId('geometry-detail').selectOption('coarse');
	// Choosing it makes no world by itself.
	await expect(page.getByTestId('welcome-generate')).toBeVisible();
	await page.reload();
	await generateWorld(page);
	await openPreferences(page);
	await expect(page.getByTestId('geometry-detail')).toHaveValue('coarse');
	await expect(page.getByTestId('edit-count')).toHaveText('0');

	// One click goes from one menu to the other.
	await page.getByTestId('layers-toggle').click();
	await expect(page.getByTestId('layers-menu')).toBeVisible();
	await expect(page.getByTestId('preferences-menu')).toHaveCount(0);
	await openPreferences(page);
	await expect(page.getByTestId('layers-menu')).toHaveCount(0);

	// The file was made at standard, and stays so.
	await page
		.getByTestId('import-file')
		.setInputFiles({ name: 'a.world', mimeType: 'application/octet-stream', buffer: recipe });
	await expect(page.getByTestId('geometry-detail')).toHaveValue('standard');
	await page.getByTestId('apply-seed').click();
	await openPreferences(page);
	await expect(page.getByTestId('geometry-detail')).toHaveValue('coarse');
});

test('a world is the same file in either language', async ({ page }) => {
	const make = async (french: boolean) => {
		await openApp(page);
		await openPreferences(page);
		await page.getByTestId('language').selectOption(french ? 'fr' : 'en');
		await page.keyboard.press('Escape');
		await page.getByTestId('world-size').selectOption('custom');
		const sizes = page.locator('aside.left');
		await sizes.getByTestId('size-width').fill('40');
		await sizes.getByTestId('size-height').fill('30');
		await generateWorld(page);
		// A parameter with decimals, and a region turned by hand.
		const tilt = await showParam(page, 'climate', 'climate', 'axialTilt');
		await tilt.fill(french ? '30,5' : '30.5');
		await tilt.blur();
		await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
		await showRegionsAndPoints(page);
		await closeLayers(page);
		const box = (await page.getByTestId('map').boundingBox())!;
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		await page.getByTestId('toggle-land').click();
		// The parameter and the region.
		await expect(page.getByTestId('edit-count')).toHaveText('2');
		await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
		await openExport(page);
		await expect(page.getByTestId('export-world')).toBeEnabled();
		const download = page.waitForEvent('download');
		await page.getByTestId('export-world').click();
		const { world } = await worldSerializer.decode(
			await readFile((await (await download).path())!)
		);
		return {
			hashes: Object.fromEntries(
				Object.keys(world.pipeline.artifacts).map((id) => [id, hashArtifact(world, id)])
			),
			params: world.pipeline.stepParams,
			edits: world.edits.map((edit) => ({ ...edit, createdAt: '' }))
		};
	};
	const english = await make(false);
	const french = await make(true);
	expect(english.params.climate!.axialTilt).toBe(30.5);
	expect(Object.keys(english.hashes).length).toBeGreaterThan(10);
	expect(french).toEqual(english);
});
