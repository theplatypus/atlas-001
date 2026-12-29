import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { readPng16 } from '../unit/helpers/readPng16.js';
import { chooseMap, closeLayers, openExport, openLayers, showRegionsAndPoints } from './layers.js';

interface Hooks {
	__atlas001Map: import('maplibre-gl').Map;
	__atlas001Caps: () => boolean | undefined;
	__atlas001Detail: () => import('../../src/lib/world/detail/index.js').WorldDetail;
	__atlas001ImageLimit?: number;
}

async function openWorld(page: Page, size = 'region'): Promise<void> {
	await page.setViewportSize({ width: 1200, height: 800 });
	await page.goto('/');
	await page.waitForFunction(() => Boolean((window as unknown as Hooks).__atlas001Map));
	await page.getByTestId('world-size').selectOption(size);
	await page.getByTestId('seed-input').fill('bench-2');
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('apply-seed')).toBeEnabled();
	await settle(page);
}

async function settle(page: Page): Promise<void> {
	await page.waitForFunction(() => {
		const { __atlas001Map: map, __atlas001Caps: caps } = window as unknown as Hooks;
		return !map.isMoving() && map.areTilesLoaded() && caps() === true;
	});
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				const map = (window as unknown as Hooks).__atlas001Map;
				map.once('idle', () => resolve());
				map.triggerRepaint();
			})
	);
}

interface Picture {
	width: number;
	height: number;
	png: string;
}

async function saveImage(page: Page, scale: number): Promise<Picture> {
	await openExport(page);
	await page.getByTestId('image-scale').selectOption(String(scale));
	const download = page.waitForEvent('download');
	await page.getByTestId('export-image').click();
	const file = await readFile((await (await download).path())!);
	await expect(page.getByTestId('export-job')).toBeHidden();
	return {
		width: file.readUInt32BE(16),
		height: file.readUInt32BE(20),
		png: file.toString('base64')
	};
}

/** What the map's canvas shows. */
const onScreen = (page: Page): Promise<Picture> =>
	page.evaluate(
		() =>
			new Promise<Picture>((resolve) => {
				const map = (window as unknown as Hooks).__atlas001Map;
				map.once('render', () => {
					const { width, height } = map.getCanvas();
					const png = map.getCanvas().toDataURL('image/png').split(',')[1]!;
					resolve({ width, height, png });
				});
				map.triggerRepaint();
			})
	);

/** Two pictures laid over each other at the first one's size: their mean difference, and the share that differs clearly. */
const compare = (page: Page, a: Picture, b: Picture): Promise<{ mean: number; share: number }> =>
	page.evaluate(
		async ([a, b]) => {
			const read = async ({ png }: Picture) => {
				const image = new Image();
				image.src = `data:image/png;base64,${png}`;
				await image.decode();
				const canvas = new OffscreenCanvas(a!.width, a!.height);
				const context = canvas.getContext('2d')!;
				context.imageSmoothingQuality = 'high';
				context.drawImage(image, 0, 0, a!.width, a!.height);
				return context.getImageData(0, 0, a!.width, a!.height).data;
			};
			const [p, q] = [await read(a!), await read(b!)];
			let sum = 0;
			let clear = 0;
			for (let i = 0; i < p.length; i += 4) {
				const d = Math.max(...[0, 1, 2].map((k) => Math.abs(p[i + k]! - q[i + k]!)));
				sum += d;
				if (d > 48) clear++;
			}
			return { mean: sum / (p.length / 4), share: clear / (p.length / 4) };
		},
		[a, b]
	);

/** What an export must leave as it was. */
const stateOf = (page: Page) =>
	page.evaluate(() => {
		const map = (window as unknown as Hooks).__atlas001Map;
		const limits = map as unknown as { _maxCanvasSize: number[] };
		return {
			camera: [map.getZoom(), map.getPitch(), map.getBearing(), ...map.getCenter().toArray()].map(
				(value) => Number(value.toFixed(6))
			),
			canvas: [map.getCanvas().width, map.getCanvas().height],
			ratio: map.getPixelRatio(),
			limits: [...limits._maxCanvasSize],
			shown: map
				.getStyle()
				.layers.map((l) => [l.id, map.getLayoutProperty(l.id, 'visibility') ?? 'visible']),
			relief: (map.getSource('relief-tiles') as unknown as { tiles: string[] }).tiles
		};
	});

