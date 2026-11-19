import { expect, test, type Page } from '@playwright/test';
import { openLayers, closeLayers, showRegionsAndPoints } from './layers.js';

interface Detail {
	thresholdZoom: number;
	levelForZoom(zoom: number): number;
	isLand(x: number, y: number, level: number): boolean;
	regionAt(x: number, y: number, level: number): string | undefined;
}
declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
		__atlas001Detail: () => Detail | undefined;
	}
}

test.setTimeout(90_000);

async function generate(page: Page): Promise<void> {
	await page.setViewportSize({ width: 1200, height: 800 });
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});
	await page.waitForFunction(() => Boolean(window.__atlas001Detail()));
}

/** A point on the stored shore. */
async function shorePoint(page: Page): Promise<[number, number]> {
	await page.waitForFunction(
		() =>
			window.__atlas001Map
				.querySourceFeatures('coastline')
				.some((f) => f.properties?.part === 'shore'),
		undefined,
		{ timeout: 20_000 }
	);
	return page.evaluate(() => {
		const shore = window.__atlas001Map
			.querySourceFeatures('coastline')
			.find((f) => f.properties?.part === 'shore')!;
		const g = shore.geometry as GeoJSON.LineString | GeoJSON.MultiLineString;
		const line = (g.type === 'LineString' ? g.coordinates : g.coordinates[0]!) as [
			number,
			number
		][];
		return line[Math.floor(line.length / 2)]!;
	});
}

async function zoomTo(page: Page, center: [number, number], zoom: number): Promise<void> {
	await page.evaluate(
		([c, z]) =>
			window.__atlas001Map.jumpTo({ center: c as [number, number], zoom: z as number }),
		[center, zoom] as const
	);
	await page.waitForFunction(() => window.__atlas001Map.areTilesLoaded(), undefined, {
		timeout: 30_000
	});
}

/** Rendered shore vertices per degree of length, from close-zoom tiles. */
async function shoreDensity(page: Page): Promise<number> {
	return page.evaluate(() => {
		let vertices = 0;
		let length = 0;
		for (const f of window.__atlas001Map.queryRenderedFeatures({
			layers: ['coastline-line-detail']
		})) {
			const g = f.geometry as GeoJSON.LineString | GeoJSON.MultiLineString;
			const lines = (g.type === 'LineString' ? [g.coordinates] : g.coordinates) as [
				number,
				number
			][][];
			for (const line of lines) {
				vertices += line.length;
				for (let i = 1; i < line.length; i++) {
					length += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
				}
			}
		}
		return length > 0 ? vertices / length : 0;
	});
}

test('close zoom draws the coast from tiles, finer as one zooms in', async ({ page }) => {
	await generate(page);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	const shore = await shorePoint(page);
	// Far zoom is drawn as before, from the stored world.
	expect(
		await page.evaluate(() => window.__atlas001Map.getLayer('coastline-line')!.maxzoom)
	).toBe(threshold);
	await zoomTo(page, shore, threshold);
	await expect.poll(() => shoreDensity(page), { timeout: 20_000 }).toBeGreaterThan(0);
	const coarse = await shoreDensity(page);
	await zoomTo(page, shore, threshold + 4);
	await expect.poll(() => shoreDensity(page), { timeout: 20_000 }).toBeGreaterThan(coarse * 4);
});

test('tiles follow the world when it changes while zoomed in', async ({ page }) => {
	await generate(page);
	const shore = await shorePoint(page);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	await zoomTo(page, shore, threshold + 2);
	const url = () =>
		page.evaluate(
			() =>
				(window.__atlas001Map.getSource('detail') as unknown as { tiles: string[] }).tiles[0]!
		);
	const before = await url();
	expect(before).toMatch(/^wb:\/\/vector\/\d+\//);
	await expect.poll(() => shoreDensity(page), { timeout: 20_000 }).toBeGreaterThan(0);
	// Move the control point nearest the view's centre.
	await showRegionsAndPoints(page);
	const point = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const centre = map.project(map.getCenter());
		const all = map
			.queryRenderedFeatures({ layers: ['control-points'] })
			.map((f) => map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]));
		all.sort(
			(a, b) =>
				Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y)
		);
		return all[0] ? { x: rect.left + all[0].x, y: rect.top + all[0].y } : undefined;
	});
	if (!point) {
		// No control point in view: zoom out until there is one.
		await zoomTo(page, shore, threshold);
	}
	const target =
		point ??
		(await page.evaluate(() => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			const f = map.queryRenderedFeatures({ layers: ['control-points'] })[0]!;
			const p = map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
			return { x: rect.left + p.x, y: rect.top + p.y };
		}));
	await page.mouse.move(target.x, target.y);
	await page.mouse.down();
	await page.mouse.move(target.x + 60, target.y + 40, { steps: 8 });
	await page.mouse.up();
	await expect(page.getByTestId('edit-count')).toHaveText('1');
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});
	await expect.poll(url, { timeout: 20_000 }).not.toBe(before);
});

