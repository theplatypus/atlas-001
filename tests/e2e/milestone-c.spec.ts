import { readFile } from 'node:fs/promises';
import { showParam } from './params.js';
import { expect, test, type Page } from '@playwright/test';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { openLayers, showRegionsAndPoints } from './layers.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

const STAGES = ['controlPoints', 'regions', 'landMask', 'height', 'flow', 'rivers'];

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
	// Rivers are drawn from tiles; wait until they are actually queryable.
	await page.waitForFunction(
		() => window.__atlas001Map.querySourceFeatures('rivers').length > 0,
		undefined,
		{ timeout: 20_000 }
	);
	// The default view hides region borders and handles; these tests use them.
	await showRegionsAndPoints(page);
}

async function openStage(page: Page, stage: string): Promise<void> {
	const header = page.getByTestId(`stage-${stage}`);
	if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
}

/**
 * Clicks the longest river's headwater segment, at its vertex farthest from
 * any control point, so the click lands on the river and not on a handle.
 */
async function clickLongestRiver(page: Page): Promise<void> {
	await page.evaluate(() => {
		const map = window.__atlas001Map;
		const byId = new Map<string, GeoJSON.Feature>();
		for (const feature of map.querySourceFeatures('rivers')) {
			byId.set(feature.properties!.edgeId as string, feature as GeoJSON.Feature);
		}
		const edges = [...byId.values()];
		const outgoing = new Map<string, GeoJSON.Feature>();
		for (const edge of edges) outgoing.set(edge.properties!.source as string, edge);
		const headwaters = new Set(edges.map((e) => e.properties!.source as string));
		for (const edge of edges) headwaters.delete(edge.properties!.target as string);

		let best: { length: number; first: GeoJSON.Feature } | undefined;
		for (const head of headwaters) {
			let node: string | undefined = head;
			let length = 0;
			let guard = 0;
			while (node && outgoing.has(node) && guard++ < 500) {
				const edge = outgoing.get(node)!;
				length += edge.properties!.length as number;
				node = edge.properties!.target as string;
			}
			if (!best || length > best.length) best = { length, first: outgoing.get(head)! };
		}
		const line = (best!.first.geometry as GeoJSON.LineString).coordinates;
		const handles = map
			.queryRenderedFeatures({ layers: ['control-points'] })
			.map((f) => map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]));
		const clearance = (at: [number, number]) => {
			const p = map.project(at);
			return Math.min(Infinity, ...handles.map((h) => Math.hypot(h.x - p.x, h.y - p.y)));
		};
		// Not the very ends, which the river shares with the next reach.
		const inner = line.length > 2 ? line.slice(1, -1) : line;
		let target = inner[0] as [number, number];
		for (const vertex of inner) {
			if (clearance(vertex as [number, number]) > clearance(target)) {
				target = vertex as [number, number];
			}
		}
		const point = map.project(target);
		const rect = map.getCanvas().getBoundingClientRect();
		map.getCanvas().dispatchEvent(
			new MouseEvent('click', {
				bubbles: true,
				clientX: rect.left + point.x,
				clientY: rect.top + point.y
			})
		);
	});
}

test('generates a river network on the map', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);

	const layers = await page.evaluate(() =>
		window.__atlas001Map.getStyle().layers.map((layer) => layer.id)
	);
	expect(layers).toContain('rivers');
	// Rivers draw over the terrain raster and the region fills.
	expect(layers.indexOf('rivers')).toBeGreaterThan(layers.indexOf('region-fill'));

	const network = await page.evaluate(() => {
		const byId = new Map<string, number>();
		for (const feature of window.__atlas001Map.querySourceFeatures('rivers')) {
			byId.set(feature.properties!.edgeId as string, feature.properties!.order as number);
		}
		return { edges: byId.size, maxOrder: Math.max(...byId.values()) };
	});
	expect(network.edges).toBeGreaterThan(20);
	// A branching network, not a set of parallel streams.
	expect(network.maxOrder).toBeGreaterThan(1);
});

test('clicking a river selects its DAG edge and highlights the path to the sea', async ({
	page
}) => {
	await openApp(page);
	await generateWorld(page);
	await clickLongestRiver(page);

	// The inspector switches to the river DAG on its own.
	await expect(page.getByTestId('mode-rivers')).toHaveClass(/active/);
	await expect(page.getByTestId('river-edge-inspector')).toBeVisible();
	const edgeId = await page.getByTestId('river-edge-id').innerText();
	expect(edgeId).toMatch(/^rvs_/);

	// The whole downstream path is highlighted, not just the clicked segment.
	const pathText = await page.getByTestId('river-path-length').innerText();
	const segments = Number(pathText.match(/^(\d+)/)![1]);
	expect(segments).toBeGreaterThan(1);

	// Filter shape is ['in', ['get','edgeId'], ['literal', [...ids]]].
	const highlightedIds = await page.evaluate(() => {
		const filter = window.__atlas001Map.getFilter('river-path') as unknown[];
		return (filter[2] as unknown[])[1] as string[];
	});
	expect(highlightedIds).toHaveLength(segments);
	expect(highlightedIds).toContain(edgeId);

	// Selection is bidirectional: walking downstream in the graph moves the map
	// highlight with it.
	await page.getByTestId('river-downstream').locator('button').first().click();
	await expect(page.getByTestId('river-edge-id')).not.toHaveText(edgeId);
	const nextFilter = await page.evaluate(
		() => window.__atlas001Map.getFilter('river-selected') as unknown[]
	);
	expect(nextFilter[2]).toBe(await page.getByTestId('river-edge-id').innerText());
});

