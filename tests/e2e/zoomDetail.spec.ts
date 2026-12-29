import { expect, test, type Page } from '@playwright/test';
import { openLayers, closeLayers, showRegionsAndPoints } from './layers.js';

interface Detail {
	thresholdZoom: number;
	levelForZoom(zoom: number): number;
	isLand(x: number, y: number, level: number): boolean;
	regionAt(x: number, y: number, level: number): string | undefined;
	elevation(x: number, y: number, level: number): number;
	extent: { minX: number; minY: number; maxX: number; maxY: number };
	rivers: { id: string; order: number; tail?: 'sea' | number }[];
	riverLine(river: number, level: number): [number, number][];
	lakeAt(x: number, y: number, level: number): { id: string; level: number } | undefined;
}
declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
		__atlas001Detail: () => Detail | undefined;
	}
}

async function generate(page: Page): Promise<void> {
	await page.setViewportSize({ width: 1200, height: 800 });
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await page.waitForFunction(() => Boolean(window.__atlas001Detail()));
}

/** A point on the stored shore. */
async function shorePoint(page: Page): Promise<[number, number]> {
	await page.waitForFunction(() =>
		window.__atlas001Map
			.querySourceFeatures('coastline')
			.some((f) => f.properties?.part === 'shore')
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
	// Idle, not `areTilesLoaded`: that is still true of the tiles from before
	// the move until the map asks for new ones, a frame later.
	await page.evaluate(
		([c, z]) =>
			new Promise<void>((resolve) => {
				const map = window.__atlas001Map;
				map.jumpTo({ center: c as [number, number], zoom: z as number });
				map.once('idle', () => resolve());
				map.triggerRepaint();
			}),
		[center, zoom] as const
	);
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
	expect(await page.evaluate(() => window.__atlas001Map.getLayer('coastline-line')!.maxzoom)).toBe(
		threshold
	);
	await zoomTo(page, shore, threshold);
	await expect.poll(() => shoreDensity(page)).toBeGreaterThan(0);
	const coarse = await shoreDensity(page);
	await zoomTo(page, shore, threshold + 4);
	await expect.poll(() => shoreDensity(page)).toBeGreaterThan(coarse * 4);
});

test('tiles follow the world when it changes while zoomed in', async ({ page }) => {
	await generate(page);
	const shore = await shorePoint(page);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	await zoomTo(page, shore, threshold + 2);
	const url = () =>
		page.evaluate(
			() => (window.__atlas001Map.getSource('detail') as unknown as { tiles: string[] }).tiles[0]!
		);
	const before = await url();
	expect(before).toMatch(/^wb:\/\/vector\/\d+\//);
	await expect.poll(() => shoreDensity(page)).toBeGreaterThan(0);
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
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await expect.poll(url).not.toBe(before);
	// The rivers drawn are the new world's.
	const place = (await riverPlaces(page, threshold + 2))[0]!;
	await zoomTo(page, place.at, threshold + 2);
	await expect
		.poll(() => drawn(page, ['rivers-detail', 'rivers-intermittent-detail'], 'edgeId'))
		.toContain(place.id);
	const known = await page.evaluate(() => window.__atlas001Detail()!.rivers.map((r) => r.id));
	for (const id of await drawn(page, ['rivers-detail', 'rivers-intermittent-detail'], 'edgeId')) {
		expect(known).toContain(id);
	}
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
				(window.__atlas001Map.getSource('relief-tiles') as unknown as { tiles: string[] }).tiles[0]!
		);

	const [lon, lat] = await shorePoint(page);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	await zoomTo(page, [lon, lat], 2);
	await zoomTo(page, [lon, lat], threshold + 3);
	await expect.poll(async () => Math.min(...(await loaded()))).toBeLessThanOrEqual(3);
	await expect
		.poll(async () => Math.max(...(await loaded())))
		.toBeGreaterThanOrEqual(Math.floor(threshold + 3));
	expect(await page.evaluate(() => window.__atlas001Map.getLayer('elevation-raster'))).toBeFalsy();
	expect(await tileUrl()).toContain('shade=1');

	// Unshaded relief is asked for afresh, not shaded over on screen.
	const before = (await loaded()).length;
	await openLayers(page);
	await page.getByTestId('hillshade').uncheck();
	await closeLayers(page);
	await expect.poll(tileUrl).toContain('shade=0');
	await expect.poll(async () => (await loaded()).length).toBeGreaterThan(before);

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
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(window.__atlas001Map.getStyle().sources['relief-tiles'] as { bounds?: number[] }).bounds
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
	expect(plain[0]).not.toContain('aspect');
	await page.getByTestId('contour-style').selectOption('illuminated');
	await expect.poll(async () => (await paint()).every((p) => p.includes('aspect'))).toBe(true);
	expect((await paint())[0]).toBe((await paint())[1]);
	await page.getByTestId('contour-style').selectOption('plain');
	await expect.poll(paint).toEqual(plain);
	await page.waitForTimeout(500);
	expect(await built()).toBe(builtBefore);
	expect(await page.evaluate(() => (window as unknown as { __retraced: number }).__retraced)).toBe(
		0
	);
});

