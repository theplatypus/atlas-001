import { expect, test, type Page } from '@playwright/test';
import { openLayers, closeLayers } from './layers.js';

interface Hooks {
	__atlas001Detail: () =>
		| {
				thresholdZoom: number;
				extent: { minX: number; minY: number; maxX: number; maxY: number };
				elevation(x: number, y: number, level: number): number;
		  }
		| undefined;
	__atlas001TileTimings: () => { kind: string }[];
}
declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

/** Requests to any origin but the app's, and console errors, from the page's start. */
function watch(page: Page) {
	const app = new URL(test.info().project.use.baseURL!).origin;
	const foreign: string[] = [];
	const glyphs: string[] = [];
	const errors: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname.includes('/glyphs/')) glyphs.push(request.url());
		if (url.protocol.startsWith('http') && url.origin !== app) {
			foreign.push(request.url());
		}
	});
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	page.on('pageerror', (error) => errors.push(error.message));
	return { foreign, glyphs, errors };
}

async function generate(page: Page, size?: string): Promise<void> {
	await page.setViewportSize({ width: 1200, height: 800 });
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	if (size) await page.getByTestId('world-size').selectOption(size);
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await page.waitForFunction(() => Boolean((window as unknown as Hooks).__atlas001Detail()));
}

/** Waits for the camera to stop and every tile in view to load and draw. */
async function settle(page: Page): Promise<void> {
	await page.waitForFunction(
		() => !window.__atlas001Map.isMoving() && window.__atlas001Map.areTilesLoaded()
	);
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				const map = window.__atlas001Map;
				map.once('idle', () => resolve());
				map.triggerRepaint();
			})
	);
}

/** The world's highest point, from its stored relief: mountains carry many contours. */
const summit = (page: Page) =>
	page.evaluate(() => {
		const detail = (window as unknown as Hooks).__atlas001Detail()!;
		const { minX, minY, maxX, maxY } = detail.extent;
		let best = { x: 0, y: 0, e: -Infinity };
		for (let r = 1; r < 60; r++) {
			for (let c = 1; c < 90; c++) {
				const x = minX + ((maxX - minX) * c) / 90;
				const y = minY + ((maxY - minY) * r) / 60;
				const e = detail.elevation(x, y, 0);
				if (e > best.e) best = { x, y, e };
			}
		}
		return [best.x, best.y] as [number, number];
	});

async function jump(page: Page, center: [number, number], zoom: number): Promise<void> {
	await page.evaluate(([c, z]) => void window.__atlas001Map.jumpTo({ center: c, zoom: z }), [
		center,
		zoom
	] as const);
	await settle(page);
}

const threshold = (page: Page) =>
	page.evaluate(() => (window as unknown as Hooks).__atlas001Detail()!.thresholdZoom);

/** Labels drawn on the map by a layer: their text, height and kind. */
const labels = (page: Page, layer: string) =>
	page.evaluate(
		(id) =>
			window.__atlas001Map.queryRenderedFeatures({ layers: [id] }).map((f) => ({
				text: String(f.properties.height),
				height: f.properties.height as number,
				level: f.properties.level as number,
				kind: f.properties.kind as string
			})),
		layer
	);

/** Every label reads an index level's height (every fourth 250 m line), digits only. */
function expectIndexHeights(found: Awaited<ReturnType<typeof labels>>): void {
	expect(found.length).toBeGreaterThan(0);
	for (const label of found) {
		expect(label.text).toMatch(/^\d+$/);
		expect(label.height).toBe(Math.abs(label.level));
		expect(label.height % 1000).toBe(0);
		expect(label.kind).toBe(label.level > 0 ? 'elevation' : 'depth');
	}
}

test('index contours show their height at far and close zoom, in fonts from the app', async ({
	page
}) => {
	const seen = watch(page);
	await generate(page);
	await openLayers(page);
	await expect(page.getByTestId('show-contours')).toBeChecked();
	await expect(page.getByTestId('contour-labels')).toBeChecked();
	await closeLayers(page);
	const top = await summit(page);
	const z = await threshold(page);

	await jump(page, top, z - 1);
	await expect.poll(async () => (await labels(page, 'contour-label')).length).toBeGreaterThan(0);
	expectIndexHeights(await labels(page, 'contour-label'));

	await jump(page, top, z + 2);
	await expect
		.poll(async () => (await labels(page, 'contour-label-detail')).length)
		.toBeGreaterThan(0);
	expectIndexHeights(await labels(page, 'contour-label-detail'));

	// Depths too, as positive numbers, wherever a sea contour is labelled.
	await jump(page, top, 3);
	for (const label of await labels(page, 'contour-label')) expect(label.height).toBeGreaterThan(0);

	expect(seen.glyphs.length).toBeGreaterThan(0);
	for (const url of seen.glyphs) {
		expect(url.startsWith(new URL(page.url()).origin)).toBe(true);
		expect(decodeURIComponent(url)).toContain('/glyphs/Noto Sans Regular/0-255.pbf');
	}
	expect(seen.foreign).toEqual([]);
	expect(seen.errors).toEqual([]);
});

