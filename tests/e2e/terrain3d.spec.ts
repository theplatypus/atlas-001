import { expect, test, type Page } from '@playwright/test';
import { chooseMap, closeLayers, openLayers, showRegionsAndPoints } from './layers.js';

interface Detail {
	extent: { minX: number; minY: number; maxX: number; maxY: number };
	thresholdZoom: number;
	levelForZoom(zoom: number): number;
	elevation(x: number, y: number, level: number): number;
	regionAt(x: number, y: number, level: number): string | undefined;
}
/**
 * The page's test hooks, by a name of this file's own: another spec declares
 * the detail hook on the window with fewer members.
 */
interface Hooks {
	__atlas001Detail: () => Detail | undefined;
	__atlas001TileTimings: () => { kind: string; ms: number; tile: string }[] | undefined;
}
declare global {
	interface Window {
		__atlas001Map: import('maplibre-gl').Map;
	}
}

test.setTimeout(120_000);

async function generate(page: Page, size?: string, seed?: string): Promise<void> {
	await page.setViewportSize({ width: 1200, height: 800 });
	await page.goto('/');
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	if (size) await page.getByTestId('world-size').selectOption(size);
	if (seed) await page.getByTestId('seed-input').fill(seed);
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});
	await page.waitForFunction(() => Boolean((window as unknown as Hooks).__atlas001Detail()));
}

const demBuilds = (page: Page) =>
	page.evaluate(
		() =>
			((window as unknown as Hooks).__atlas001TileTimings() ?? []).filter(
				(t) => t.kind === 'dem'
			).length
	);

/**
 * Waits for the camera to stop, 3D relief's exaggeration to settle on the
 * zoom's - drawn and queried alike - and every tile in view, terrain
 * included, to load.
 */
async function settle(page: Page): Promise<void> {
	await page.waitForFunction(
		() => {
			const map = window.__atlas001Map;
			if (map.isMoving() || !map.areTilesLoaded()) return false;
			const live = (map as unknown as { terrain?: { exaggeration: number } }).terrain;
			if (!live) return true;
			const zoom = map.getZoom();
			const wanted = Math.min(10, Math.max(1, 2 ** ((12 - zoom) / 1.8)));
			return live.exaggeration === wanted && map.getTerrain()?.exaggeration === wanted;
		},
		undefined,
		{ timeout: 30_000 }
	);
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				const map = window.__atlas001Map;
				map.once('idle', () => resolve());
				map.triggerRepaint();
			})
	);
}

async function setTerrain(page: Page, on: boolean): Promise<void> {
	await openLayers(page);
	await page.getByTestId('terrain-3d').setChecked(on);
	await closeLayers(page);
	await settle(page);
}

/** The highest and a low land point of the world, sampled from its stored relief. */
async function summitAndPlain(page: Page) {
	return page.evaluate(() => {
		const detail = (window as unknown as Hooks).__atlas001Detail()!;
		const { minX, minY, maxX, maxY } = detail.extent;
		let summit = { x: 0, y: 0, e: -Infinity };
		let plain = { x: 0, y: 0, e: Infinity };
		for (let r = 1; r < 60; r++) {
			for (let c = 1; c < 90; c++) {
				const x = minX + ((maxX - minX) * c) / 90;
				const y = minY + ((maxY - minY) * r) / 60;
				const e = detail.elevation(x, y, 0);
				if (e > summit.e) summit = { x, y, e };
				if (e > 5 && e < plain.e) plain = { x, y, e };
			}
		}
		return { summit, plain };
	});
}

/** The place on raised ground under a point of the page. */
const groundUnder = (page: Page, point: { x: number; y: number }) =>
	page.evaluate((p) => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const ll = map.unproject([p.x - rect.left, p.y - rect.top]);
		return [ll.lng, ll.lat] as [number, number];
	}, point);

async function rightDrag(page: Page): Promise<void> {
	const box = (await page.getByTestId('map').boundingBox())!;
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down({ button: 'right' });
	await page.mouse.move(x + 80, y - 120, { steps: 10 });
	await page.mouse.up({ button: 'right' });
	await page.keyboard.press('Escape');
}

