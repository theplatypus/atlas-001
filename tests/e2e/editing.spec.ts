import { expect, test, type Page } from '@playwright/test';
import { openLayers, closeLayers, openPreferences, showRegionsAndPoints } from './layers.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

async function generateWorld(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['regions', 'rivers', 'biomeMap']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid');
	}
	await page.waitForFunction(() => window.__atlas001Map.loaded());
	// The default view hides region borders and handles; these tests use them.
	await showRegionsAndPoints(page);
}

/**
 * Screen position inside a land region near the middle of the map: its control
 * point, which always lies inside it. The point layer is hidden first so the
 * click lands on the region rather than on the point.
 */
async function landPoint(page: Page): Promise<{ x: number; y: number }> {
	// Read before hiding: a source whose layers are all hidden stops being
	// queryable.
	const point = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const centre = { x: rect.width / 2, y: rect.height / 2 };
		const landPoints = new Set(
			map
				.querySourceFeatures('regions')
				.filter((f) => f.properties?.land === true)
				.map((f) => f.properties!.sourceControlPointId as string)
		);
		const best = map
			.querySourceFeatures('control-points')
			.filter((f) => landPoints.has(f.properties?.pointId as string))
			.map((f) => map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]))
			.filter((p) => p.x > 40 && p.y > 40 && p.x < rect.width - 40 && p.y < rect.height - 40)
			.sort(
				(a, b) =>
					Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y)
			)[0]!;
		return { x: rect.left + best.x, y: rect.top + best.y };
	});
	await openLayers(page);
	await page.getByTestId('handles-none').click();
	await openLayers(page);
	await page.getByTestId('show-rivers').uncheck();
	await closeLayers(page);
	// Clicks are resolved against what was last drawn, so wait for a frame
	// without the points: clicking sooner can still land on one.
	await page.waitForFunction(
		() =>
			window.__atlas001Map.getLayoutProperty('control-points', 'visibility') === 'none' &&
			window.__atlas001Map.querySourceFeatures('rivers').length === 0
	);
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				const map = window.__atlas001Map;
				map.once('idle', () => resolve());
				map.triggerRepaint();
			})
	);
	return point;
}

const selectedRegion = (page: Page) =>
	page.evaluate(() => {
		const filter = window.__atlas001Map.getFilter('region-selected') as unknown[];
		return filter[2] as string;
	});

test('clicking a selected region again lets it go, and so does Escape', async ({ page }) => {
	await generateWorld(page);
	const point = await landPoint(page);

	await page.mouse.click(point.x, point.y);
	await expect.poll(() => selectedRegion(page)).not.toBe('');
	await page.mouse.click(point.x, point.y);
	await expect.poll(() => selectedRegion(page)).toBe('');

	await page.mouse.click(point.x, point.y);
	await expect.poll(() => selectedRegion(page)).not.toBe('');
	await page.keyboard.press('Escape');
	await expect.poll(() => selectedRegion(page)).toBe('');
});

test('right click shows what the world knows about the place', async ({ page }) => {
	await generateWorld(page);
	const point = await landPoint(page);
	await page.mouse.click(point.x, point.y, { button: 'right' });
	const details = page.getByTestId('place-details');
	await expect(details).toBeVisible();
	await expect(details).toContainText('Elevation');
	await expect(details).toContainText('Region');
	await expect(details).toContainText('Landmass');
	await expect(page.getByTestId('place-pin')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(details).toBeHidden();
	await expect(page.getByTestId('place-pin')).toHaveCount(0);
});

test('the pin can be dragged, and its details follow it', async ({ page }) => {
	await generateWorld(page);
	const point = await landPoint(page);
	await page.mouse.click(point.x, point.y, { button: 'right' });
	const details = page.getByTestId('place-details');
	await expect(details).toBeVisible();
	const before = await details.locator('h4').first().innerText();
	const pin = (await page.getByTestId('place-pin').boundingBox())!;
	// The pin's tip is the bottom middle; grab it a little above.
	await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2);
	await page.mouse.down();
	await page.mouse.move(pin.x + pin.width / 2 + 60, pin.y + pin.height / 2 + 40, { steps: 8 });
	await page.mouse.up();
	await expect.poll(() => details.locator('h4').first().innerText()).not.toBe(before);
	// A click on the map selects as usual and leaves the pin where it is.
	await page.mouse.click(point.x - 80, point.y - 60);
	await expect(page.getByTestId('place-pin')).toBeVisible();
	await details.locator('..').locator('.maplibregl-popup-close-button').click();
	await expect(page.getByTestId('place-pin')).toHaveCount(0);
});

