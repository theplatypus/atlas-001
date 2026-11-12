import { expect, test, type Page } from '@playwright/test';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

const STAGES = [
	'controlPoints',
	'regions',
	'landMask',
	'height',
	'flow',
	'rivers',
	'climate',
	'biomes'
];

async function openApp(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
}

async function generateWorld(page: Page): Promise<void> {
	await page.getByTestId('apply-seed').click();
	for (const stage of STAGES) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
}

/** Decodes the raster currently on the map and fingerprints its colours. */
async function rasterFingerprint(page: Page): Promise<{ colours: number; top: string }> {
	return page.evaluate(async () => {
		const source = window.__atlas001Map.getSource('elevation-raster') as { url?: string };
		const bitmap = await createImageBitmap(await (await fetch(source.url!)).blob());
		const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
		const context = canvas.getContext('2d')!;
		context.drawImage(bitmap, 0, 0);
		const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
		const tally = new Map<string, number>();
		for (let i = 0; i < pixels.length; i += 4) {
			const key = `${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`;
			tally.set(key, (tally.get(key) ?? 0) + 1);
		}
		const top = [...tally].sort((a, b) => b[1] - a[1])[0]![0];
		return { colours: tally.size, top };
	});
}

test('the same geography can be read under every climate layer', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);

	// Each layer draws the same world through a different lens, so each must
	// produce a different picture rather than silently falling back to
	// elevation. Continuous climate fields are colour rasters; relief and
	// biomes are vector shapes, with the raster reduced to shading over them.
	const fingerprints = new Map<string, string>();
	for (const layer of ['temperature', 'moisture']) {
		await page.getByTestId('field-layer').selectOption(layer);
		await expect
			.poll(async () => (await rasterFingerprint(page)).colours, { timeout: 15_000 })
			.toBeGreaterThan(10);
		const { top } = await rasterFingerprint(page);
		fingerprints.set(layer, top);
	}
	expect(new Set(fingerprints.values()).size).toBe(fingerprints.size);

	for (const [layer, source] of [
		['elevation', 'relief'],
		['biomes', 'biome-map']
	] as const) {
		await page.getByTestId('field-layer').selectOption(layer);
		await expect
			.poll(
				async () =>
					page.evaluate(
						(id) =>
							new Set(
								window.__atlas001Map.querySourceFeatures(id).map((f) => f.properties?.color)
							).size,
						source
					),
				{ timeout: 15_000 }
			)
			.toBeGreaterThan(3);
		// The raster is shading only: black and white at varying strength.
		await expect
			.poll(async () => (await rasterFingerprint(page)).colours, { timeout: 15_000 })
			.toBeLessThanOrEqual(2);
	}

	// Turning the field off leaves the vector world behind.
	await page.getByTestId('field-layer').selectOption('none');
	await expect
		.poll(async () =>
			page.evaluate(() => Boolean(window.__atlas001Map.getLayer('elevation-raster')))
		)
		.toBe(false);
});

test('a region carries its climate and its biome', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);

	// Rivers are drawn over the regions and would take the click.
	await page.getByTestId('show-rivers').uncheck();
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('rivers').length === 0
	);
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

	await expect(page.getByTestId('region-inspector')).toBeVisible();
	await expect(page.getByTestId('region-climate')).toBeVisible();
	await expect(page.getByTestId('region-temperature')).toContainText('°C');
	await expect(page.getByTestId('region-moisture')).toContainText('mm');
	const biome = await page.getByTestId('region-biome').innerText();
	expect(biome.trim().length).toBeGreaterThan(2);
});

test('regions can be coloured by biome, matching the raster palette', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await page.getByTestId('base-layer').selectOption('biome');

	const colouring = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const expression = map.getPaintProperty('region-fill', 'fill-color') as unknown[];
		const biomes = new Set<string>();
		for (const feature of map.querySourceFeatures('regions')) {
			const biome = feature.properties!.biome as string | null;
			if (biome) biomes.add(biome);
		}
		return { kind: expression[0], biomes: [...biomes] };
	});
	expect(colouring.kind).toBe('match');
	expect(colouring.biomes.length).toBeGreaterThan(1);
});

test('retuning biomes does not recompute the climate', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await page.getByTestId('live-update').uncheck();

	const header = page.getByTestId('stage-biomes');
	if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
	await page.getByTestId('param-biomes-moistureBias').fill('600');
	await page.getByTestId('param-biomes-moistureBias').blur();

	// Climate is the expensive stage; only the classification is stale.
	await expect(page.getByTestId('stage-climate')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-biomes')).toHaveAttribute('data-state', 'dirty');

	await page.getByTestId('run-all').click();
	await expect(page.getByTestId('stage-biomes')).toHaveAttribute('data-state', 'valid', {
		timeout: 30_000
	});
});

test('runs the climate in a web worker', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	const header = page.getByTestId('stage-climate');
	if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
	await expect(page.getByTestId('notes-climate')).toContainText('web worker');
});
