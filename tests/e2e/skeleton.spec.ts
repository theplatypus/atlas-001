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
	/** Per valley id, the same vertices on the map, and its order. */
	valleyCoords: Record<string, [number, number][]>;
	orders: Record<string, number>;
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
			valleyCoords: {},
			orders: {},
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
				result.valleyCoords[id] = (result.valleyCoords[id] ?? []).concat(line);
				result.orders[id] = p.order as number;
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

test('the relief skeleton is computed in a web worker', async ({ page }) => {
	await generateWorld(page);
	await page.getByTestId('stage-skeleton').click();
	await expect(page.getByTestId('notes-skeleton')).toContainText('web worker');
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

/** Shows the skeleton's handles, close enough in that valleys stand apart. */
async function showSkeleton(page: Page): Promise<void> {
	await generateWorld(page);
	await openLayers(page);
	await page.getByTestId('handles-skeleton').click();
	await closeLayers(page);
	await expect
		.poll(async () => Object.keys((await handles(page)).anchors).length)
		.toBeGreaterThan(20);
	await page.evaluate(() => {
		const map = window.__atlas001Map;
		map.jumpTo({ zoom: map.getZoom() + 2 });
	});
	await page.waitForTimeout(500);
}

interface Picked {
	id: string;
	order: number;
	/** Where it is clicked, on the page. */
	at: { x: number; y: number };
	/** Its line on the map, from its mouth up. */
	coords: [number, number][];
	/** Its tributaries drawn: the valleys whose mouths lie on its line. */
	tributaries: string[];
}

/** How far a point lies from a line drawn through vertices, px. */
function distanceToLine([px, py]: [number, number], line: [number, number][]): number {
	let best = Infinity;
	for (let k = 0; k + 1 < line.length; k++) {
		const [ax, ay] = line[k]!;
		const [bx, by] = line[k + 1]!;
		const dx = bx - ax;
		const dy = by - ay;
		const t = Math.max(
			0,
			Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))
		);
		best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
	}
	return best;
}

/**
 * Small valleys to click, smallest first, each at a vertex well inside the
 * view that no anchor or other valley's line comes near; with `branched`,
 * only those with tributaries drawn.
 */
function valleysToClick(h: Handles, branched: boolean): Picked[] {
	const inside = ([x, y]: [number, number]) =>
		x > h.rect.left + 80 &&
		y > h.rect.top + 80 &&
		x < h.rect.left + h.rect.width - 80 &&
		y < h.rect.top + h.rect.height - 80;
	const anchors = Object.values(h.anchors);
	const picked: Picked[] = [];
	const candidates = Object.keys(h.valleys)
		.filter((id) => !branched || h.orders[id]! >= 2)
		.sort((a, b) => h.orders[a]! - h.orders[b]! || (a < b ? -1 : 1));
	for (const id of candidates) {
		const line = h.valleys[id]!;
		// Not those joining its parent where it does: they are its siblings.
		const mouth = line[0]!;
		const tributaries = Object.keys(h.valleys).filter((other) => {
			const theirs = h.valleys[other]![0]!;
			return (
				other !== id &&
				distanceToLine(theirs, line) <= 2 &&
				Math.hypot(theirs[0] - mouth[0], theirs[1] - mouth[1]) > 2
			);
		});
		if (branched && tributaries.length === 0) continue;
		const vertex = line.find(
			(p) =>
				inside(p) &&
				anchors.every((a) => Math.hypot(a.x - p[0], a.y - p[1]) > 10) &&
				Object.entries(h.valleys).every(([other, l]) => other === id || distanceToLine(p, l) > 8)
		);
		if (!vertex) continue;
		picked.push({
			id,
			order: h.orders[id]!,
			at: { x: vertex[0], y: vertex[1] },
			coords: h.valleyCoords[id]!,
			tributaries
		});
	}
	return picked;
}