test('3D relief is off by default: flat, fixed, and no elevation tiles', async ({ page }) => {
	await generate(page);
	const map = () =>
		page.evaluate(() => {
			const m = window.__atlas001Map;
			return { pitch: m.getPitch(), bearing: m.getBearing(), terrain: m.getTerrain() };
		});
	expect(await map()).toEqual({ pitch: 0, bearing: 0, terrain: null });
	await expect(page.locator('.maplibregl-ctrl-compass')).toBeHidden();
	await openLayers(page);
	await expect(page.getByTestId('terrain-3d')).not.toBeChecked();
	await expect(page.getByTestId('terrain-exaggeration')).toHaveCount(0);
	await closeLayers(page);
	// A right-drag, which would tilt and turn a MapLibre map, does nothing.
	await rightDrag(page);
	expect(await map()).toEqual({ pitch: 0, bearing: 0, terrain: null });
	// Zoomed in, the relief tiles load but no elevation tiles are asked for.
	const { summit } = await summitAndPlain(page);
	await page.evaluate(
		([x, y]) => {
			const m = window.__atlas001Map;
			m.jumpTo({
				center: [x!, y!],
				zoom: (window as unknown as Hooks).__atlas001Detail()!.thresholdZoom + 2
			});
		},
		[summit.x, summit.y]
	);
	await settle(page);
	expect(await demBuilds(page)).toBe(0);
});

/** 3D relief's exaggeration at a zoom, as the map applies it. */
const exaggerationAt = (zoom: number) => Math.min(10, Math.max(1, 2 ** ((12 - zoom) / 1.8)));

test('3D relief raises the map, stretched by the zoom alone', async ({ page }) => {
	await generate(page);
	const { summit, plain } = await summitAndPlain(page);
	await setTerrain(page, true);
	const state = await page.evaluate(() => {
		const m = window.__atlas001Map;
		return { pitch: m.getPitch(), zoom: m.getZoom(), terrain: m.getTerrain() };
	});
	expect(state.pitch).toBeGreaterThan(30);
	// The whole region in view: ranges stand out.
	expect(state.terrain).toEqual({
		source: 'terrain-dem',
		exaggeration: exaggerationAt(state.zoom)
	});
	expect(state.terrain!.exaggeration).toBeGreaterThanOrEqual(3);
	expect(await demBuilds(page)).toBeGreaterThan(0);

	// The compass shows, and the ruler still sits just above the zoom buttons.
	await expect(page.locator('.maplibregl-ctrl-compass')).toBeVisible();
	const ruler = (await page.getByTestId('ruler-toggle').boundingBox())!;
	const zoomIn = (await page.locator('.maplibregl-ctrl-zoom-in').boundingBox())!;
	expect(ruler.y).toBeLessThan(zoomIn.y);

	// There is no exaggeration to set.
	await openLayers(page);
	await expect(page.getByTestId('terrain-3d')).toBeChecked();
	await expect(page.getByTestId('terrain-exaggeration')).toHaveCount(0);
	await closeLayers(page);

	// At two zooms over the summit, the exaggeration is the zoom's, and every
	// height stands in proportion to it.
	const at = async (zoom: number) => {
		await page.evaluate(
			([x, y, z]) => window.__atlas001Map.jumpTo({ center: [x!, y!], zoom: z! }),
			[summit.x, summit.y, zoom]
		);
		await settle(page);
		return page.evaluate(
			([s, p]) => {
				const m = window.__atlas001Map;
				const detail = (window as unknown as Hooks).__atlas001Detail()!;
				// The summit as the relief and elevation tiles of this zoom take it.
				const level = detail.levelForZoom(Math.max(0, m.getZoom() - 1));
				return {
					exaggeration: m.getTerrain()!.exaggeration!,
					high: m.queryTerrainElevation([s!.x, s!.y]) ?? 0,
					low: m.queryTerrainElevation([p!.x, p!.y]) ?? 0,
					summit: detail.elevation(s!.x, s!.y, level)
				};
			},
			[summit, plain]
		);
	};
	const far = await at(6);
	expect(far.exaggeration).toBeCloseTo(exaggerationAt(6), 9);
	expect(far.high).toBeGreaterThan(far.low + 100);
	// A step closer: the summit's raised height scales with the exaggeration.
	// The finer level of detail changes the summit itself - the stored cells
	// average a sharp crest the relief skeleton draws whole - so heights are
	// taken over the summit's elevation at each zoom's level.
	const near = await at(8);
	expect(near.exaggeration).toBeCloseTo(exaggerationAt(8), 9);
	const ratio =
		near.high / near.summit / (far.high / far.summit) / (near.exaggeration / far.exaggeration);
	expect(Math.abs(ratio - 1)).toBeLessThan(0.15);
	// True to scale up close.
	expect((await at(12)).exaggeration).toBe(1);

	// The exaggeration alone changing builds no tile again: back at zoom 8,
	// then a quarter-level zoom whose tiles are those of zoom 8. On a tilted
	// map a few tiles may come into view at its far edge; none is rebuilt.
	await at(8);
	const builtTiles = () =>
		page.evaluate(() =>
			((window as unknown as Hooks).__atlas001TileTimings() ?? [])
				.filter((t) => t.kind === 'dem')
				.map((t) => t.tile)
		);
	const before = await builtTiles();
	// Measured afresh from here: the record keeps only the last 500 tiles.
	await page.evaluate(() => {
		(window as unknown as Hooks).__atlas001TileTimings()!.length = 0;
		window.__atlas001Map.jumpTo({ zoom: 8.25 });
	});
	await settle(page);
	expect(
		await page.evaluate(() => window.__atlas001Map.getTerrain()!.exaggeration)
	).toBeCloseTo(exaggerationAt(8.25), 9);
	const fresh = await builtTiles();
	expect(fresh.filter((tile) => before.includes(tile))).toEqual([]);
});

