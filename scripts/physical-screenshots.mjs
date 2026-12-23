// Screenshots of the physical-processes worlds, for before/after comparisons.
//
//   node scripts/physical-screenshots.mjs before --recipes docs/physical-processes/recipes
//   node scripts/physical-screenshots.mjs climate                 new worlds, from their seeds
//   ... --worlds region-terrain,continent-terrain --views moisture,rivers --shots z4,z7
//   ... --base http://localhost:5180
//
// physical-screenshots.config.ts runs it against a build of this checkout.
//
// Against a running app, opens the region and the continent of seeds
// `bench-1` and `terrain` and saves into docs/physical-processes/<label>/
// one image per world, shot and view: the world at zoom 4, its highest
// ground at zooms 7 and 10, and the same ground tilted in 3D. The river view
// looks at the mouth of the largest river instead. The places are chosen once,
// in sites.json, so every label shows the same ones. A shot can also be the
// name of a place added there by hand, such as "dry", seen at zoom 8, or as
// "dry-z10" and "dry-3d".

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const argv = process.argv.slice(2);
const label = argv[0];
if (!label || label.startsWith('--')) {
	console.error('usage: node scripts/physical-screenshots.mjs <label> [options]');
	process.exit(1);
}
const option = (name) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 ? argv[i + 1] : undefined;
};
const base = option('base') ?? 'http://localhost:5180';
const docs = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/physical-processes');
const recipes = option('recipes');
const worlds = (
	option('worlds') ?? 'region-bench-1,region-terrain,continent-bench-1,continent-terrain'
).split(',');
const views = (option('views') ?? 'relief,moisture,temperature,biomes,rivers').split(',');
const shots = (option('shots') ?? 'z4,z7,z10,3d').split(',');
const out = resolve(docs, label);
await mkdir(out, { recursive: true });
const sitesFile = resolve(docs, 'sites.json');
const sites = existsSync(sitesFile) ? JSON.parse(readFileSync(sitesFile, 'utf8')) : {};

/** What each view asks of the layers menu. */
const VIEWS = {
	relief: { map: 'elevation', contours: true },
	moisture: { map: 'moisture', contours: false },
	temperature: { map: 'temperature', contours: false },
	biomes: { map: 'biomes', contours: false },
	rivers: { map: 'elevation', contours: false, at: 'mouth' },
	sediment: { map: 'sediment', contours: false },
	deltaLand: { map: 'deltaLand', contours: false }
};

const browser = await chromium.launch();

async function settle(page) {
	await page.waitForTimeout(250);
	await page.waitForFunction(
		() => {
			const map = window.__atlas001Map;
			return !map.isMoving() && map.areTilesLoaded();
		},
		undefined,
		{ timeout: 120_000 }
	);
	await page.waitForTimeout(350);
}

async function open(page, world) {
	const [size, ...seed] = world.split('-');
	await page.goto(base);
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	if (recipes) {
		await page.getByTestId('import-file').setInputFiles(resolve(recipes, `${world}.world`));
	} else {
		await page.getByTestId('seed-input').fill(seed.join('-'));
		await page.getByTestId('world-size').first().selectOption(size);
		await page.getByTestId('apply-seed').click();
	}
	await page.waitForFunction(
		() =>
			document.querySelector('[data-testid="stage-biomeMap"]')?.getAttribute('data-state') ===
				'valid' && Boolean(window.__atlas001Detail?.()),
		undefined,
		{ timeout: 120_000 }
	);
	await settle(page);
}

/** The highest stored ground, sampled on a 200 x 200 lattice, and the middle. */
function site(page) {
	return page.evaluate(() => {
		const detail = window.__atlas001Detail();
		const { minX, minY, maxX, maxY } = detail.extent;
		let best = { x: 0, y: 0, z: -Infinity };
		for (let j = 0; j < 200; j++) {
			for (let i = 0; i < 200; i++) {
				const x = minX + ((i + 0.5) / 200) * (maxX - minX);
				const y = minY + ((j + 0.5) / 200) * (maxY - minY);
				const z = detail.elevation(x, y, 0);
				if (z > best.z) best = { x, y, z };
			}
		}
		return { peak: [best.x, best.y], middle: [(minX + maxX) / 2, (minY + maxY) / 2] };
	});
}

async function layers(page, { map, contours, raised }) {
	await page.getByTestId('layers-toggle').click();
	await page.getByTestId(`map-${map}`).click();
	await page.getByTestId('show-contours').setChecked(contours);
	await page.getByTestId('terrain-3d').setChecked(raised);
	await page.getByTestId('layers-toggle').click();
}

async function capture(world) {
	const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
	await open(page, world);
	const place = (sites[world] = { ...(await site(page)), ...sites[world] });
	for (const shot of shots) {
		// "front-z10" and "front-3d" are the place named "front", nearer or tilted.
		const [named, at] = shot.split('-');
		const raised = (at ?? shot) === '3d';
		for (const view of views) {
			await layers(page, { ...VIEWS[view], raised });
			await page.evaluate(
				([center, zoom, pitch]) => window.__atlas001Map.jumpTo({ center, zoom, pitch }),
				shot === 'z4'
					? [place.middle, 4, 0]
					: place[named]
						? [place[named], raised ? 9 : at ? Number(at.slice(1)) : 8, raised ? 60 : 0]
						: [place[VIEWS[view].at ?? 'peak'], raised ? 9 : Number(shot.slice(1)), raised ? 60 : 0]
			);
			await settle(page);
			await page.getByTestId('map').screenshot({
				path: resolve(out, `${world}-${shot}-${view}.jpg`),
				type: 'jpeg',
				quality: 70
			});
		}
	}
	await page.close();
	console.log(world);
}

// Two at a time: each page draws and cuts tiles on several threads.
const queue = [...worlds];
await Promise.all(
	[0, 1].map(async () => {
		while (queue.length > 0) await capture(queue.shift());
	})
);
await browser.close();
writeFileSync(sitesFile, JSON.stringify(sites, null, '\t') + '\n');
