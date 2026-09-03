import { expect, test, type Page } from '@playwright/test';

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
}

async function openStage(page: Page, stage: string): Promise<void> {
	const header = page.getByTestId(`stage-${stage}`);
	if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
}

/** Clicks the middle of the longest river's headwater segment. */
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
		const middle = line[Math.floor(line.length / 2)] as [number, number];
		const point = map.project(middle);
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
	await openStage(page, 'rivers');
	await page.getByTestId('param-rivers-minDrainagePercent').fill('0.3');
	await page.getByTestId('param-rivers-minDrainagePercent').blur();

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