test('the layers menu closes when the map is clicked', async ({ page }) => {
	await generateWorld(page);
	await openLayers(page);
	await expect(page.getByTestId('layers-menu')).toBeVisible();
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.6);
	await expect(page.getByTestId('layers-menu')).toBeHidden();
});

test('one kind of handle at a time: control points, river nodes, plate arrows, hotspots or the skeleton', async ({
	page
}) => {
	await generateWorld(page);
	const visible = (layer: string) =>
		page.evaluate((id) => window.__atlas001Map.getLayoutProperty(id, 'visibility'), layer);
	const nodes = () =>
		page.evaluate(() => window.__atlas001Map.querySourceFeatures('river-nodes').length);
	await openLayers(page);
	await expect(page.getByTestId('handles-regions')).toHaveAttribute('aria-pressed', 'true');
	expect(await visible('control-points')).not.toBe('none');
	expect(await nodes()).toBe(0);

	await page.getByTestId('handles-rivers').click();
	await expect.poll(() => visible('control-points')).toBe('none');
	await expect.poll(nodes).toBeGreaterThan(0);

	await page.getByTestId('handles-plates').click();
	await expect.poll(nodes).toBe(0);
	await expect.poll(() => visible('plate-tip')).not.toBe('none');
	// Plate boundaries stay their own choice.
	expect(await visible('plate-boundary')).toBe('none');

	await page.getByTestId('handles-hotspots').click();
	await expect.poll(() => visible('hotspot-handles')).not.toBe('none');
	await expect.poll(() => visible('plate-tip')).toBe('none');
	expect(await visible('plate-boundary')).toBe('none');

	const skeleton = ['skeleton-ridges', 'skeleton-valleys', 'skeleton-anchors'];
	await page.getByTestId('handles-skeleton').click();
	for (const layer of skeleton) await expect.poll(() => visible(layer), layer).toBe('visible');
	await expect.poll(() => visible('hotspot-handles')).toBe('none');
	expect(await nodes()).toBe(0);
	for (const layer of ['control-points', 'plate-tip']) expect(await visible(layer)).toBe('none');
	expect(await visible('plate-boundary')).toBe('none');

	await page.getByTestId('handles-none').click();
	for (const layer of skeleton) await expect.poll(() => visible(layer), layer).toBe('none');
	for (const layer of ['control-points', 'plate-tip', 'hotspot-handles']) {
		expect(await visible(layer), layer).toBe('none');
	}
	expect(await nodes()).toBe(0);
});

test('regions can be hidden', async ({ page }) => {
	await generateWorld(page);
	const visibility = () =>
		page.evaluate(() => window.__atlas001Map.getLayoutProperty('region-line', 'visibility'));
	expect(await visibility()).not.toBe('none');
	await openLayers(page);
	await page.getByTestId('show-regions').uncheck();
	await closeLayers(page);
	await expect.poll(visibility).toBe('none');
	await openLayers(page);
	await page.getByTestId('show-regions').check();
	await closeLayers(page);
	await expect.poll(visibility).not.toBe('none');
});

test('one control sets how finely every vector feature is drawn', async ({ page }) => {
	await generateWorld(page);
	await openPreferences(page);
	const detail = page.getByTestId('geometry-detail');
	await expect(detail).toHaveValue('standard');
	const vertices = () =>
		page.evaluate(() =>
			window.__atlas001Map
				.querySourceFeatures('coastline')
				.filter((f) => f.properties?.part === 'shore')
				.reduce((n, f) => n + (f.geometry as GeoJSON.MultiLineString).coordinates.flat().length, 0)
		);
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('coastline').length > 0
	);
	const standard = await vertices();
	await detail.selectOption('coarse');
	await expect(page.getByTestId('stage-coastline')).toHaveAttribute('data-state', 'valid');
	await expect.poll(vertices).toBeLessThan(standard);
	await expect(detail).toHaveValue('coarse');
});

