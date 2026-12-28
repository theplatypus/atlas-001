// Screenshots of a planet, for before/after comparisons of the grid it is
// generated on.
//
//   node scripts/screenshots-planet.mjs <label> [baseURL] [flat|globe]
//
// or, against a build of this checkout, scripts/planet-screenshots.config.ts.
//
// Against a running app (default http://localhost:5180), generates seed
// `bench-1` as a planet and saves into docs/spherical-grid/<label>/:
//
//   flat-relief.png, flat-biomes.png, flat-regions.png   the flat map at zoom 1
//   globe-north-*.png, globe-south-*.png                 the globe above each pole
//   seam-60n.png        the antimeridian at 60° N, zoom 4
//   regions-75n.png     region borders at 75° N, zoom 5
//
// `flat` or `globe` takes only the shots of that map, so two runs can share
// the work.

import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const label = process.argv[2];
if (!label) {
	console.error('usage: node scripts/screenshots-planet.mjs <label> [baseURL]');
	process.exit(1);
}
const base = process.argv[3] ?? 'http://localhost:5180';
const only = process.argv[4];
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'docs/spherical-grid', label);
await mkdir(out, { recursive: true });

// Drawn by the graphics card: in software, a globe takes seconds a frame.
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
const problems = [];
page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
page.on('pageerror', (error) => problems.push(String(error)));
await page.goto(base);
await page.waitForFunction(() => Boolean(window.__atlas001Map));
await page.getByTestId('seed-input').fill('bench-1');
await page.getByTestId('world-size').selectOption('planet');
await page.getByTestId('apply-seed').click();
await page.waitForFunction(
	() =>
		document.querySelector('[data-testid="stage-biomeMap"]')?.getAttribute('data-state') ===
		'valid',
	undefined,
	{ timeout: 120_000 }
);
await page.waitForFunction(() => Boolean(window.__atlas001Detail?.()));

/** Clicks or checks controls of the layers menu, and closes it. */
async function inLayers(change) {
	await page.getByTestId('layers-toggle').click();
	await change();
	await page.getByTestId('layers-toggle').click();
}
const showMap = (name) => inLayers(() => page.getByTestId(`map-${name}`).click());
const showRegions = (on) => inLayers(() => page.getByTestId('show-regions').setChecked(on));

async function shoot(name, center, zoom) {
	await page.evaluate(
		([center, zoom]) => window.__atlas001Map.jumpTo({ center, zoom }),
		[center, zoom]
	);
	// Let the jump ask for its tiles before looking whether they are loaded.
	await page.waitForTimeout(400);
	await page.waitForFunction(
		() => !window.__atlas001Map.isMoving() && window.__atlas001Map.areTilesLoaded(),
		undefined,
		{ timeout: 120_000 }
	);
	await page.waitForTimeout(1000);
	await page.getByTestId('map').screenshot({ path: resolve(out, `${name}.png`) });
}

if (only !== 'globe') {
	// A new planet opens on the globe.
	await inLayers(() => page.getByTestId('projection-flat').click());
	await showMap('biomes');
	await shoot('flat-biomes', [0, 0], 1);
	await showMap('elevation');
	await shoot('flat-relief', [0, 0], 1);
	await shoot('seam-60n', [180, 60], 4);
	await showRegions(true);
	await shoot('flat-regions', [0, 0], 1);
	await shoot('regions-75n', [0, 75], 5);
	await showRegions(false);
}
if (only !== 'flat') {
	await inLayers(() => page.getByTestId('projection-globe').click());
	for (const [map, name] of [
		['elevation', 'relief'],
		['biomes', 'biomes']
	]) {
		await showMap(map);
		await shoot(`globe-north-${name}`, [0, 89], 3.2);
		await shoot(`globe-south-${name}`, [0, -89], 3.2);
	}
}

await browser.close();
console.log(`saved to ${out}`);
if (problems.length > 0) {
	console.error(`the page reported errors:\n${problems.join('\n')}`);
	process.exitCode = 1;
}
