// Screenshots of a planet's regions, for before/after comparisons of how
// they are built.
//
//   node scripts/screenshots-planet.mjs <label> [baseURL]
//
// or, against a build of this checkout, scripts/planet-screenshots.config.ts.
//
// Against a running app (default http://localhost:5180), generates seed
// `bench-1` as a planet and saves into docs/spherical-regions/<label>/:
//
//   regions-75n.png        region borders at 75° N, zoom 5
//   regions-seam.png       region borders and coast at 60° N on the antimeridian
//   globe-north.png        the globe seen from above the north pole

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
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'docs/spherical-regions', label);
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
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

async function shoot(name, center, zoom) {
	await page.evaluate(
		([center, zoom]) => window.__atlas001Map.jumpTo({ center, zoom }),
		[center, zoom]
	);
	await page.waitForFunction(
		() => !window.__atlas001Map.isMoving() && window.__atlas001Map.areTilesLoaded(),
		undefined,
		{ timeout: 120_000 }
	);
	await page.waitForTimeout(1000);
	await page.getByTestId('map').screenshot({ path: resolve(out, `${name}.png`) });
}

await page.getByTestId('layers-toggle').click();
await page.getByTestId('show-regions').check();
await page.getByTestId('layers-toggle').click();
await shoot('regions-75n', [0, 75], 5);
await shoot('regions-seam', [180, 60], 4);
await page.getByTestId('layers-toggle').click();
await page.getByTestId('projection-globe').click();
await page.getByTestId('layers-toggle').click();
await shoot('globe-north', [0, 89], 3.2);

await browser.close();
console.log(`saved to ${out}`);