test('a tilted map zooms steadily, and its relief eases to the zoom once at rest', async ({
	page
}) => {
	await generate(page);
	const { summit } = await summitAndPlain(page);
	await setTerrain(page, true);
	await page.evaluate(
		([x, y]) =>
			window.__atlas001Map.jumpTo({ center: [x!, y! - 0.4], zoom: 5, pitch: 65, bearing: -20 }),
		[summit.x, summit.y]
	);
	await settle(page);
	// Every frame: zoom, and the exaggeration drawn.
	await page.evaluate(() => {
		const map = window.__atlas001Map;
		const frames: number[][] = [];
		(window as unknown as { __frames: number[][] }).__frames = frames;
		map.on('render', () => {
			const live = (map as unknown as { terrain?: { exaggeration: number } }).terrain;
			frames.push([map.getZoom(), live?.exaggeration ?? 0]);
		});
	});
	const box = (await page.getByTestId('map').boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	for (let k = 0; k < 10; k++) {
		await page.mouse.wheel(0, -120);
		await page.waitForTimeout(60);
	}
	await settle(page);
	const frames = await page.evaluate(
		() => (window as unknown as { __frames: number[][] }).__frames
	);
	const camera = await page.evaluate(() => {
		const map = window.__atlas001Map;
		return { zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
	});
	// The wheel zoomed in, never back, with the relief as it was while it moved.
	const moving = frames.filter(([zoom], k) => k > 0 && zoom !== frames[k - 1]![0]);
	expect(moving.length).toBeGreaterThan(3);
	expect(moving.every(([, exaggeration]) => exaggeration === 10)).toBe(true);
	// (MapLibre itself nudges a zoom onto the terrain by a few ten-thousandths;
	// ground changing under the camera threw it back by hundredths and more.)
	for (let k = 1; k < frames.length; k++) {
		expect(frames[k]![0]).toBeGreaterThanOrEqual(frames[k - 1]![0]! - 0.005);
	}
	// At rest, the relief eased down to the zoom's, the camera left as it was.
	expect(camera.zoom).toBeGreaterThan(6.5);
	expect(
		await page.evaluate(() => window.__atlas001Map.getTerrain()!.exaggeration)
	).toBeCloseTo(exaggerationAt(camera.zoom), 9);
	const eased = frames.map(([, exaggeration]) => exaggeration!).filter((e) => e < 10);
	expect(eased.length).toBeGreaterThan(1);
	expect(camera.pitch).toBeCloseTo(65, 6);
	expect(camera.bearing).toBeCloseTo(-20, 6);
});

test('jumping back and forth over a high peak keeps the zoom asked for', async ({ page }) => {
	await generate(page, 'continent', 'bench-1');
	await setTerrain(page, true);
	// A small map: fewer tiles to build, and more frames drawn as it eases.
	await page.setViewportSize({ width: 700, height: 500 });
	// The very top: raised over four times at zoom 8, it stands higher than the
	// camera of zoom 12 does once the relief has eased down to true scale.
	const peak = await page.evaluate(() => {
		const detail = (window as unknown as Hooks).__atlas001Detail()!;
		const { minX, minY, maxX, maxY } = detail.extent;
		let top = { x: 0, y: 0, e: -Infinity };
		for (let r = 0.5; r < 200; r++) {
			for (let c = 0.5; c < 200; c++) {
				const x = minX + ((maxX - minX) * c) / 200;
				const y = minY + ((maxY - minY) * r) / 200;
				const e = detail.elevation(x, y, 0);
				if (e > top.e) top = { x, y, e };
			}
		}
		return top;
	});
	for (const zoom of [8, 12, 8, 12]) {
		// Every zoom drawn from the jump until the relief has eased to it.
		const drawn = await page.evaluate(
			async ([x, y, z, wanted]) => {
				const map = window.__atlas001Map;
				const live = () =>
					(map as unknown as { terrain: { exaggeration: number } }).terrain.exaggeration;
				const zooms: number[] = [];
				const record = () => zooms.push(map.getZoom());
				map.jumpTo({ center: [x!, y!], zoom: z!, pitch: 0 });
				map.on('render', record);
				const settled = () =>
					live() === wanted && map.getTerrain()?.exaggeration === wanted && map.areTilesLoaded();
				while (!settled()) await new Promise((resolve) => setTimeout(resolve, 50));
				map.off('render', record);
				return [...zooms, map.getZoom()];
			},
			[peak.x, peak.y, zoom, exaggerationAt(zoom)]
		);
		expect(Math.min(...drawn), `zoom ${zoom}`).toBeCloseTo(zoom, 6);
		expect(Math.max(...drawn), `zoom ${zoom}`).toBeCloseTo(zoom, 6);
		await settle(page);
		expect(await page.evaluate(() => window.__atlas001Map.getZoom())).toBeCloseTo(zoom, 6);
	}
});

test('turning 3D relief off returns to straight above, north up', async ({ page }) => {
	await generate(page);
	await setTerrain(page, true);
	await rightDrag(page);
	await page.evaluate(() => window.__atlas001Map.setBearing(40));
	expect(await page.evaluate(() => window.__atlas001Map.getBearing())).toBe(40);
	await setTerrain(page, false);
	expect(
		await page.evaluate(() => {
			const m = window.__atlas001Map;
			return { pitch: m.getPitch(), bearing: m.getBearing(), terrain: m.getTerrain() };
		})
	).toEqual({ pitch: 0, bearing: 0, terrain: null });
	await expect(page.locator('.maplibregl-ctrl-compass')).toBeHidden();
	await rightDrag(page);
	expect(await page.evaluate(() => window.__atlas001Map.getPitch())).toBe(0);
});

test('3D relief stays on over a new world and under any map', async ({ page }) => {
	await generate(page);
	await setTerrain(page, true);
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid', {
		timeout: 40_000
	});
	await settle(page);
	expect(await page.evaluate(() => window.__atlas001Map.getTerrain()?.source)).toBe(
		'terrain-dem'
	);
	// The new world's elevation tiles follow the new world shortly after it is
	// built: its summit stands up once they are in.
	await expect
		.poll(
			async () => {
				const { summit } = await summitAndPlain(page);
				// Terrain is only known where it is in view.
				return page.evaluate(
					([x, y]) => {
						const map = window.__atlas001Map;
						map.jumpTo({ center: [x!, y!] });
						return map.queryTerrainElevation([x!, y!]) ?? 0;
					},
					[summit.x, summit.y]
				);
			},
			{ timeout: 20_000 }
		)
		.toBeGreaterThan(100);
	await chooseMap(page, 'temperature');
	await closeLayers(page);
	await settle(page);
	expect(await page.evaluate(() => window.__atlas001Map.getTerrain()?.source)).toBe(
		'terrain-dem'
	);
	await openLayers(page);
	await expect(page.getByTestId('terrain-3d')).toBeChecked();
	await closeLayers(page);
	// Opening and closing a pipeline stage switches the view, not the 3D relief.
	const stage = page.getByTestId('stage-plates');
	await stage.click();
	await expect(stage).toHaveAttribute('aria-expanded', 'true');
	await expect
		.poll(() =>
			page.evaluate(() => window.__atlas001Map.getLayoutProperty('plate-arrow', 'visibility'))
		)
		.toBe('visible');
	expect(await page.evaluate(() => window.__atlas001Map.getTerrain()?.source)).toBe(
		'terrain-dem'
	);
	await stage.click();
	await expect(stage).toHaveAttribute('aria-expanded', 'false');
	expect(await page.evaluate(() => window.__atlas001Map.getTerrain()?.source)).toBe(
		'terrain-dem'
	);
});

