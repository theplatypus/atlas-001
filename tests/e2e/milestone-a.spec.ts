import { expect, test, type Page } from '@playwright/test';
import { openLayers, closeLayers, showRegionsAndPoints, openExport } from './layers.js';

/**
 * Milestone A definition of done, driven through the real UI.
 *
 * Feature positions are projected through the live MapLibre instance rather
 * than hard-coded, so the test asserts behaviour instead of pixel layout.
 */
declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

async function openApp(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
}

/**
 * Hides the river layer and waits for it to actually leave the tiles.
 *
 * Rivers are drawn over the regions and are clickable, so a region click is
 * ambiguous while they are visible. Unchecking the box is not enough on its
 * own: the source data is re-tiled asynchronously, and a click landing in that
 * window still hits the old river geometry.
 */
async function hideRivers(page: Page): Promise<void> {
	await openLayers(page);
	await page.getByTestId('show-rivers').uncheck();
	await closeLayers(page);
	await page.waitForFunction(() => window.__atlas001Map.querySourceFeatures('rivers').length === 0);
}

async function generate(page: Page): Promise<void> {
	await page.getByTestId('run-all').click();
	// Wait for the whole pipeline, not just the regions: later stages keep the
	// store busy and would swallow the next interaction.
	for (const stage of ['controlPoints', 'regions', 'landMask', 'height']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid');
	}
	// The default view hides region borders and handles; these tests use them.
	await showRegionsAndPoints(page);
}

/** Screen position of a rendered feature, in CSS pixels. */
async function featurePoint(
	page: Page,
	source: 'control-points' | 'regions',
	index: number
): Promise<{ x: number; y: number; id: string }> {
	await waitForTiles(page);
	return page.evaluate(
		({ source, index }) => {
			const map = window.__atlas001Map;
			const features = map.querySourceFeatures(source);
			const seen = new Map<string, GeoJSON.Feature>();
			for (const feature of features) {
				const key = (feature.properties?.pointId ?? feature.properties?.regionId) as string;
				if (!seen.has(key)) seen.set(key, feature as GeoJSON.Feature);
			}
			const keys = [...seen.keys()].sort();
			const id = keys[index]!;
			const feature = seen.get(id)!;
			const position =
				feature.geometry.type === 'Point'
					? (feature.geometry.coordinates as [number, number])
					: ((feature.properties!.centroidX
							? [feature.properties!.centroidX, feature.properties!.centroidY]
							: (feature.geometry as GeoJSON.Polygon).coordinates[0]![0]) as [number, number]);
			const projected = map.project(position);
			const rect = map.getCanvas().getBoundingClientRect();
			return { x: rect.left + projected.x, y: rect.top + projected.y, id };
		},
		{ source, index }
	);
}

/** Waits until MapLibre has finished re-tiling, so rendered queries are meaningful. */
async function waitForTiles(page: Page): Promise<void> {
	await page.waitForFunction(() => {
		const map = window.__atlas001Map;
		return (
			map.loaded() &&
			map.areTilesLoaded() &&
			map.isSourceLoaded('regions') &&
			map.isSourceLoaded('control-points')
		);
	});
}

/**
 * Counts rendered control points that do not fall inside their own region.
 *
 * A Voronoi cell contains exactly one generator by construction, so anything
 * other than zero means the two layers are showing different worlds.
 */
async function pointsOutsideOwnCell(page: Page): Promise<{ bad: number; total: number }> {
	await waitForTiles(page);
	return page.evaluate(() => {
		const map = window.__atlas001Map;
		const points = new Map<string, [number, number]>();
		for (const feature of map.querySourceFeatures('control-points')) {
			points.set(
				feature.properties!.pointId as string,
				(feature.geometry as GeoJSON.Point).coordinates as [number, number]
			);
		}
		let bad = 0;
		for (const [id, coordinates] of points) {
			const projected = map.project(coordinates);
			const hit = map.queryRenderedFeatures([projected.x, projected.y], {
				layers: ['region-fill']
			})[0];
			if (hit?.properties?.regionId !== `rg_${id.slice(3)}`) bad += 1;
		}
		return { bad, total: points.size };
	});
}