/** Those a click selects: what the map finds under them first, as the editor asks, is them. */
async function clickable(page: Page, valleys: Picked[]): Promise<Picked[]> {
	const hits = await page.evaluate(
		(points) => {
			const map = window.__atlas001Map;
			const rect = map.getCanvas().getBoundingClientRect();
			return points.map(({ x, y }) => {
				const box: [[number, number], [number, number]] = [
					[x - rect.left - 4, y - rect.top - 4],
					[x - rect.left + 4, y - rect.top + 4]
				];
				if (map.queryRenderedFeatures(box, { layers: ['skeleton-anchors'] }).length > 0) return '';
				const hit = map.queryRenderedFeatures(box, {
					layers: ['skeleton-valleys', 'skeleton-ridges']
				})[0];
				return (hit?.properties?.valleyId as string | undefined) ?? '';
			});
		},
		valleys.map((v) => v.at)
	);
	return valleys.filter((v, k) => hits[k] === v.id);
}

/** Clicks small valleys until one that joins another is selected. */
async function selectTributary(page: Page): Promise<Picked> {
	const valleys = await clickable(page, valleysToClick(await handles(page), false));
	for (const valley of valleys.slice(0, 12)) {
		await page.mouse.click(valley.at.x, valley.at.y);
		await expect(page.getByTestId('valley-id')).toHaveText(valley.id);
		if ((await page.getByTestId('valley-parent').count()) > 0) return valley;
	}
	throw new Error('no valley joining another to click');
}

const editCount = async (page: Page): Promise<number> =>
	Number(
		await page
			.getByTestId('edit-count')
			.textContent()
			.catch(() => '0')
	) || 0;

/** The valleys drawn as selected. */
const highlighted = (page: Page): Promise<string[]> =>
	page.evaluate(() => {
		const map = window.__atlas001Map;
		const ids = map
			.queryRenderedFeatures(undefined, { layers: ['skeleton-selected'] })
			.map((f) => f.properties!.valleyId as string);
		return [...new Set(ids)].sort();
	});

test('clicking a valley shows it in the inspector and highlights it', async ({ page }) => {
	await showSkeleton(page);
	const valley = await selectTributary(page);

	const inspector = page.getByTestId('valley-inspector');
	await expect(inspector).toBeVisible();
	await expect(page.getByTestId('valley-id')).toHaveText(valley.id);
	await expect(page.getByTestId('valley-order')).toHaveText(String(valley.order));
	await expect(page.getByTestId('valley-length')).toHaveText(/^[\d.]+ km$/);
	await expect(page.getByTestId('valley-area')).toHaveText(/^[\d,]+ km²$/);
	await expect(page.getByTestId('valley-bed')).toHaveText(
		/^-?\d+ m at its mouth, -?\d+ m at its head$/
	);
	await expect(page.getByTestId('valley-ice')).not.toBeEmpty();
	await expect(page.getByTestId('valley-parent')).toHaveText(/^vl_/);
	await expect(page.getByTestId('valley-tributaries')).toHaveText(/^\d+/);
	await expect(page.getByTestId('remove-valley')).toBeVisible();

	// Highlighted on the map, alone.
	await expect.poll(() => highlighted(page)).toEqual([valley.id]);

	// Following where it goes selects the valley it joins.
	const parent = (await page.getByTestId('valley-parent').textContent())!.trim();
	await page.getByTestId('valley-parent').click();
	await expect(page.getByTestId('valley-id')).toHaveText(parent);

	// Clicking a ridge shows its crest.
	const ridge = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const anchors = map
			.queryRenderedFeatures(undefined, { layers: ['skeleton-anchors', 'skeleton-valleys'] })
			.flatMap((f) => {
				const g = f.geometry;
				const points =
					g.type === 'Point'
						? [g.coordinates]
						: g.type === 'LineString'
							? g.coordinates
							: g.type === 'MultiLineString'
								? g.coordinates.flat()
								: [];
				return points.map((c) => map.project(c as [number, number]));
			});
		for (const f of map.queryRenderedFeatures(undefined, { layers: ['skeleton-ridges'] })) {
			const g = f.geometry as GeoJSON.LineString | GeoJSON.MultiLineString;
			const line = (g.type === 'LineString' ? g.coordinates : g.coordinates.flat()) as [
				number,
				number
			][];
			for (const c of line) {
				const p = map.project(c);
				if (p.x < 80 || p.y < 80 || p.x > rect.width - 80 || p.y > rect.height - 80) continue;
				if (anchors.some((a) => Math.hypot(a.x - p.x, a.y - p.y) < 10)) continue;
				return { x: rect.left + p.x, y: rect.top + p.y, id: f.properties!.ridgeId as string };
			}
		}
		return undefined;
	});
	expect(ridge).toBeDefined();
	await page.mouse.click(ridge!.x, ridge!.y);
	await expect(page.getByTestId('ridge-inspector')).toBeVisible();
	await expect(page.getByTestId('ridge-id')).toHaveText(ridge!.id);
	await expect(page.getByTestId('ridge-length')).toHaveText(/^[\d.]+ km$/);
	await expect(page.getByTestId('ridge-crest')).toHaveText(
		/^-?\d+ m at its highest, -?\d+ m at its lowest$/
	);
	await expect(page.getByTestId('valley-inspector')).toHaveCount(0);
});