test('a planet on the globe stands up in 3D relief', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await generate(page, 'planet');
	await openLayers(page);
	await page.getByTestId('projection-globe').click();
	await closeLayers(page);
	await settle(page);
	await setTerrain(page, true);
	const { summit, plain } = await summitAndPlain(page);
	await page.evaluate(
		([x, y]) => window.__atlas001Map.jumpTo({ center: [x!, y!], zoom: 3 }),
		[summit.x, summit.y]
	);
	await settle(page);
	const [high, low] = await page.evaluate(
		([s, p]) => {
			const m = window.__atlas001Map;
			return [
				m.queryTerrainElevation([s!.x, s!.y]) ?? 0,
				m.queryTerrainElevation([p!.x, p!.y]) ?? 0
			];
		},
		[summit, plain]
	);
	expect(high).toBeGreaterThan(Math.max(100, low!));
	expect(errors).toEqual([]);
});

/**
 * A tilted view of the world's highest mountain, about zoom 6, where the map
 * raises ground the most (10 times): the hardest case for what is picked
 * under the cursor.
 */
async function tiltedOverSummit(page: Page) {
	await generate(page);
	await showRegionsAndPoints(page);
	await setTerrain(page, true);
	const { summit } = await summitAndPlain(page);
	await page.evaluate(
		([x, y]) => {
			const m = window.__atlas001Map;
			// Looking at the summit from the south, a little below the middle
			// of the view: at the very centre the camera's own aim is the same
			// with or without terrain.
			m.jumpTo({
				center: [x!, y! - 1.5],
				zoom: (window as unknown as Hooks).__atlas001Detail()!.thresholdZoom + 1,
				pitch: 65,
				bearing: 20
			});
		},
		[summit.x, summit.y]
	);
	await settle(page);
	return summit;
}