test('a river node can be dragged, and the rivers bend to follow it', async ({ page }) => {
	await generateWorld(page);
	await page.getByTestId('mode-rivers').click();
	await openLayers(page);
	await page.getByTestId('handles-rivers').click();
	await closeLayers(page);
	await page.waitForFunction(
		() => window.__atlas001Map.queryRenderedFeatures({ layers: ['river-nodes'] }).length > 0
	);
	const node = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const all = map.queryRenderedFeatures({ layers: ['river-nodes'] }).map((f) => ({
			id: f.properties!.nodeId as string,
			kind: f.properties!.kind as string,
			p: map.project((f.geometry as GeoJSON.Point).coordinates as [number, number])
		}));
		// A confluence or a source with no other node within reach of the
		// cursor, so the drag can only pick up the one the test means.
		const found = all.find(
			({ id, kind, p }) =>
				(kind === 'junction' || kind === 'source') &&
				p.x > 80 &&
				p.y > 80 &&
				p.x < rect.width - 80 &&
				p.y < rect.height - 80 &&
				all.every((o) => o.id === id || Math.hypot(o.p.x - p.x, o.p.y - p.y) > 14)
		)!;
		return { id: found.id, x: rect.left + found.p.x, y: rect.top + found.p.y };
	});
	await page.mouse.move(node.x, node.y);
	await page.mouse.down();
	await page.mouse.move(node.x + 30, node.y + 20, { steps: 8 });
	await page.mouse.up();

	await expect
		.poll(() =>
			page.evaluate(({ id, x, y }) => {
				const map = window.__atlas001Map;
				const feature = map
					.querySourceFeatures('river-nodes')
					.find((f) => f.properties?.nodeId === id);
				if (!feature) return 0;
				const p = map.project((feature.geometry as GeoJSON.Point).coordinates as [number, number]);
				const rect = map.getCanvas().getBoundingClientRect();
				return Math.hypot(rect.left + p.x - x, rect.top + p.y - y);
			}, node)
		)
		.toBeGreaterThan(25);
});

test('selecting a region gives the map none of its shapes again', async ({ page }) => {
	await generateWorld(page);
	const land = await landPoint(page);
	await page.waitForFunction(() => window.__atlas001Map.loaded());
	// Each time MapLibre is given a source's shapes, it builds them all afresh:
	// on a planet, enough at every change of the world to crash the tab.
	await page.evaluate(() => {
		const given: string[] = [];
		(window as unknown as { given: string[] }).given = given;
		const map = window.__atlas001Map;
		for (const id of Object.keys(map.getStyle().sources)) {
			const source = map.getSource(id) as import('maplibre-gl').GeoJSONSource;
			if (source.type !== 'geojson') continue;
			const setData = source.setData.bind(source);
			source.setData = (data) => {
				given.push(id);
				return setData(data);
			};
		}
	});
	const given = () => page.evaluate(() => (window as unknown as { given: string[] }).given);

	await page.mouse.click(land.x, land.y);
	await expect(page.getByTestId('region-id')).toBeVisible();
	expect(await given()).toEqual([]);

	// What an edit changes is still given, once.
	await page.getByTestId('toggle-land').click();
	await expect.poll(given).toContain('regions');
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('status')).toHaveText(/^Computed/);
	expect(await given()).not.toContain('control-points');
});

test('a point pressed and let go almost in place is drawn where it was', async ({ page }) => {
	await generateWorld(page);
	const point = () =>
		page.evaluate(() => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			const wanted = (window as unknown as { pointId?: string }).pointId;
			const all = map
				.querySourceFeatures('control-points')
				.map((f) => ({
					id: f.properties!.pointId as string,
					p: map.project((f.geometry as GeoJSON.Point).coordinates as [number, number])
				}))
				.filter(({ p }) => p.x > 80 && p.y > 80 && p.x < rect.width - 80 && p.y < rect.height - 80);
			const found = all.find(({ id }) => !wanted || id === wanted)!;
			(window as unknown as { pointId?: string }).pointId = found.id;
			return { x: rect.left + found.p.x, y: rect.top + found.p.y };
		});
	const before = await point();
	await page.mouse.move(before.x, before.y);
	await page.mouse.down();
	await page.mouse.move(before.x + 2, before.y);
	await expect.poll(async () => (await point()).x - before.x).toBeGreaterThan(1);
	await page.mouse.up();
	await expect.poll(async () => Math.abs((await point()).x - before.x)).toBeLessThan(0.5);
	await expect(page.getByTestId('edit-count')).toHaveText('0');
});

test('opening a stage shows what it is about, and a new world the default view', async ({
	page
}) => {
	await generateWorld(page);
	const pressed = (id: string) => page.getByTestId(id).getAttribute('aria-pressed');
	await page.getByTestId('stage-plates').click();
	await openLayers(page);
	expect(await pressed('tint-plate')).toBe('true');
	expect(await pressed('handles-plates')).toBe('true');
	await expect(page.getByTestId('show-plates')).toBeChecked();

	await page.getByTestId('stage-climate').click();
	await openLayers(page);
	expect(await pressed('map-temperature')).toBe('true');
	expect(await pressed('tint-plain')).toBe('true');
	await expect(page.getByTestId('show-plates')).not.toBeChecked();

	await page.getByTestId('stage-rivers').click();
	await openLayers(page);
	expect(await pressed('handles-rivers')).toBe('true');
	await expect(page.getByTestId('river-counts')).toBeVisible();

	// Closing the stage goes back to the view from before any was opened.
	await page.getByTestId('stage-rivers').click();
	await openLayers(page);
	expect(await pressed('handles-regions')).toBe('true');
	expect(await pressed('map-elevation')).toBe('true');
	await expect(page.getByTestId('show-regions')).toBeChecked();

	await page.getByTestId('apply-seed').click();
	await openLayers(page);
	expect(await pressed('map-elevation')).toBe('true');
	expect(await pressed('handles-none')).toBe('true');
	await expect(page.getByTestId('show-contours')).toBeChecked();
	await expect(page.getByTestId('show-regions')).not.toBeChecked();
});

