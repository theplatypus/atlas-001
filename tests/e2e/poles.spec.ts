import { expect, test, type Page } from '@playwright/test';
import { chooseMap, closeLayers, openLayers } from './layers.js';

interface Hooks {
	__atlas001Map: import('maplibre-gl').Map;
	__atlas001Caps: () => boolean | undefined;
	__atlas001Detail: () =>
		| {
				levelForZoom(zoom: number): number;
				isLand(x: number, y: number, level: number): boolean;
				lakePotential(x: number, y: number, level: number): number;
				rivers: readonly { order: number }[];
				riverLine(river: number, level: number): [number, number][];
		  }
		| undefined;
}

/** Where Web Mercator stops, and the map's tiles with it. */
const LIMIT = 85.0511;

async function openPlanet(page: Page): Promise<string[]> {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.setViewportSize({ width: 1200, height: 800 });
	await page.goto('/');
	await page.waitForFunction(() => Boolean((window as unknown as Hooks).__atlas001Map));
	await page.getByTestId('world-size').selectOption('planet');
	// Land, sea and rivers about both poles.
	await page.getByTestId('seed-input').fill('bench-2');
	await page.getByTestId('apply-seed').click();
	await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
	await page.waitForFunction(() => Boolean((window as unknown as Hooks).__atlas001Detail()));
	return errors;
}

/** Moves the camera, and waits for the map and its poles to be drawn. */
async function look(page: Page, lat: number, zoom: number): Promise<void> {
	await page.evaluate(
		([lat, zoom]) =>
			void (window as unknown as Hooks).__atlas001Map.jumpTo({ center: [0, lat!], zoom: zoom! }),
		[lat, zoom]
	);
	await settle(page);
}

async function settle(page: Page): Promise<void> {
	await page.waitForFunction(() => {
		const { __atlas001Map: map, __atlas001Caps: caps } = window as unknown as Hooks;
		return !map.isMoving() && map.areTilesLoaded() && caps() === true;
	});
	await page.evaluate(
		() =>
			new Promise<void>((resolve) => {
				const map = (window as unknown as Hooks).__atlas001Map;
				map.once('idle', () => resolve());
				map.triggerRepaint();
			})
	);
}

async function showCaps(page: Page, shown: boolean): Promise<void> {
	await page.evaluate((shown) => {
		const map = (window as unknown as Hooks).__atlas001Map;
		map.setLayoutProperty('polar-caps', 'visibility', shown ? 'visible' : 'none');
	}, shown);
	await settle(page);
}

/** Colours round a pole a little below the limit, where a cap laps over the map. */
async function readRim(page: Page, pole: 1 | -1): Promise<[number, number, number][]> {
	const picture = (await page.screenshot()).toString('base64');
	return page.evaluate(
		async ({ picture, from }) => {
			const map = (window as unknown as Hooks).__atlas001Map;
			const image = new Image();
			image.src = `data:image/png;base64,${picture}`;
			await image.decode();
			const canvas = new OffscreenCanvas(image.width, image.height);
			const context = canvas.getContext('2d')!;
			context.drawImage(image, 0, 0);
			const { data } = context.getImageData(0, 0, image.width, image.height);
			const box = map.getCanvas().getBoundingClientRect();
			return Array.from({ length: 360 }, (_, lon): [number, number, number] => {
				const at = map.project([lon - 180, from]);
				const i = 4 * (Math.round(at.y + box.y) * image.width + Math.round(at.x + box.x));
				return [data[i]!, data[i + 1]!, data[i + 2]!];
			});
		},
		{ picture, from: pole * (LIMIT - 0.12) }
	);
}

/** What the screen shows about a pole, against what the world has there. */
async function readPole(page: Page, pole: 1 | -1) {
	const picture = (await page.screenshot()).toString('base64');
	return page.evaluate(
		async ({ picture, pole }) => {
			const { __atlas001Map: map, __atlas001Detail } = window as unknown as Hooks;
			const detail = __atlas001Detail()!;
			const level = detail.levelForZoom(map.getZoom());
			const image = new Image();
			image.src = `data:image/png;base64,${picture}`;
			await image.decode();
			const canvas = document.createElement('canvas');
			canvas.width = image.width;
			canvas.height = image.height;
			const context = canvas.getContext('2d')!;
			context.drawImage(image, 0, 0);
			const { data } = context.getImageData(0, 0, image.width, image.height);
			const box = map.getCanvas().getBoundingClientRect();
			/** The colour at a place so many degrees from the equator; nothing off the map. */
			const colour = (lon: number, from: number): [number, number, number] | undefined => {
				const at = map.project([lon, pole * from]);
				if (at.x < 60 || at.y < 60 || at.x > box.width - 90 || at.y > box.height - 60) return;
				const i = 4 * (Math.round(at.y + box.y) * image.width + Math.round(at.x + box.x));
				return [data[i]!, data[i + 1]!, data[i + 2]!];
			};
			// Water and sea ice are bluer than any land.
			const blue = ([r, , b]: [number, number, number]) => b - r;
			const land = (lon: number, from: number) => detail.isLand(lon, pole * from, level);
			const seen = { land: 0, landRight: 0, sea: 0, seaRight: 0, unlikeRim: 0, unlikeRimRight: 0 };
			for (let from = 85.7; from < 89.8; from += 0.3) {
				const turn = 0.5 / Math.cos((from * Math.PI) / 180);
				for (let lon = -180; lon < 180; lon += turn) {
					const here = land(lon, from);
					const plain =
						detail.lakePotential(lon, pole * from, level) < 0 &&
						[-1, 1].every((d) => land(lon + d * turn, from) === here) &&
						[-0.4, 0.4].every((d) => land(lon, Math.min(89.99, from + d)) === here);
					const shown = plain && colour(lon, from);
					if (!shown) continue;
					const right = blue(shown) > 15 !== here ? 1 : 0;
					seen[here ? 'land' : 'sea'] += 1;
					seen[here ? 'landRight' : 'seaRight'] += right;
					if (land(lon, 85.05) !== here) {
						seen.unlikeRim += 1;
						seen.unlikeRimRight += right;
					}
				}
			}
			const rivers = { points: 0, shown: 0 };
			detail.rivers.forEach(({ order }, river) => {
				if (order < 3) return;
				for (const [lon, lat] of detail.riverLine(river, level)) {
					const from = pole * lat;
					if (from < 85.7 || from > 89) continue;
					const turn = 0.6 / Math.cos((from * Math.PI) / 180);
					const [on, east, west] = [0, turn, -turn].map((d) => colour(lon + d, from));
					if (!on || !east || !west) continue;
					rivers.points += 1;
					if (blue(on) > Math.min(blue(east), blue(west)) + 20) rivers.shown += 1;
				}
			});
			return {
				seen,
				rivers
			};
		},
		{ picture, pole }
	);
}