test('generate, inspect, edit, regenerate, export and reload a world', async ({ page }) => {
	await openApp(page);

	// --- generate ---
	await expect(page.getByTestId('stage-controlPoints')).toHaveAttribute('data-state', 'missing');
	await generate(page);
	const regionCount = await page.getByTestId('region-node-count').innerText();
	const edgeCount = await page.getByTestId('region-edge-count').innerText();
	expect(Number(regionCount)).toBeGreaterThan(100);
	expect(Number(edgeCount)).toBeGreaterThan(Number(regionCount));

	// --- select a region on the map, read it as a graph node ---
	await hideRivers(page);
	const canvas = page.getByTestId('map');
	const box = (await canvas.boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await expect(page.getByTestId('region-inspector')).toBeVisible();
	const selectedRegion = await page.getByTestId('region-id').innerText();
	const degree = Number(await page.getByTestId('region-degree').innerText());
	expect(degree).toBeGreaterThan(2);
	await expect(page.getByTestId('region-neighbors').locator('li')).toHaveCount(degree);

	// --- selection works from the graph side too ---
	await page.getByTestId('region-neighbors').locator('li button').first().click();
	await expect(page.getByTestId('region-id')).not.toHaveText(selectedRegion);

	// --- drag a control point, with auto-regeneration off ---
	// Manual mode is what exercises the dirty-state machinery.
	await page.getByTestId('live-update').uncheck();
	const point = await featurePoint(page, 'control-points', 5);
	await page.mouse.move(point.x, point.y);
	await page.mouse.down();
	await page.mouse.move(point.x + 25, point.y - 20, { steps: 8 });
	await page.mouse.up();

	await expect(page.getByTestId('status')).toContainText('Moved');
	await expect(page.getByTestId('edit-count')).toHaveText('1');
	// The control points are still valid; only what derives from them is dirty.
	await expect(page.getByTestId('stage-controlPoints')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'dirty');
	// The map itself must say its polygons are stale, not just the side panel.
	await expect(page.getByTestId('stale-regions-banner')).toBeVisible();

	// --- regenerate the dirty stage ---
	await page.getByTestId('run-all').click();
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stale-regions-banner')).toBeHidden();

	// --- export ---
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	const referenceRegion = await page.getByTestId('region-id').innerText();
	const referenceNeighbors = await page.getByTestId('region-neighbors').innerText();
	const referenceGeometries = await page.getByTestId('geometry-count').innerText();

	const downloadPromise = page.waitForEvent('download');
	await openExport(page);
	await page.getByTestId('export-world').click();
	const download = await downloadPromise;
	const exportPath = (await download.path())!;

	// --- reload and import ---
	await openApp(page);
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'missing');
	await page.getByTestId('import-file').setInputFiles(exportPath);
	await expect(page.getByTestId('status')).toContainText('Loaded world');

	// Same topology and geometry, without regenerating anything.
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('region-node-count')).toHaveText(regionCount);
	await expect(page.getByTestId('region-edge-count')).toHaveText(edgeCount);
	await expect(page.getByTestId('geometry-count')).toHaveText(referenceGeometries);
	await expect(page.getByTestId('edit-count')).toHaveText('1');

	// The reload reset the view toggles, so show the regions and hide the
	// rivers again before clicking the same spot.
	await showRegionsAndPoints(page);
	await hideRivers(page);
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await expect(page.getByTestId('region-id')).toHaveText(referenceRegion);
	expect(await page.getByTestId('region-neighbors').innerText()).toBe(referenceNeighbors);
});

test('the same seed reproduces the same world', async ({ page }) => {
	await openApp(page);
	await generate(page);
	const first = await page.getByTestId('region-edge-count').innerText();

	// "Generate new world" resets and runs the pipeline on its own.
	await page.getByTestId('seed-input').fill('another-seed');
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	const other = await page.getByTestId('region-edge-count').innerText();

	await page.getByTestId('seed-input').fill('atlas-01');
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('region-edge-count')).toHaveText(first);
	expect(other).not.toBe(first);
});

test('auto-regeneration keeps the regions in step with a dragged point', async ({ page }) => {
	await openApp(page);
	await generate(page);
	await expect(page.getByTestId('live-update')).toBeChecked();

	const point = await featurePoint(page, 'control-points', 7);
	await page.mouse.move(point.x, point.y);
	await page.mouse.down();
	await page.mouse.move(point.x + 25, point.y - 20, { steps: 8 });
	await page.mouse.up();

	await expect(page.getByTestId('edit-count')).toHaveText('1');
	// No dirty state left behind, and no stale banner.
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stale-regions-banner')).toBeHidden();

	// Every rendered control point still sits inside its own cell.
	const mismatches = await pointsOutsideOwnCell(page);
	expect(mismatches.total).toBeGreaterThan(100);
	expect(mismatches.bad).toBe(0);
});