test('removing a valley takes its tributaries with it, raises the ground and logs one edit', async ({
	page
}) => {
	await showSkeleton(page);
	const valley = (await clickable(page, valleysToClick(await handles(page), true)))[0]!;
	await page.mouse.click(valley.at.x, valley.at.y);
	await expect(page.getByTestId('valley-id')).toHaveText(valley.id);
	const edits = await editCount(page);

	// Up its line, away from the valley it joins: on its floor.
	const k = Math.floor(valley.coords.length * 0.6);
	const [x, y] = valley.coords[k]!;
	// Across the valley there, both ways: up to 3 km, in degrees.
	const [ax, ay] = valley.coords[Math.max(0, k - 1)]!;
	const [bx, by] = valley.coords[Math.min(valley.coords.length - 1, k + 1)]!;
	const kx = Math.cos((y * Math.PI) / 180);
	const along = Math.hypot((bx - ax) * kx, by - ay) || 1;
	const across = Array.from({ length: 12 }, (_, i) => {
		const km = (i < 6 ? -1 : 1) * (0.5 + (i % 6) * 0.5);
		const d = km / 111.32 / along;
		return [x - ((by - ay) * d) / kx, y + (bx - ax) * kx * d] as [number, number];
	});
	await page.waitForFunction(() =>
		Boolean((window as unknown as { __atlas001Detail: () => unknown }).__atlas001Detail())
	);
	const groundAt = (points: [number, number][]) =>
		page.evaluate(
			(points) =>
				points.map(([x, y]) =>
					(
						window as unknown as {
							__atlas001Detail: () => {
								elevation(x: number, y: number, level: number): number;
							};
						}
					)
						.__atlas001Detail()
						.elevation(x, y, 6)
				),
			points
		);
	const ground = async () => (await groundAt([[x, y]]))[0]!;
	const floor = await ground();
	// The high ground beside it: the valley was cut below it.
	const top = Math.max(...(await groundAt(across)));
	expect(top).toBeGreaterThan(floor + 30);

	await page.getByTestId('remove-valley').click();
	await expect(page.getByTestId('edit-count')).toHaveText(String(edits + 1));
	for (const stage of ['skeleton', 'height', 'rivers', 'biomeMap']) {
		await expect(page.getByTestId(`stage-${stage}`)).toHaveAttribute('data-state', 'valid', {
			timeout: 40_000
		});
	}
	// Gone from the inspector and from the map, with its tributaries.
	await expect(page.getByTestId('valley-inspector')).toHaveCount(0);
	await expect
		.poll(async () => {
			const after = await handles(page);
			return [valley.id, ...valley.tributaries].filter((id) => id in after.valleys);
		})
		.toEqual([]);
	// Where it ran, the ground has risen at least half way back to the high
	// ground beside it.
	await expect.poll(ground).toBeGreaterThan(floor + 0.5 * (top - floor));
});