/**
 * A whole pixel of the page on the summit's face towards the camera, where
 * the ground under neighbouring pixels agrees to a few pixels' worth and no
 * river, handle or other thin feature lies within the 4-pixel box a click
 * looks in first.
 *
 * The summit's own point lies on the skyline of its range: one pixel sees
 * it, the next the ground far behind. And at the zoom 3D relief is tilted
 * at, a pixel spans kilometres of steep valleys, so a click reports the
 * ground under its whole pixel, not under a point between pixels.
 */
const steadyOnSummit = (page: Page, summit: { x: number; y: number }) =>
	page.evaluate((s) => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const toward = ((map.getBearing() + 180) * Math.PI) / 180;
		const thin = new Set([
			'hotspot-handles',
			'plate-tip',
			'plate-arrow',
			'control-points',
			'river-nodes',
			'rivers',
			'rivers-intermittent'
		]);
		const ground = (x: number, y: number) => {
			const ll = map.unproject([x, y]);
			return [ll.lng, ll.lat];
		};
		for (let k = 1; k <= 60; k++) {
			const d = 0.005 * k;
			const target: [number, number] = [s.x + d * Math.sin(toward), s.y + d * Math.cos(toward)];
			const projected = map.project(target);
			// On a whole pixel of the page.
			const x = Math.round(rect.left + projected.x) - rect.left;
			const y = Math.round(rect.top + projected.y) - rect.top;
			const here = ground(x, y);
			const steady = [
				[1, 0],
				[-1, 0],
				[0, 1],
				[0, -1]
			].every(([dx, dy]) => {
				const there = ground(x + dx!, y + dy!);
				return Math.hypot(there[0]! - here[0]!, there[1]! - here[1]!) < 0.06;
			});
			if (!steady || Math.hypot(here[0]! - target[0], here[1]! - target[1]) > 0.06) continue;
			const near = map.queryRenderedFeatures([
				[x - 5, y - 5],
				[x + 5, y + 5]
			]);
			if (near.some((f) => thin.has(f.layer.id))) continue;
			return { x: rect.left + x, y: rect.top + y };
		}
		throw new Error('no steady point on the summit');
	}, summit);