test('a region tint shows without the borders, which alone turn selection on', async ({ page }) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	const visible = (layer: string) =>
		page.evaluate((id) => window.__atlas001Map.getLayoutProperty(id, 'visibility'), layer);
	await openLayers(page);
	await expect(page.getByTestId('show-regions')).not.toBeChecked();
	expect(await visible('region-fill')).toBe('none');
	await page.getByTestId('tint-land').click();
	await expect.poll(() => visible('region-fill')).toBe('visible');
	expect(await visible('region-line')).toBe('none');
	await closeLayers(page);
	await page.getByTestId('toggle-right-panel').isVisible();
	// With the borders off, a click on the map selects no region.
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await expect(page.getByTestId('region-inspector')).toHaveCount(0);
});

test('the ruler measures the distance between two points', async ({ page }) => {
	await generateWorld(page);
	const box = (await page.getByTestId('map').boundingBox())!;
	const a = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.5 };
	const b = { x: box.x + box.width * 0.65, y: box.y + box.height * 0.4 };
	await page.getByTestId('ruler-toggle').click();
	await expect(page.getByTestId('ruler-toggle')).toHaveAttribute('aria-pressed', 'true');
	await page.mouse.click(a.x, a.y);
	await page.mouse.move(b.x, b.y, { steps: 5 });
	// The distance follows the cursor before the second click.
	await expect(page.getByTestId('ruler-distance')).toBeVisible();
	await page.mouse.click(b.x, b.y);
	const expected = await page.evaluate(
		({ a, b }) => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			const p = map.unproject([a.x - rect.left, a.y - rect.top]);
			const q = map.unproject([b.x - rect.left, b.y - rect.top]);
			const r = Math.PI / 180;
			const h =
				Math.sin(((q.lat - p.lat) * r) / 2) ** 2 +
				Math.cos(p.lat * r) * Math.cos(q.lat * r) * Math.sin(((q.lng - p.lng) * r) / 2) ** 2;
			return ((2 * Math.asin(Math.sqrt(h)) * 180) / Math.PI) * 111.19;
		},
		{ a, b }
	);
	const shown = Number(
		(await page.getByTestId('ruler-distance').innerText()).replace(/[^0-9.]/g, '')
	);
	expect(Math.abs(shown - expected) / expected).toBeLessThan(0.01);
	// Measuring selects nothing.
	await expect(page.getByTestId('region-inspector')).toHaveCount(0);
	// Both ends are marked.
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					new Set(
						window.__atlas001Map
							.querySourceFeatures('ruler')
							.filter((f) => f.geometry.type === 'Point')
							.map((f) => JSON.stringify((f.geometry as GeoJSON.Point).coordinates))
					).size
			)
		)
		.toBe(2);
	await page.screenshot({
		path: test.info().outputPath('ruler.png')
	});

	await page.keyboard.press('Escape');
	await expect(page.getByTestId('ruler-toggle')).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByTestId('ruler-distance')).toHaveCount(0);
});

test('a visitor is offered a world from a random seed', async ({ page }) => {
	await page.setViewportSize({ width: 1400, height: 900 });
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await expect(page.getByTestId('welcome')).toBeVisible();
	await page.screenshot({
		path: test.info().outputPath('welcome.png')
	});
	await page.getByTestId('welcome-generate').click();
	await expect(page.getByTestId('welcome')).toHaveCount(0);
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	// The seed it picked is shown, so the world can be made again.
	const seed = await page.getByTestId('seed-input').inputValue();
	expect(seed).toMatch(/^[a-z]+-[a-z]+-\d{1,2}$/);
	await expect(page.getByTestId('status')).not.toContainText('No world yet');
	// The dice makes another.
	await page.getByTestId('random-seed').click();
	await expect.poll(() => page.getByTestId('seed-input').inputValue()).not.toBe(seed);
	await expect(page.getByTestId('welcome')).toHaveCount(0);
});