/** A place near the coast that is land at one level and sea at another, or the reverse. */
async function placeWhereLevelsDisagree(page: Page, shore: [number, number], zoom: number) {
	return page.evaluate(
		([[sx, sy], z]) => {
			const detail = window.__atlas001Detail()!;
			const level = detail.levelForZoom(z as number);
			for (let r = 0; r < 60; r++) {
				for (let c = 0; c < 60; c++) {
					const x = sx! + (c - 30) * 0.003;
					const y = sy! + (r - 30) * 0.003;
					const close = detail.isLand(x, y, level);
					if (close !== detail.isLand(x, y, 0)) return { x, y, close };
				}
			}
			return undefined;
		},
		[shore, zoom] as const
	);
}

test('the pin reports land or sea as drawn at the current zoom', async ({ page }) => {
	await generate(page);
	const shore = await shorePoint(page);
	const zoom = 12;
	const place = await placeWhereLevelsDisagree(page, shore, zoom);
	expect(place).toBeTruthy();
	await zoomTo(page, [place!.x, place!.y], zoom);
	const screen = await page.evaluate(
		([x, y]) => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			const p = map.project([x!, y!]);
			return { x: rect.left + p.x, y: rect.top + p.y };
		},
		[place!.x, place!.y] as const
	);
	await page.mouse.click(screen.x, screen.y, { button: 'right' });
	const details = page.getByTestId('place-details');
	await expect(details).toContainText(place!.close ? 'Land' : 'Sea');
	// Zoomed out to where that detail is not drawn, it reports the other side.
	await zoomTo(page, [place!.x, place!.y], 3);
	await expect(details).toContainText(place!.close ? 'Sea' : 'Land');
});

test('a click selects the region whose detailed border holds it', async ({ page }) => {
	await generate(page);
	await openLayers(page);
	await page.getByTestId('show-regions').check();
	await page.getByTestId('handles-none').click();
	await closeLayers(page);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	const zoom = threshold + 5;
	// A point the detailed border puts in a different region than the stored one.
	const place = await page.evaluate((z) => {
		const detail = window.__atlas001Detail()!;
		const map = window.__atlas001Map;
		const level = detail.levelForZoom(z);
		const b = map.getBounds();
		for (let k = 0; k < 40_000; k++) {
			const x = b.getWest() + ((k * 0.7548776) % 1) * (b.getEast() - b.getWest());
			const y = b.getSouth() + ((k * 0.5698402) % 1) * (b.getNorth() - b.getSouth());
			const shown = detail.regionAt(x, y, level);
			if (shown && shown !== detail.regionAt(x, y, 0)) return { x, y, shown };
		}
		return undefined;
	}, zoom);
	expect(place).toBeTruthy();
	await zoomTo(page, [place!.x, place!.y], zoom);
	const screen = await page.evaluate(
		([x, y]) => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			const p = map.project([x!, y!]);
			return { x: rect.left + p.x, y: rect.top + p.y };
		},
		[place!.x, place!.y] as const
	);
	await page.mouse.click(screen.x, screen.y);
	await expect(page.getByTestId('region-id')).toHaveText(place!.shown);
});