const selectedRegion = (page: Page) =>
	page.evaluate(() => {
		const filter = window.__atlas001Map.getFilter('region-selected') as unknown[];
		return filter[2] as string;
	});

test('on tilted, raised ground a click selects the region seen under it', async ({ page }) => {
	const summit = await tiltedOverSummit(page);
	const point = await steadyOnSummit(page, summit);
	const [lng, lat] = await groundUnder(page, point);
	// The ground under the cursor is the summit, not the point of the flat map
	// behind it, which lies far beyond.
	expect(Math.hypot(lng - summit.x, lat - summit.y)).toBeLessThan(0.25);
	const flat = await page.evaluate((p) => {
		const map = window.__atlas001Map;
		const terrain = map.getTerrain();
		map.setTerrain(null);
		const rect = map.getCanvas().getBoundingClientRect();
		const ll = map.unproject([p.x - rect.left, p.y - rect.top]);
		map.setTerrain(terrain);
		return [ll.lng, ll.lat];
	}, point);
	expect(Math.hypot(flat[0]! - lng, flat[1]! - lat)).toBeGreaterThan(0.05);
	await settle(page);
	const expected = await page.evaluate(
		([x, y]) => {
			const detail = (window as unknown as Hooks).__atlas001Detail()!;
			return detail.regionAt(x!, y!, detail.levelForZoom(window.__atlas001Map.getZoom()));
		},
		[lng, lat]
	);
	expect(expected).toBeTruthy();
	// Clicks land on what was drawn: let the handles' frame settle first.
	await page.mouse.click(point.x, point.y);
	await expect.poll(() => selectedRegion(page)).toBe(expected);
});

test('a pin dropped on a raised summit reports the summit', async ({ page }) => {
	const summit = await tiltedOverSummit(page);
	await openLayers(page);
	await page.getByTestId('handles-none').click();
	await closeLayers(page);
	await settle(page);
	const point = await steadyOnSummit(page, summit);
	await page.mouse.click(point.x, point.y, { button: 'right' });
	const details = page.getByTestId('place-details');
	await expect(details).toContainText('Elevation');
	const [lng, lat] = await groundUnder(page, point);
	const expected = await page.evaluate(
		([x, y]) => {
			const detail = (window as unknown as Hooks).__atlas001Detail()!;
			return detail.elevation(x!, y!, detail.levelForZoom(window.__atlas001Map.getZoom()));
		},
		[lng, lat]
	);
	expect(expected).toBeGreaterThan(300);
	const text = await details.innerText();
	const shown = Number(/Elevation\s+(-?[\d.]+) m/.exec(text)![1]);
	// Picking a point on raised ground reads back a coarse depth, so the
	// place found under the cursor can be a few pixels off: on a steep summit,
	// some tens of metres.
	expect(Math.abs(shown - expected)).toBeLessThan(Math.max(15, 0.03 * expected));
});

test('a control point dragged on tilted ground lands where it is released', async ({ page }) => {
	await tiltedOverSummit(page);
	const start = await page.evaluate(() => {
		const map = window.__atlas001Map;
		const rect = map.getCanvas().getBoundingClientRect();
		const centre = { x: rect.width / 2, y: rect.height / 2 };
		const points = map
			.queryRenderedFeatures({ layers: ['control-points'] })
			.map((f) => ({
				id: f.properties!.pointId as string,
				p: map.project((f.geometry as GeoJSON.Point).coordinates as [number, number])
			}))
			.filter(({ p }) => p.y > rect.height * 0.3 && p.y < rect.height * 0.8);
		points.sort(
			(a, b) =>
				Math.hypot(a.p.x - centre.x, a.p.y - centre.y) -
				Math.hypot(b.p.x - centre.x, b.p.y - centre.y)
		);
		const best = points[0]!;
		return { id: best.id, x: rect.left + best.p.x, y: rect.top + best.p.y };
	});
	const end = { x: start.x + 50, y: start.y + 30 };
	const target = await groundUnder(page, end);
	// What two pixels cover on the raised, tilted ground where it is released.
	const aside = await groundUnder(page, { x: end.x + 2, y: end.y });
	const twoPixels = Math.hypot(aside[0] - target[0], aside[1] - target[1]);
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(end.x, end.y, { steps: 8 });
	await page.mouse.up();
	await expect(page.getByTestId('edit-count')).toHaveText('1');
	const landed = await page.evaluate(
		(id) =>
			(
				window.__atlas001Map
					.querySourceFeatures('control-points')
					.find((f) => f.properties?.pointId === id)?.geometry as GeoJSON.Point | undefined
			)?.coordinates,
		start.id
	);
	expect(landed).toBeTruthy();
	expect(Math.hypot(landed![0]! - target[0], landed![1]! - target[1])).toBeLessThan(
		Math.max(0.02, twoPixels)
	);
});