test('far out, illuminated contours are drawn from stretches in place of the whole lines', async ({
	page
}) => {
	await generate(page);
	const place = await shorePoint(page);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	await zoomTo(page, place, threshold - 1);
	const drawnBy = (layer: string) =>
		page.evaluate(
			(id) =>
				window.__atlas001Map
					.queryRenderedFeatures({ layers: [id] })
					.map((f) => ({ level: f.properties.level, aspect: f.properties.aspect })),
			layer
		);
	const levels = (features: { level: number }[]) =>
		[...new Set(features.map((f) => f.level))].sort((a, b) => a - b);
	await expect.poll(async () => (await drawnBy('contour-line')).length).toBeGreaterThan(0);
	const whole = await drawnBy('contour-line');
	expect(await drawnBy('contour-stretches')).toEqual([]);

	await openLayers(page);
	await page.getByTestId('contour-style').selectOption('illuminated');
	await expect.poll(async () => levels(await drawnBy('contour-stretches'))).toEqual(levels(whole));
	const cut = await drawnBy('contour-stretches');
	expect(new Set(cut.map((f) => f.aspect)).size).toBeGreaterThan(5);
	expect(await drawnBy('contour-line')).toEqual([]);

	// Another interval is drawn as well, and hidden contours are gone.
	await page.getByTestId('contour-interval').selectOption('100');
	await expect
		.poll(async () => levels(await drawnBy('contour-stretches')).length)
		.toBeGreaterThan(levels(whole).length);
	await page.getByTestId('show-contours').uncheck();
	await expect.poll(() => drawnBy('contour-stretches')).toEqual([]);
	await page.getByTestId('show-contours').check();
	await page.getByTestId('contour-interval').selectOption('250');

	await page.getByTestId('contour-style').selectOption('plain');
	await expect.poll(async () => levels(await drawnBy('contour-line'))).toEqual(levels(whole));
	expect(await drawnBy('contour-stretches')).toEqual([]);
});

/** Middle of the largest rivers' detailed lines at a zoom, away from the world's edge. */
async function riverPlaces(page: Page, zoom: number) {
	return page.evaluate((z) => {
		const detail = window.__atlas001Detail()!;
		const level = detail.levelForZoom(z);
		return detail.rivers
			.map((river, i) => ({ river, i }))
			.sort((a, b) => b.river.order - a.river.order)
			.slice(0, 30)
			.map(({ river, i }) => {
				const line = detail.riverLine(i, level);
				return { id: river.id, at: line[line.length >> 1] };
			})
			.filter((r) => r.at) as { id: string; at: [number, number] }[];
	}, zoom);
}

/** Ids drawn by some layers in view. */
const drawn = (page: Page, layers: string[], key: string) =>
	page.evaluate(
		([ls, k]) => [
			...new Set(
				window.__atlas001Map
					.queryRenderedFeatures({ layers: ls as string[] })
					.map((f) => f.properties[k as string] as string)
			)
		],
		[layers, key] as const
	);

/** A place inside a lake at a zoom, at least 1.5 m deep, in a world with lakes. */
async function placeInLake(page: Page, zoom: number) {
	return page.evaluate((z) => {
		const detail = window.__atlas001Detail()!;
		const level = detail.levelForZoom(z);
		const { minX, minY, maxX, maxY } = detail.extent;
		for (let r = 5; r < 295; r++) {
			for (let c = 5; c < 295; c++) {
				const x = minX + ((maxX - minX) * c) / 300;
				const y = minY + ((maxY - minY) * r) / 300;
				const lake = detail.lakeAt(x, y, level);
				if (lake) {
					return { x, y, id: lake.id, level: lake.level, bed: detail.elevation(x, y, level) };
				}
			}
		}
		return undefined;
	}, zoom);
}