test('the globe shows its poles like the map beside them', async ({ page }) => {
	const errors = await openPlanet(page);
	// A planet opens on the globe.
	expect(
		await page.evaluate(() => (window as unknown as Hooks).__atlas001Map.getProjection()?.type)
	).toBe('globe');
	for (const layer of ['elevation', 'biomes']) {
		await chooseMap(page, layer);
		await closeLayers(page);
		const all = { land: [0, 0], sea: [0, 0], unlikeRim: [0, 0], rivers: [0, 0] };
		for (const pole of [1, -1] as const) {
			await look(page, 85 * pole, 0.3);
			const { seen, rivers } = await readPole(page, pole);
			const where = `${layer}, ${pole > 0 ? 'north' : 'south'}`;
			// No edge: where the cap laps over the map, it shows what the map does.
			const capped = await readRim(page, pole);
			await showCaps(page, false);
			const bare = await readRim(page, pole);
			await showCaps(page, true);
			const apart = capped
				.map(([r, g, b], i) => Math.hypot(r - bare[i]![0], g - bare[i]![1], b - bare[i]![2]))
				.sort((x, y) => x - y);
			expect(apart.length, where).toBeGreaterThan(300);
			expect(apart[apart.length >> 1], where).toBeLessThan(3);
			expect(apart.reduce((x, y) => x + y, 0) / apart.length, where).toBeLessThan(8);
			const add = (name: keyof typeof all, count: number, right: number) => {
				all[name][0]! += count;
				all[name][1]! += right;
			};
			add('land', seen.land, seen.landRight);
			add('sea', seen.sea, seen.seaRight);
			add('unlikeRim', seen.unlikeRim, seen.unlikeRimRight);
			add('rivers', rivers.points, rivers.shown);
		}
		// The planet's own land, sea and rivers, and not the last row's
		// stretched to the pole.
		for (const [name, [count, right]] of Object.entries(all)) {
			expect(count, `${layer}, ${name}`).toBeGreaterThan(20);
			expect(right! / count!, `${layer}, ${name}`).toBeGreaterThan(0.85);
		}
	}
	expect(errors).toEqual([]);
});

test('the flat map stops where Mercator does', async ({ page }) => {
	const errors = await openPlanet(page);
	await openLayers(page);
	await page.getByTestId('projection-flat').click();
	await closeLayers(page);
	for (const pole of [1, -1]) {
		await look(page, 89 * pole, 3);
		const picture = (await page.screenshot()).toString('base64');
		const { edge, colours } = await page.evaluate(
			async ({ picture, pole }) => {
				const map = (window as unknown as Hooks).__atlas001Map;
				const box = map.getCanvas().getBoundingClientRect();
				const image = new Image();
				image.src = `data:image/png;base64,${picture}`;
				await image.decode();
				const canvas = new OffscreenCanvas(image.width, image.height);
				const context = canvas.getContext('2d')!;
				context.drawImage(image, 0, 0);
				// The world is drawn right up to the last row of the map.
				const row = pole > 0 ? 3 : box.height - 4;
				const colours: number[][] = [];
				for (let x = 100; x < box.width - 200; x += 10) {
					colours.push([...context.getImageData(box.x + x, box.y + row, 1, 1).data.slice(0, 3)]);
				}
				return { edge: map.unproject([box.width / 2, pole > 0 ? 0 : box.height]).lat, colours };
			},
			{ picture, pole }
		);
		expect(Math.abs(edge)).toBeLessThanOrEqual(LIMIT + 0.01);
		expect(Math.abs(edge)).toBeGreaterThan(LIMIT - 0.05);
		const background = colours.filter(([r, g, b]) => r! < 14 && g! < 20 && b! < 32).length;
		expect(background).toBeLessThan(colours.length / 10);
	}
	expect(errors).toEqual([]);
});

test('a planet saved before planets reached their poles says it was upgraded', async ({ page }) => {
	await page.goto('/');
	await page.waitForFunction(() => Boolean((window as unknown as Hooks).__atlas001Map));
	const status = page.getByTestId('status');
	for (const file of ['planet-before-poles.world', 'planet-before-poles-recipe.world']) {
		await page.getByTestId('import-file').setInputFiles(`tests/unit/fixtures/${file}`);
		await expect(status).toHaveText(
			'Upgraded planet "A planet from before" to reach its poles, and regenerated it. ' +
				'1 of its edits no longer finds what it names, and stays in the log.'
		);
		await expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');
		await expect(page.getByTestId('world-size')).toHaveValue('planet');
		// Another message first, so that the second file's own is seen.
		await page.getByTestId('apply-seed').click();
		await expect(status).not.toContainText('Upgraded');
	}
});