test('the ruler measures across raised ground', async ({ page }) => {
	await tiltedOverSummit(page);
	const box = (await page.getByTestId('map').boundingBox())!;
	const a = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.6 };
	const b = { x: box.x + box.width * 0.65, y: box.y + box.height * 0.5 };
	await page.getByTestId('ruler-toggle').click();
	await page.mouse.click(a.x, a.y);
	await page.mouse.click(b.x, b.y);
	const p = await groundUnder(page, a);
	const q = await groundUnder(page, b);
	const r = Math.PI / 180;
	const h =
		Math.sin(((q[1] - p[1]) * r) / 2) ** 2 +
		Math.cos(p[1] * r) * Math.cos(q[1] * r) * Math.sin(((q[0] - p[0]) * r) / 2) ** 2;
	const expected = ((2 * Math.asin(Math.sqrt(h)) * 180) / Math.PI) * 111.19;
	const shown = Number(
		(await page.getByTestId('ruler-distance').innerText()).replace(/[^0-9.]/g, '')
	);
	expect(Math.abs(shown - expected) / expected).toBeLessThan(0.01);
	await expect(page.getByTestId('region-inspector')).toHaveCount(0);
});

test('clicking the sky over a tilted map does nothing', async ({ page }) => {
	await generate(page);
	await showRegionsAndPoints(page);
	await setTerrain(page, true);
	await page.evaluate(() => window.__atlas001Map.jumpTo({ pitch: 75, zoom: 5 }));
	await settle(page);
	const box = (await page.getByTestId('map').boundingBox())!;
	const sky = { x: box.x + box.width / 2, y: box.y + 12 };
	expect(
		await page.evaluate((p) => {
			const map = window.__atlas001Map as unknown as {
				_camera: { transform: { isPointOnMapSurface(p: unknown, t?: unknown): boolean } };
				terrain: unknown;
				getCanvas(): HTMLCanvasElement;
			};
			const rect = map.getCanvas().getBoundingClientRect();
			const point = { x: p.x - rect.left, y: p.y - rect.top };
			return map._camera.transform.isPointOnMapSurface(point, map.terrain ?? undefined);
		}, sky)
	).toBe(false);
	await page.mouse.click(sky.x, sky.y);
	await page.mouse.click(sky.x, sky.y, { button: 'right' });
	await expect.poll(() => selectedRegion(page)).toBe('');
	await expect(page.getByTestId('place-details')).toHaveCount(0);
});

test('relief, vector and elevation tiles build within budget over the highest range', async ({
	page
}) => {
	await generate(page);
	await setTerrain(page, true);
	const { summit } = await summitAndPlain(page);
	for (const zoom of [8, 9, 10, 11, 12, 13, 14]) {
		await page.evaluate(
			([x, y, z]) => window.__atlas001Map.jumpTo({ center: [x!, y!], zoom: z! }),
			[summit.x, summit.y, zoom]
		);
		await settle(page);
	}
	const timings = await page.evaluate(
		() => (window as unknown as Hooks).__atlas001TileTimings() ?? []
	);
	// Median per tile, in ms. Mountains drawn from the relief skeleton cost
	// about 210 ms a relief tile and 70 ms a vector tile here (25 ms before);
	// an elevation tile reuses its relief tile's grid. Interpolating over a
	// tile would be faster but would no longer match the detail exactly.
	const budget = { dem: 300, relief: 300, vector: 120 };
	for (const kind of ['dem', 'relief', 'vector'] as const) {
		const times = timings
			.filter((t) => t.kind === kind)
			.map((t) => t.ms)
			.sort((a, b) => a - b);
		expect(times.length, kind).toBeGreaterThan(10);
		const median = times[times.length >> 1]!;
		console.log(
			`${kind} tiles: ${times.length}, median ${median.toFixed(1)} ms, max ${times.at(-1)!.toFixed(1)} ms`
		);
		expect(median, kind).toBeLessThanOrEqual(budget[kind]);
	}
});
