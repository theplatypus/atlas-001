import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { closeLayers, openLayers } from './layers.js';

declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

async function generateWorld(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('apply-seed').click();
	for (const stage of ['skeleton', 'height', 'rivers', 'biomeMap']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
}

interface Handles {
	/** Anchors on screen, page pixels, by id. */
	anchors: Record<string, { x: number; y: number; confluence: boolean; outlet: boolean }>;
	/** Per valley id, its line's vertices on screen. */
	valleys: Record<string, [number, number][]>;
	ridges: number;
	rect: { left: number; top: number; width: number; height: number };
}

/** The skeleton's handles as drawn, on the page. */
const handles = (page: Page): Promise<Handles> =>
	page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const onPage = (lng: number, lat: number): [number, number] => {
			const p = map.project([lng, lat]);
			return [rect.left + p.x, rect.top + p.y];
		};
		const result: Handles = {
			anchors: {},
			valleys: {},
			ridges: 0,
			rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
		};
		for (const f of map.querySourceFeatures('skeleton-handles')) {
			const p = f.properties!;
			if (p.part === 'anchor') {
				const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates as [number, number];
				const [x, y] = onPage(lng, lat);
				result.anchors[p.anchorId as string] = {
					x,
					y,
					confluence: p.confluence === true,
					outlet: p.outlet === true
				};
			} else if (p.part === 'valley') {
				// Lines are cut into pieces at tile edges.
				const g = f.geometry as GeoJSON.LineString | GeoJSON.MultiLineString;
				const line = (g.type === 'LineString' ? g.coordinates : g.coordinates.flat()) as [
					number,
					number
				][];
				const id = p.valleyId as string;
				result.valleys[id] = (result.valleys[id] ?? []).concat(
					line.map(([lng, lat]) => onPage(lng, lat))
				);
			} else if (p.part === 'ridge') {
				result.ridges++;
			}
		}
		return result;
	});

/** The valleys whose lines pass within `px` of a point on the page. */
function valleysAt(h: Handles, at: { x: number; y: number }, px = 2): string[] {
	return Object.entries(h.valleys)
		.filter(([, line]) => line.some(([x, y]) => Math.hypot(x - at.x, y - at.y) <= px))
		.map(([id]) => id)
		.sort();
}

test('the relief skeleton stage shows ridges and valleys with their handles, over hillshade and without contours', async ({
	page
}) => {
	await generateWorld(page);
	await page.getByTestId('stage-skeleton').click();
	await openLayers(page);
	const pressed = (id: string) => page.getByTestId(id).getAttribute('aria-pressed');
	expect(await pressed('handles-skeleton')).toBe('true');
	expect(await pressed('map-elevation')).toBe('true');
	await expect(page.getByTestId('hillshade')).toBeChecked();
	await expect(page.getByTestId('show-contours')).not.toBeChecked();
	await closeLayers(page);
	const visible = (layer: string) =>
		page.evaluate((id) => window.__atlas001Map.getLayoutProperty(id, 'visibility'), layer);
	for (const layer of ['skeleton-ridges', 'skeleton-valleys', 'skeleton-anchors']) {
		expect(await visible(layer), layer).toBe('visible');
	}
	// Only the skeleton's handles.
	for (const layer of ['control-points', 'plate-tip', 'hotspot-handles']) {
		expect(await visible(layer), layer).toBe('none');
	}
	await expect
		.poll(async () => Object.keys((await handles(page)).anchors).length)
		.toBeGreaterThan(20);
	const h = await handles(page);
	expect(Object.keys(h.anchors).length).toBeLessThanOrEqual(2000);
	expect(Object.keys(h.valleys).length).toBeGreaterThan(0);
	expect(h.ridges).toBeGreaterThan(0);

	// Zooming in brings out smaller valleys.
	const before = Object.keys(h.valleys).length;
	const box = (await page.getByTestId('map').boundingBox())!;
	const mountain = Object.values(h.anchors).find(
		(a) =>
			a.x > box.x + 100 &&
			a.y > box.y + 100 &&
			a.x < box.x + box.width - 100 &&
			a.y < box.y + box.height - 100
	)!;
	await page.evaluate(
		([x, y]) => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			map.jumpTo({
				center: map.unproject([x! - rect.left, y! - rect.top]),
				zoom: map.getZoom() + 3
			});
		},
		[mountain.x, mountain.y]
	);
	await expect
		.poll(async () => {
			const zoomed = await handles(page);
			const inner = Object.values(zoomed.valleys).filter((line) =>
				line.some(
					([x, y]) =>
						x > zoomed.rect.left &&
						y > zoomed.rect.top &&
						x < zoomed.rect.left + zoomed.rect.width &&
						y < zoomed.rect.top + zoomed.rect.height
				)
			);
			return inner.length;
		})
		.toBeGreaterThan(Math.min(before, 3));
});

test('dragging a confluence bends the valleys meeting there, logs one edit and regenerates', async ({
	page
}) => {
	await generateWorld(page);
	await openLayers(page);
	await page.getByTestId('handles-skeleton').click();
	await closeLayers(page);
	await expect
		.poll(async () => Object.keys((await handles(page)).anchors).length)
		.toBeGreaterThan(20);
	// Close enough that the anchor where tributaries join stands clear of the others.
	await page.evaluate(() => {
		const map = window.__atlas001Map;
		map.jumpTo({ zoom: map.getZoom() + 2 });
	});
	await page.waitForTimeout(500);
	const h = await handles(page);
	const inside = (p: { x: number; y: number }) =>
		p.x > h.rect.left + 120 &&
		p.y > h.rect.top + 120 &&
		p.x < h.rect.left + h.rect.width - 120 &&
		p.y < h.rect.top + h.rect.height - 120;
	// The confluence the most valleys drawn meet at: a trunk and the
	// tributaries joining it there, at least one.
	const [id, start] = Object.entries(h.anchors)
		.filter(([, a]) => a.confluence && !a.outlet && inside(a))
		.sort(([, a], [, b]) => valleysAt(h, b).length - valleysAt(h, a).length)[0]!;
	expect(valleysAt(h, start).length).toBeGreaterThanOrEqual(2);
	const meeting = valleysAt(h, start);
	const edits =
		Number(
			await page
				.getByTestId('edit-count')
				.textContent()
				.catch(() => '0')
		) || 0;

	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	const to = { x: start.x + 45, y: start.y + 30 };
	await page.mouse.move(to.x, to.y, { steps: 6 });
	// Mid-drag: the valleys meeting there follow the cursor; nothing is logged yet.
	await expect.poll(async () => valleysAt(await handles(page), to, 3)).toEqual(meeting);
	await expect(page.getByTestId('stage-height')).toHaveAttribute('data-state', 'valid');
	await page.mouse.up();

	await expect(page.getByTestId('edit-count')).toHaveText(String(edits + 1));
	for (const stage of ['height', 'rivers', 'biomeMap']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
	// After regeneration the anchor stays where it was dropped, with the valleys there.
	await expect
		.poll(async () => {
			const after = (await handles(page)).anchors[id];
			return after ? Math.hypot(after.x - to.x, after.y - to.y) : Infinity;
		})
		.toBeLessThan(2);
	expect(valleysAt(await handles(page), to, 3)).toEqual(meeting);
});