test('the image is the flat map, without what edits it', async ({ page }) => {
	await openWorld(page);
	await showRegionsAndPoints(page);
	await openLayers(page);
	await page.getByTestId('handles-none').click();
	await closeLayers(page);
	await settle(page);
	const plain = await onScreen(page);
	const before = await stateOf(page);
	const once = await saveImage(page, 1);
	expect([once.width, once.height]).toEqual(before.canvas);
	expect((await compare(page, plain, once)).mean).toBeLessThan(0.5);
	expect(await stateOf(page)).toEqual(before);

	// Handles, a selected region, a pin and the ruler.
	await showRegionsAndPoints(page);
	const box = (await page.getByTestId('map').boundingBox())!;
	const middle = [box.x + box.width / 2, box.y + box.height / 2] as const;
	await page.mouse.click(middle[0] + 40, middle[1] + 25);
	await page.mouse.click(middle[0] - 60, middle[1], { button: 'right' });
	await expect(page.getByTestId('place-pin')).toBeVisible();
	await page.getByTestId('ruler-toggle').click();
	await page.mouse.click(middle[0] - 200, middle[1] - 120);
	await page.mouse.click(middle[0] + 200, middle[1] - 160);
	await expect(page.getByTestId('ruler-distance')).toBeVisible();
	await settle(page);
	const withTools = await onScreen(page);
	expect((await compare(page, plain, withTools)).share).toBeGreaterThan(0.002);
	const tools = await stateOf(page);
	const clean = await saveImage(page, 1);
	expect((await compare(page, plain, clean)).share).toBeLessThan(0.0002);

	// All of it is back.
	await expect(page.getByTestId('place-pin')).toBeVisible();
	await settle(page);
	expect(await stateOf(page)).toEqual(tools);
	expect((await compare(page, withTools, await onScreen(page))).share).toBeLessThan(0.0002);
	await expect(page.getByTestId('edit-count')).toHaveText('0');
});

test('the image is the globe with its contours, twice as sharp', async ({ page }) => {
	await openWorld(page, 'planet');
	await openLayers(page);
	await page.getByTestId('show-contours').check();
	await closeLayers(page);
	await page.evaluate(
		() => void (window as unknown as Hooks).__atlas001Map.jumpTo({ center: [30, 62], zoom: 2.4 })
	);
	await settle(page);
	const screen = await onScreen(page);
	const before = await stateOf(page);
	const image = await saveImage(page, 2);
	expect([image.width, image.height]).toEqual([2 * screen.width, 2 * screen.height]);
	// Around the globe too, where the map draws nothing: the page's own colour.
	const corner = await page.evaluate(async (png) => {
		const picture = new Image();
		picture.src = `data:image/png;base64,${png}`;
		await picture.decode();
		const context = new OffscreenCanvas(1, 1).getContext('2d')!;
		context.drawImage(picture, 0, 0);
		return [...context.getImageData(0, 0, 1, 1).data];
	}, image.png);
	expect(corner[3]).toBe(255);
	const { mean, share } = await compare(page, screen, image);
	expect(mean).toBeLessThan(8);
	expect(share).toBeLessThan(0.05);
	expect(await stateOf(page)).toEqual(before);
	await expect(page.getByTestId('status')).toContainText(`${image.width} x ${image.height}`);
});

test('the image is the raised map, tilted and turned', async ({ page }) => {
	await openWorld(page);
	await openLayers(page);
	await page.getByTestId('terrain-3d').check();
	await closeLayers(page);
	await settle(page);
	await page.evaluate(
		() =>
			void (window as unknown as Hooks).__atlas001Map.jumpTo({ zoom: 5.5, pitch: 60, bearing: 40 })
	);
	// The relief's exaggeration follows once the camera rests.
	await page.waitForTimeout(1500);
	await settle(page);
	const screen = await onScreen(page);
	const before = await stateOf(page);
	const image = await saveImage(page, 2);
	expect([image.width, image.height]).toEqual([2 * screen.width, 2 * screen.height]);
	expect((await compare(page, screen, image)).mean).toBeLessThan(8);
	await settle(page);
	expect(await stateOf(page)).toEqual(before);
});

test('an image larger than the device draws, and one that fails', async ({ page }) => {
	await openWorld(page);
	await showRegionsAndPoints(page);
	await settle(page);
	const before = await stateOf(page);
	const [width, height] = before.canvas as [number, number];
	const limit = Math.round(width * 1.5);
	await page.evaluate((limit) => {
		(window as unknown as Hooks).__atlas001ImageLimit = limit;
	}, limit);
	const image = await saveImage(page, 3);
	expect(Math.max(image.width, image.height)).toBeLessThanOrEqual(limit);
	expect(Math.max(image.width, image.height)).toBeGreaterThan(limit - 3);
	expect(image.width / image.height).toBeCloseTo(width / height, 1);
	await expect(page.getByTestId('status')).toHaveText(
		`Saved the map as an image of ${image.width} x ${image.height} pixels, the largest this device can draw.`
	);
	expect(await stateOf(page)).toEqual(before);

	await page.evaluate(() => {
		HTMLCanvasElement.prototype.toBlob = (done) => done(null);
	});
	await openExport(page);
	await page.getByTestId('export-image').click();
	await expect(page.getByTestId('status')).toContainText('Export failed');
	await expect(page.getByTestId('export-job')).toBeHidden();
	expect(await stateOf(page)).toEqual(before);
});

async function startHeightmap(page: Page, size: number, flatten = false): Promise<void> {
	await openExport(page);
	await page.getByTestId('heightmap-size').selectOption(String(size));
	await page.getByTestId('flatten-sea').setChecked(flatten);
	await page.getByTestId('export-heightmap').click();
}