test('the river inspector reports the network structure', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await page.getByTestId('mode-rivers').click();

	await expect(page.getByTestId('river-counts')).toBeVisible();
	const nodes = Number(await page.getByTestId('river-node-count').innerText());
	const edges = Number(await page.getByTestId('river-edge-count').innerText());
	const maxOrder = Number(await page.getByTestId('river-max-order').innerText());
	expect(nodes).toBeGreaterThan(edges);
	expect(maxOrder).toBeGreaterThan(1);
});

test('retuning rivers does not redo the flow routing', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await page.getByTestId('live-update').uncheck();

	// The river counts live in the river view of the inspector.
	await page.getByTestId('mode-rivers').click();
	const minCatchment = await showParam(page, 'rivers', 'rivers', 'minCatchment');
	await minCatchment.fill('8');
	await minCatchment.blur();

	// Flow routing is the expensive stage; only the extraction is stale.
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-flow')).toHaveAttribute('data-state', 'valid');
	await expect(page.getByTestId('stage-rivers')).toHaveAttribute('data-state', 'dirty');

	const before = Number(await page.getByTestId('river-edge-count').innerText());
	await page.getByTestId('run-all').click();
	await expect(page.getByTestId('stage-rivers')).toHaveAttribute('data-state', 'valid', {
		timeout: 30_000
	});
	// A stricter threshold means fewer rivers.
	await expect
		.poll(async () => Number(await page.getByTestId('river-edge-count').innerText()))
		.toBeLessThan(before);
});

test('runs flow routing in a web worker', async ({ page }) => {
	await openApp(page);
	await generateWorld(page);
	await openStage(page, 'flow');
	await expect(page.getByTestId('notes-flow')).toContainText('web worker');
});

test('generates a planet that wraps, and renders it on a globe', async ({ page }) => {
	await openApp(page);
	await page.getByTestId('world-size').selectOption('planet');
	await openLayers(page);
	await page.getByTestId('projection-globe').click();
	await generateWorld(page);

	// The map is actually on a sphere.
	const projection = await page.evaluate(
		() => (window.__atlas001Map.getProjection() as { type: string }).type
	);
	expect(projection).toBe('globe');

	// Regions join up across the antimeridian instead of being cut there. The
	// rendered tiles normalise coordinates back into range, so this has to be
	// checked against the world itself rather than what MapLibre is drawing.
	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('export-world').click();
	const file = await readFile((await (await downloadPromise).path())!);
	const { world: exported } = await worldSerializer.decode(file);
	const straddling = Object.values(exported.geometries.export()).filter((geometry) => {
		if (geometry.type !== 'Polygon') return false;
		const lons = geometry.coordinates[0]!.map((position) => position[0]!);
		return Math.min(...lons) < -180 || Math.max(...lons) > 180;
	}).length;
	expect(straddling).toBeGreaterThan(0);

	// Editing still works on a sphere: projection round-trips and hit testing
	// finds the region it should.
	const interaction = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const view = map.getCenter();
		const centroidOf = (feature: GeoJSON.Feature): [number, number] => {
			const ring = (feature.geometry as GeoJSON.Polygon).coordinates[0]!;
			let x = 0;
			let y = 0;
			for (const position of ring) {
				x += position[0]!;
				y += position[1]!;
			}
			return [x / ring.length, y / ring.length];
		};
		// Only the hemisphere facing the camera can be clicked: a point on the far
		// side still projects to the screen, but unprojecting there lands on the
		// near surface instead. So test with a region the viewer can actually see.
		let feature = map.querySourceFeatures('regions')[0]! as GeoJSON.Feature;
		let best = Infinity;
		for (const candidate of map.querySourceFeatures('regions')) {
			const [lon, lat] = centroidOf(candidate as GeoJSON.Feature);
			const distance = Math.hypot(lon - view.lng, lat - view.lat);
			if (distance < best) {
				best = distance;
				feature = candidate as GeoJSON.Feature;
			}
		}
		const centre = centroidOf(feature);
		const projected = map.project(centre);
		const back = map.unproject([projected.x, projected.y]);
		const hit = map.queryRenderedFeatures([projected.x, projected.y], {
			layers: ['region-fill']
		})[0];
		return {
			driftLon: Math.abs(back.lng - centre[0]),
			driftLat: Math.abs(back.lat - centre[1]),
			expected: feature.properties!.regionId as string,
			got: hit?.properties?.regionId as string | undefined
		};
	});
	expect(interaction.driftLon).toBeLessThan(0.01);
	expect(interaction.driftLat).toBeLessThan(0.01);
	expect(interaction.got).toBe(interaction.expected);
});