test('the relief map is drawn from relief tiles, shaded or not as asked', async ({ page }) => {
	await generate(page);
	// Zoom levels of the relief tiles the map loads from here on.
	await page.evaluate(() => {
		const w = window as unknown as { __reliefTiles: number[] };
		w.__reliefTiles = [];
		window.__atlas001Map.on('sourcedata', (e) => {
			const tile = (e as unknown as { tile?: { tileID: { canonical: { z: number } } } }).tile;
			if (e.sourceId === 'relief-tiles' && tile) w.__reliefTiles.push(tile.tileID.canonical.z);
		});
	});
	const loaded = () =>
		page.evaluate(() => (window as unknown as { __reliefTiles: number[] }).__reliefTiles);
	const tileUrl = () =>
		page.evaluate(
			() =>
				(window.__atlas001Map.getSource('relief-tiles') as unknown as { tiles: string[] })
					.tiles[0]!
		);

	const [lon, lat] = await shorePoint(page);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	await zoomTo(page, [lon, lat], 2);
	await zoomTo(page, [lon, lat], threshold + 3);
	await expect
		.poll(async () => Math.min(...(await loaded())), { timeout: 20_000 })
		.toBeLessThanOrEqual(3);
	await expect
		.poll(async () => Math.max(...(await loaded())), { timeout: 20_000 })
		.toBeGreaterThanOrEqual(Math.floor(threshold + 3));
	expect(
		await page.evaluate(() => window.__atlas001Map.getLayer('elevation-raster'))
	).toBeFalsy();
	expect(await tileUrl()).toContain('shade=1');

	// Unshaded relief is asked for afresh, not shaded over on screen.
	const before = (await loaded()).length;
	await openLayers(page);
	await page.getByTestId('hillshade').uncheck();
	await closeLayers(page);
	await expect.poll(tileUrl).toContain('shade=0');
	await expect
		.poll(async () => (await loaded()).length, { timeout: 20_000 })
		.toBeGreaterThan(before);

	// Any other field map is an image of the field, with the relief tiles hidden.
	await openLayers(page);
	await page.getByTestId('hillshade').check();
	await page.getByTestId('map-temperature').click();
	await expect
		.poll(() =>
			page.evaluate(() => ({
				field: window.__atlas001Map.getSource('elevation-raster')?.type,
				relief: window.__atlas001Map.getLayoutProperty('relief-raster', 'visibility')
			}))
		)
		.toEqual({ field: 'image', relief: 'none' });
});

test('relief tiles cover a world of a new size, not the first one', async ({ page }) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('welcome-size').selectOption('continent');
	await page.getByTestId('welcome-generate').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(window.__atlas001Map.getStyle().sources['relief-tiles'] as { bounds?: number[] })
						.bounds
			)
		)
		.toEqual([-60, -10, 60, 70]);
});

test('contours can be drawn illuminated, restyled without tracing again', async ({ page }) => {
	await generate(page);
	await openLayers(page);
	await expect(page.getByTestId('show-contours')).toBeChecked();
	// The style sits beside the interval.
	const interval = await page.getByTestId('contour-interval').boundingBox();
	const style = await page.getByTestId('contour-style').boundingBox();
	expect(style && interval).toBeTruthy();
	expect(Math.abs(style!.y - interval!.y)).toBeLessThan(60);
	await expect(page.getByTestId('contour-style')).toHaveValue('plain');

	const [lon, lat] = await shorePoint(page);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	await zoomTo(page, [lon, lat], threshold + 2);
	await page.waitForTimeout(500);
	// Anything traced from here on: tiles built by the worker, or far-zoom
	// contours given to the map anew. (MapLibre re-parses the tiles it holds
	// when a data-driven paint changes; that traces nothing.)
	const built = () =>
		page.evaluate(
			() =>
				(window as unknown as { __atlas001TileTimings: () => unknown[] })
					.__atlas001TileTimings()
					.filter((t) => (t as { kind: string }).kind === 'vector').length
		);
	const builtBefore = await built();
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
	const paint = () =>
		page.evaluate(() =>
			['contour-line', 'contour-line-detail'].map((id) =>
				JSON.stringify(window.__atlas001Map.getPaintProperty(id, 'line-color'))
			)
		);
	const plain = await paint();
	expect(plain[0]).not.toContain('facing');
	await page.getByTestId('contour-style').selectOption('illuminated');
	await expect.poll(async () => (await paint()).every((p) => p.includes('facing'))).toBe(true);
	expect((await paint())[0]).toBe((await paint())[1]);
	await page.getByTestId('contour-style').selectOption('plain');
	await expect.poll(paint).toEqual(plain);
	await page.waitForTimeout(500);
	expect(await built()).toBe(builtBefore);
	expect(await page.evaluate(() => (window as unknown as { __retraced: number }).__retraced)).toBe(
		0
	);
});