test('close up, rivers, lakes and sea ice are drawn from tiles', async ({ page }) => {
	await generate(page);
	const zoom = 11;
	// Far-zoom layers stop where their twins start.
	const layers = [
		'rivers',
		'rivers-intermittent',
		'river-path',
		'river-selected',
		'lake-fill',
		'lake-line',
		'sea-ice',
		'sea-ice-edge',
		'biome-ice'
	];
	const ranges = await page.evaluate((ids) => {
		const map = window.__atlas001Map;
		return ids.map((id) => {
			const far = map.getLayer(id)!;
			const near = map.getLayer(`${id}-detail`)!;
			return [far.maxzoom, near.minzoom, near.source];
		});
	}, layers);
	const threshold = await page.evaluate(() => window.__atlas001Detail()!.thresholdZoom);
	for (const range of ranges) expect(range).toEqual([threshold, threshold, 'detail']);

	const river = (await riverPlaces(page, zoom))[0]!;
	await zoomTo(page, river.at, zoom);
	const rivers = ['rivers-detail', 'rivers-intermittent-detail'];
	await expect.poll(() => drawn(page, rivers, 'edgeId')).toContain(river.id);
	expect(await drawn(page, ['rivers', 'rivers-intermittent'], 'edgeId')).toEqual([]);

	const lake = await placeInLake(page, zoom);
	expect(lake).toBeTruthy();
	await zoomTo(page, [lake!.x, lake!.y], zoom);
	await expect.poll(() => drawn(page, ['lake-fill-detail'], 'lakeId')).toContain(lake!.id);
	expect(await drawn(page, ['lake-fill'], 'lakeId')).toEqual([]);

	// Hidden from the menu, they are hidden up close too.
	await openLayers(page);
	await page.getByTestId('show-lakes').uncheck();
	await closeLayers(page);
	await expect.poll(() => drawn(page, ['lake-fill-detail'], 'lakeId')).toEqual([]);
});

test('a river clicked up close is selected, with its path to the mouth', async ({ page }) => {
	await generate(page);
	const zoom = 12;
	const river = (await riverPlaces(page, zoom))[0]!;
	await zoomTo(page, river.at, zoom);
	await expect
		.poll(() => drawn(page, ['rivers-detail', 'rivers-intermittent-detail'], 'edgeId'))
		.toContain(river.id);
	const screen = await page.evaluate((at) => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const p = map.project(at);
		return { x: rect.left + p.x, y: rect.top + p.y };
	}, river.at);
	await page.mouse.click(screen.x, screen.y);
	await expect(page.getByTestId('river-edge-id')).toHaveText(river.id);
	await expect.poll(() => drawn(page, ['river-selected-detail'], 'edgeId')).toEqual([river.id]);
	await expect.poll(() => drawn(page, ['river-path-detail'], 'edgeId')).toContain(river.id);
});

test('a pin on a lake reports its water level and the depth of water there', async ({ page }) => {
	await generate(page);
	const zoom = 12;
	const lake = (await placeInLake(page, zoom))!;
	expect(lake).toBeTruthy();
	await zoomTo(page, [lake.x, lake.y], zoom);
	const screen = await page.evaluate(
		([x, y]) => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			const p = map.project([x!, y!]);
			return { x: rect.left + p.x, y: rect.top + p.y };
		},
		[lake.x, lake.y] as const
	);
	await page.mouse.click(screen.x, screen.y, { button: 'right' });
	const value = async (label: string) => {
		const row = page.getByTestId('place-details').locator(`dt:text-is("${label}") + dd`);
		return (await row.first().innerText()).replace(',', '');
	};
	await expect(page.getByTestId('place-details')).toContainText(/lake|Salt flat/i);
	expect(Math.abs(parseFloat(await value('Elevation')) - lake.level)).toBeLessThanOrEqual(1);
	const depth = parseFloat(await value('Depth here'));
	expect(depth).toBeGreaterThanOrEqual(1);
	expect(Math.abs(depth - (lake.level - lake.bed))).toBeLessThanOrEqual(1);
});