test('a heightmap gives the heights of the map', async ({ page }) => {
	await openWorld(page);
	const before = await stateOf(page);
	const waiting = page.waitForEvent('download');
	await startHeightmap(page, 1024);
	const download: Download = await waiting;
	const { width, height, greys, text } = readPng16(await readFile((await download.path())!));
	expect([width, height]).toEqual([1024, 683]);
	const name = /_1024x683_(-?[\d.]+)m_to_(-?[\d.]+)m\.png$/.exec(download.suggestedFilename())!;
	const [min, max] = [Number(name[1]), Number(name[2])];
	expect(Number(text['Minimum elevation (m)'])).toBeCloseTo(min, 0);
	const places = Array.from({ length: 400 }, (_, i) => [(i * 397) % width, (i * 211) % height]);
	const expected = await page.evaluate(
		({ places, width, height }) => {
			const detail = (window as unknown as Hooks).__atlas001Detail();
			const { minX, maxX, minY, maxY } = detail.extent;
			// 1024 pixels for 60 degrees are the whole world's at zoom 3.6.
			const level = detail.levelForZoom(4);
			return places.map(([x, y]) => {
				const lon = minX + ((x! + 0.5) / width) * (maxX - minX);
				const lat = maxY - ((y! + 0.5) / height) * (maxY - minY);
				return detail.lakeAt(lon, lat, level)?.level ?? detail.elevation(lon, lat, level);
			});
		},
		{ places, width, height }
	);
	for (const [i, [x, y]] of places.entries()) {
		const metres = min + (greys[y! * width + x!]! / 65535) * (max - min);
		expect(Math.abs(metres - expected[i]!)).toBeLessThan(1);
	}
	expect(await stateOf(page)).toEqual(before);
	await expect(page.getByTestId('edit-count')).toHaveText('0');
});

test('a heightmap is stopped by Cancel, and by a change of the world', async ({ page }) => {
	await openWorld(page);
	const files: string[] = [];
	page.on('download', (download) => files.push(download.suggestedFilename()));
	await startHeightmap(page, 4096);
	await expect(page.getByTestId('export-job')).toBeVisible();
	await page.getByTestId('cancel-heightmap').click();
	await expect(page.getByTestId('status')).toHaveText('Heightmap cancelled.');
	await expect(page.getByTestId('export-job')).toBeHidden();

	await showRegionsAndPoints(page);
	await settle(page);
	const point = await page.evaluate(() => {
		const map = (window as unknown as Hooks).__atlas001Map;
		const { width, height } = map.getCanvas().getBoundingClientRect();
		const middle = [width / 2, height / 2] as const;
		const points = map
			.queryRenderedFeatures({ layers: ['control-points'] })
			.map((f) => map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]))
			.sort(
				(a, b) =>
					Math.hypot(a.x - middle[0], a.y - middle[1]) -
					Math.hypot(b.x - middle[0], b.y - middle[1])
			);
		return { x: points[0]!.x, y: points[0]!.y };
	});
	const box = (await page.getByTestId('map').boundingBox())!;
	await startHeightmap(page, 4096);
	await expect(page.getByTestId('export-job')).toBeVisible();
	await page.mouse.move(box.x + point.x, box.y + point.y);
	await page.mouse.down();
	await page.mouse.move(box.x + point.x + 20, box.y + point.y + 10, { steps: 3 });
	await page.mouse.up();
	await expect(page.getByTestId('edit-count')).toHaveText('1');
	await expect(page.getByTestId('status')).toContainText('The world changed while its heightmap');
	await expect(page.getByTestId('export-job')).toBeHidden();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	expect(files).toEqual([]);
});

test('the menu works by keyboard, and only once there is a world', async ({ page }) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean((window as unknown as Hooks).__atlas001Map));
	await openExport(page);
	await expect(page.getByTestId('export-image')).toBeDisabled();
	await expect(page.getByTestId('export-heightmap')).toBeDisabled();

	await openWorld(page);
	await chooseMap(page, 'elevation');
	await showRegionsAndPoints(page);
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2 + 25);
	const selected = () =>
		page.evaluate(() =>
			JSON.stringify((window as unknown as Hooks).__atlas001Map.getFilter('region-selected'))
		);
	const selection = await selected();
	expect(selection).not.toContain('""');

	const toggle = page.getByTestId('export-toggle');
	await toggle.focus();
	await page.keyboard.press('Enter');
	for (const id of [
		'export-world',
		'export-recipe',
		'export-image',
		'image-scale',
		'export-heightmap',
		'heightmap-size',
		'flatten-sea'
	]) {
		await page.keyboard.press('Tab');
		await expect(page.getByTestId(id)).toBeFocused();
	}
	await page.keyboard.press('Space');
	await expect(page.getByTestId('flatten-sea')).toBeChecked();
	// Escape is the menu's: the map keeps its selection.
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('export-menu')).toBeHidden();
	await expect(toggle).toBeFocused();
	expect(await selected()).toBe(selection);

	await page.keyboard.press('Enter');
	await page.getByTestId('export-heightmap').focus();
	const download = page.waitForEvent('download');
	await page.keyboard.press('Enter');
	await expect(toggle).toBeFocused();
	expect((await download).suggestedFilename()).toContain('_0.0m_to_');
});