test('turning heights off hides the labels and retraces nothing', async ({ page }) => {
	await generate(page);
	const top = await summit(page);
	const z = await threshold(page);
	await jump(page, top, z + 1);
	await expect
		.poll(async () => (await labels(page, 'contour-label-detail')).length)
		.toBeGreaterThan(0);

	const built = () =>
		page.evaluate(
			() =>
				(window as unknown as Hooks).__atlas001TileTimings().filter((t) => t.kind === 'vector')
					.length
		);
	const lines = () =>
		page.evaluate(
			() => window.__atlas001Map.queryRenderedFeatures({ layers: ['contour-line-detail'] }).length
		);
	await page.evaluate(() => {
		const w = window as unknown as { __retraced: number };
		w.__retraced = 0;
		const source = window.__atlas001Map.getSource('contours') as unknown as {
			setData: (data: unknown) => void;
		};
		const setData = source.setData.bind(source);
		source.setData = (data) => {
			w.__retraced++;
			setData(data);
		};
	});
	const builtBefore = await built();
	const linesBefore = await lines();

	await openLayers(page);
	await page.getByTestId('contour-labels').uncheck();
	await settle(page);
	expect(await labels(page, 'contour-label-detail')).toHaveLength(0);
	expect(await labels(page, 'contour-label')).toHaveLength(0);
	expect(await lines()).toBe(linesBefore);

	await page.getByTestId('contour-labels').check();
	await settle(page);
	await expect
		.poll(async () => (await labels(page, 'contour-label-detail')).length)
		.toBeGreaterThan(0);
	expect(await built()).toBe(builtBefore);
	expect(await page.evaluate(() => (window as unknown as { __retraced: number }).__retraced)).toBe(
		0
	);
});

test('"Contour heights" is offered beside the contour style, only with contours', async ({
	page
}) => {
	await generate(page);
	await openLayers(page);
	const style = await page.getByTestId('contour-style').boundingBox();
	const heights = await page.getByTestId('contour-labels').boundingBox();
	expect(style && heights).toBeTruthy();
	expect(heights!.y).toBeGreaterThan(style!.y);
	expect(heights!.y - style!.y).toBeLessThan(80);

	await page.getByTestId('show-contours').uncheck();
	await expect(page.getByTestId('contour-labels')).toHaveCount(0);
	expect(
		await page.evaluate(() => window.__atlas001Map.getLayoutProperty('contour-label', 'visibility'))
	).toBe('none');
	await page.getByTestId('show-contours').check();
	await expect(page.getByTestId('contour-labels')).toBeChecked();
});

test('labels show in both styles', async ({ page }) => {
	const seen = watch(page);
	await generate(page, 'planet');
	const top = await summit(page);
	const z = await threshold(page);
	await jump(page, top, z - 1);
	await expect.poll(async () => (await labels(page, 'contour-label')).length).toBeGreaterThan(0);
	const plain = new Set((await labels(page, 'contour-label')).map((l) => l.level));

	await openLayers(page);
	await page.getByTestId('contour-style').selectOption('illuminated');
	await closeLayers(page);
	await settle(page);
	const illuminated = await labels(page, 'contour-label');
	expectIndexHeights(illuminated);
	// The same index lines carry them: labels may be placed a little
	// differently, but on the same levels.
	expect([...new Set(illuminated.map((l) => l.level))].every((l) => plain.has(l))).toBe(true);

	expect(seen.foreign).toEqual([]);
	expect(seen.errors).toEqual([]);
});

test('labels show on the globe and in 3D relief', async ({ page }) => {
	const seen = watch(page);
	await generate(page, 'planet');
	const top = await summit(page);
	const z = await threshold(page);

	// A planet opens on the globe.
	await openLayers(page);
	await expect(page.getByTestId('projection-globe')).toHaveAttribute('aria-pressed', 'true');
	await closeLayers(page);
	await jump(page, top, z - 1);
	await expect.poll(async () => (await labels(page, 'contour-label')).length).toBeGreaterThan(0);
	expectIndexHeights(await labels(page, 'contour-label'));

	await openLayers(page);
	await page.getByTestId('terrain-3d').setChecked(true);
	await closeLayers(page);
	await settle(page);
	await jump(page, top, z + 1);
	await expect
		.poll(async () => (await labels(page, 'contour-label-detail')).length)
		.toBeGreaterThan(0);
	expectIndexHeights(await labels(page, 'contour-label-detail'));

	expect(seen.foreign).toEqual([]);
	expect(seen.errors).toEqual([]);
});
