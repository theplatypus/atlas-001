import { expect, test } from '@playwright/test';
import { openLayers, chooseMap, chooseTint, closeLayers, showRegionsAndPoints } from './layers.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

test('shows plate boundaries by kind, plates on the regions, and the uplift field', async ({
	page
}) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['plates', 'tectonics', 'height']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}

	await showRegionsAndPoints(page);
	// Off by default, like the other overlays that compete with the map.
	await openLayers(page);
	await expect(page.getByTestId('show-plates')).not.toBeChecked();
	await openLayers(page);
	await page.getByTestId('show-plates').check();
	await closeLayers(page);
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('plates').length > 0,
		undefined,
		{ timeout: 20_000 }
	);
	const kinds = await page.evaluate(() => [
		...new Set(
			window.__atlas001Map
				.querySourceFeatures('plates')
				.filter((f) => f.properties?.part === 'boundary')
				.map((f) => f.properties?.kind)
		)
	]);
	expect(kinds.length).toBeGreaterThan(0);
	for (const kind of kinds) expect(['convergent', 'divergent', 'transform']).toContain(kind);

	// Regions read before any are hidden: a hidden source is not queryable.
	await chooseTint(page, 'plate');
	const plates = await page.evaluate(
		() =>
			new Set(
				window.__atlas001Map.querySourceFeatures('regions').map((f) => f.properties?.plate)
			).size
	);
	expect(plates).toBeGreaterThan(2);

	await chooseMap(page, 'tectonics');
	await expect
		.poll(async () =>
			page.evaluate(() => Boolean(window.__atlas001Map.getSource('elevation-raster')))
		)
		.toBe(true);

	// Right-click details name the plate and how it moves.
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
	await expect(page.getByTestId('place-details')).toContainText('Plate');
	await expect(page.getByTestId('place-details')).toContainText('cm/yr');
});

async function generateWithPlates(page: import('@playwright/test').Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['tectonics', 'height', 'biomeMap']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
	await openLayers(page);
	await page.getByTestId('handles-plates').click();
	await page.getByTestId('show-plates').check();
	await closeLayers(page);
	await page.waitForFunction(
		() =>
			window.__atlas001Map
				.querySourceFeatures('plates')
				.some((f) => f.properties?.part === 'tip'),
		undefined,
		{ timeout: 20_000 }
	);
}

test("a plate's motion can be set from the inspector", async ({ page }) => {
	await generateWithPlates(page);
	// Clicking an arrow tip selects its plate.
	const tip = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const feature = map
			.querySourceFeatures('plates')
			.filter((f) => f.properties?.part === 'tip')
			.map((f) => ({
				id: f.properties!.plateId as string,
				p: map.project((f.geometry as GeoJSON.Point).coordinates as [number, number])
			}))
			.find(({ p }) => p.x > 30 && p.y > 30 && p.x < rect.width - 30 && p.y < rect.height - 30)!;
		return { id: feature.id, x: rect.left + feature.p.x, y: rect.top + feature.p.y };
	});
	await page.mouse.click(tip.x, tip.y);
	await expect(page.getByTestId('plate-inspector')).toBeVisible();
	await expect(page.getByTestId('plate-id')).toHaveText(tip.id);

	await page.getByTestId('plate-speed').fill('12');
	await page.getByTestId('plate-heading').fill('90');
	await page.getByTestId('apply-plate-motion').click();
	await expect(page.getByTestId('plate-motion')).toContainText('12.0 cm/yr towards 90°', {
		timeout: 30_000
	});
	await expect(page.getByTestId('plate-motion')).toContainText('set by hand');
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});
});

test("dragging a plate's arrow sets its motion", async ({ page }) => {
	await generateWithPlates(page);
	const tip = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const feature = map
			.querySourceFeatures('plates')
			.filter((f) => f.properties?.part === 'tip')
			.map((f) => ({
				id: f.properties!.plateId as string,
				p: map.project((f.geometry as GeoJSON.Point).coordinates as [number, number])
			}))
			.find(({ p }) => p.x > 80 && p.y > 80 && p.x < rect.width - 80 && p.y < rect.height - 80)!;
		return { id: feature.id, x: rect.left + feature.p.x, y: rect.top + feature.p.y };
	});
	const arrowEdited = () =>
		page.evaluate(
			(id) =>
				window.__atlas001Map
					.querySourceFeatures('plates')
					.find((f) => f.properties?.part === 'arrow' && f.properties?.plateId === id)?.properties
					?.edited as boolean | undefined,
			tip.id
		);
	expect(await arrowEdited()).toBe(false);
	await page.mouse.move(tip.x, tip.y);
	await page.mouse.down();
	await page.mouse.move(tip.x + 30, tip.y - 30, { steps: 5 });
	await page.mouse.up();
	await expect.poll(arrowEdited, { timeout: 30_000 }).toBe(true);
});

test('region colourings show over the vector relief', async ({ page }) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});
	const opacity = () =>
		page.evaluate(
			() => window.__atlas001Map.getPaintProperty('region-fill', 'fill-opacity') as number
		);
	// None by default: borders only, the relief undimmed.
	await openLayers(page);
	await expect(page.getByTestId('tint-plain')).toHaveAttribute('aria-pressed', 'true');
	expect(await opacity()).toBe(0);
	for (const colouring of ['land', 'plate', 'debug']) {
		await chooseTint(page, colouring);
		await expect.poll(opacity).toBeGreaterThan(0.3);
	}
});