test('a drag released outside the map still ends cleanly', async ({ page }) => {
	// Regression: the drag used to be tracked with map.on('mouseup'), which only
	// fires over the canvas. Releasing over a side panel left the point glued to
	// the cursor, dragPan disabled, and the control-point layer frozen on its
	// preview data - so every later regeneration rendered one point in the wrong
	// cell.
	await openApp(page);
	await generate(page);

	const point = await featurePoint(page, 'control-points', 3);
	await page.mouse.move(point.x, point.y);
	await page.mouse.down();
	await page.mouse.move(point.x - 60, point.y - 40, { steps: 6 });
	// Release over the left panel, well outside the map canvas.
	await page.mouse.move(80, 300, { steps: 6 });
	await page.mouse.up();

	// Auto-regeneration is on, so the status has already moved past "Moved";
	// the edit log is the durable evidence that the drag committed.
	await expect(page.getByTestId('edit-count')).toHaveText('1');
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');

	// Map interaction is restored and the layers agree with each other again.
	const dragPan = await page.evaluate(() => window.__atlas001Map.dragPan.isEnabled());
	expect(dragPan).toBe(true);
	const state = await pointsOutsideOwnCell(page);
	expect(state.total).toBeGreaterThan(100);
	expect(state.bad).toBe(0);

	// And a fresh world still renders consistently afterwards.
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-regions')).toHaveAttribute('data-state', 'valid');
	// A new world opens on the default view, without regions or points.
	await showRegionsAndPoints(page);
	const afterReset = await pointsOutsideOwnCell(page);
	expect(afterReset.total).toBeGreaterThan(100);
	expect(afterReset.bad).toBe(0);
});

test('side panels collapse so the map keeps usable width', async ({ page }) => {
	// Regression: with fixed 20rem/22rem panels the map was squeezed to a sliver
	// on a narrow window - below about 1100px it disappeared entirely.
	await page.setViewportSize({ width: 900, height: 800 });
	await openApp(page);

	const mapWidth = async (): Promise<number> =>
		(await page.getByTestId('map').boundingBox())!.width;

	// Too narrow for three columns, so the panels start out of the way.
	expect(await mapWidth()).toBeGreaterThan(700);
	await expect(page.getByTestId('toggle-left-panel')).toHaveAttribute('aria-expanded', 'false');

	// They can still be opened, and the map gives up only part of its width.
	await page.getByTestId('toggle-left-panel').click();
	await expect(page.getByTestId('toggle-left-panel')).toHaveAttribute('aria-expanded', 'true');
	await expect(page.getByTestId('seed-input')).toBeVisible();
	const withPanel = await mapWidth();
	expect(withPanel).toBeGreaterThan(400);
	expect(withPanel).toBeLessThan(900);

	await page.getByTestId('toggle-left-panel').click();
	expect(await mapWidth()).toBeGreaterThan(700);
});

test('a planet opens on the globe and fits the pane', async ({ page }) => {
	await openApp(page);
	await page.getByTestId('world-size').selectOption('planet');
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-rivers')).toHaveAttribute('data-state', 'valid');

	await openLayers(page);
	await expect(page.getByTestId('projection-globe')).toHaveAttribute('aria-pressed', 'true');
	// Fitting the bounds of a whole planet would put the camera on its surface;
	// the globe has to be framed from far enough away to be seen whole.
	const framed = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const container = map.getContainer();
		// Its edge is the furthest from the centre any point of the equator shows.
		const centre = map.project([0, 0]).x;
		let radius = 0;
		for (let lon = 0; lon <= 90; lon += 1) {
			radius = Math.max(radius, map.project([lon, 0]).x - centre);
		}
		return {
			diameter: 2 * radius,
			shortest: Math.min(container.clientWidth, container.clientHeight)
		};
	});
	expect(framed.diameter).toBeLessThan(framed.shortest * 0.85);
	expect(framed.diameter).toBeGreaterThan(framed.shortest * 0.7);
});

test('the flat map, once chosen, is kept for the next planet; a region is always flat', async ({
	page
}) => {
	await openApp(page);
	await page.getByTestId('world-size').selectOption('planet');
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-rivers')).toHaveAttribute('data-state', 'valid');
	await openLayers(page);

	const generate = async () => {
		await page.getByTestId('apply-seed').click();
		await expect(page.getByTestId('world-placeholder')).toBeVisible();
		await expect(page.getByTestId('world-placeholder')).toHaveCount(0);
		// Clicking outside the layers panel closed it.
		await openLayers(page);
	};
	const flat = page.getByTestId('projection-flat');
	await flat.click();
	await generate();
	await expect(flat).toHaveAttribute('aria-pressed', 'true');
	await page.getByTestId('projection-globe').click();
	await page.getByTestId('world-size').selectOption('region');
	await generate();
	await expect(flat).toHaveAttribute('aria-pressed', 'true');
});