test('the intra-plate stage shows hotspots and sutures, which the layers menu turns off and on', async ({
	page
}) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['intraplate', 'height']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
	const parts = () =>
		page.evaluate(() => [
			...new Set(
				window.__atlas001Map.querySourceFeatures('intraplate').map((f) => f.properties?.part)
			)
		]);

	// Off in a new world: the overlay competes with the map.
	await openLayers(page);
	await expect(page.getByTestId('show-intraplate')).not.toBeChecked();
	await closeLayers(page);

	// Opening the stage shows it, with hotspots, their tracks and the sutures.
	await page.getByTestId('stage-intraplate').click();
	await openLayers(page);
	await expect(page.getByTestId('show-intraplate')).toBeChecked();
	await expect(page.getByTestId('show-plates')).toBeChecked();
	await closeLayers(page);
	await expect.poll(async () => (await parts()).sort(), { timeout: 20_000 }).toContain('hotspot');
	expect(await parts()).toContain('suture');

	await openLayers(page);
	await page.getByTestId('show-intraplate').uncheck();
	await closeLayers(page);
	await expect.poll(async () => (await parts()).length).toBe(0);
	await openLayers(page);
	await page.getByTestId('show-intraplate').check();
	await closeLayers(page);
	await expect.poll(async () => (await parts()).length).toBeGreaterThan(0);

	// A new world opens in the default view, overlay off.
	await page.getByTestId('apply-seed').click();
	await openLayers(page);
	await expect(page.getByTestId('show-intraplate')).not.toBeChecked();
});

test('hotspots can be dragged, added by shift-click and removed from the inspector', async ({
	page
}) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['intraplate', 'height']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
	await openLayers(page);
	await page.getByTestId('handles-hotspots').click();
	await closeLayers(page);

	/** The hotspot handles, by id, with where each is on the screen. */
	const handles = () =>
		page.evaluate(() => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			const byId: Record<string, { lng: number; lat: number; x: number; y: number }> = {};
			for (const f of map.querySourceFeatures('hotspot-handles')) {
				const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates as [number, number];
				const p = map.project([lng, lat]);
				byId[f.properties!.hotspotId as string] = {
					lng,
					lat,
					x: rect.left + p.x,
					y: rect.top + p.y
				};
			}
			return {
				byId,
				rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
			};
		});
	await expect.poll(async () => Object.keys((await handles()).byId).length).toBeGreaterThan(0);
	// Only hotspots are handles: no control points or plate arrows.
	expect(
		await page.evaluate(() =>
			['control-points', 'plate-tip'].map((id) =>
				window.__atlas001Map.getLayoutProperty(id, 'visibility')
			)
		)
	).toEqual(['none', 'none']);

	// Drag one: its point moves, and stays where it was dropped.
	const { byId, rect } = await handles();
	const inside = (p: { x: number; y: number }) =>
		p.x > rect.left + 80 &&
		p.y > rect.top + 80 &&
		p.x < rect.left + rect.width - 80 &&
		p.y < rect.top + rect.height - 80;
	const [id, start] = Object.entries(byId).find(([, p]) => inside(p))!;
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(start.x + 40, start.y + 30, { steps: 5 });
	await page.mouse.up();
	await expect
		.poll(async () => {
			const moved = (await handles()).byId[id];
			return moved ? Math.hypot(moved.lng - start.lng, moved.lat - start.lat) : 0;
		})
		.toBeGreaterThan(0.5);
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});

	// Shift-click on open map, away from every handle, adds one.
	const count = Object.keys((await handles()).byId).length;
	const current = Object.values((await handles()).byId);
	let spot = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
	for (let k = 0; current.some((p) => Math.hypot(p.x - spot.x, p.y - spot.y) < 30); k++) {
		spot = {
			x: rect.left + 100 + ((k * 97) % (rect.width - 200)),
			y: rect.top + 100 + ((k * 61) % (rect.height - 200))
		};
	}
	await page.keyboard.down('Shift');
	await page.mouse.click(spot.x, spot.y);
	await page.keyboard.up('Shift');
	await expect.poll(async () => Object.keys((await handles()).byId).length).toBe(count + 1);
	expect((await handles()).byId['hs_m0000']).toBeDefined();
	await expect(page.getByTestId('hotspot-id')).toHaveText('hs_m0000');

	// Select the dragged one and remove it from the inspector.
	const dragged = (await handles()).byId[id]!;
	await page.mouse.click(dragged.x, dragged.y);
	await expect(page.getByTestId('hotspot-inspector')).toBeVisible();
	await expect(page.getByTestId('hotspot-id')).toHaveText(id);
	await page.getByTestId('remove-hotspot').click();
	await expect.poll(async () => Object.keys((await handles()).byId).length).toBe(count);
	expect((await handles()).byId[id]).toBeUndefined();
	await expect(page.getByTestId('hotspot-inspector')).toHaveCount(0);
});
