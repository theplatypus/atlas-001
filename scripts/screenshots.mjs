// Relief screenshots for before/after comparisons of a terrain change.
//
//   node scripts/screenshots.mjs <label> [baseURL]
//
// Against a running app (default http://localhost:5180), generates seed
// `bench-1` as a region and as a planet, and saves into
// docs/relief-skeleton/<label>/:
//
//   region.png         the region as it opens
//   region-zoom10.png  a ~50 km crop at zoom 10 around the region's highest ground
//   planet.png         the planet as it opens

import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const label = process.argv[2];
if (!label) {
	console.error('usage: node scripts/screenshots.mjs <label> [baseURL]');
	process.exit(1);
}
const base = process.argv[3] ?? 'http://localhost:5180';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'docs/relief-skeleton', label);
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });

async function generate(size) {
	await page.goto(base);
	await page.waitForFunction(() => Boolean(window.__atlas001Map));
	await page.getByTestId('seed-input').fill('bench-1');
	if (size) await page.getByTestId('world-size').selectOption(size);
	await page.getByTestId('apply-seed').click();
	await page.waitForFunction(
		() =>
			document.querySelector('[data-testid="stage-biomeMap"]')?.getAttribute('data-state') ===
			'valid',
		undefined,
		{ timeout: 120_000 }
	);
	await page.waitForFunction(() => Boolean(window.__atlas001Detail?.()));
	await settle();
}

async function settle() {
	await page.waitForFunction(
		() => {
			const map = window.__atlas001Map;
			return !map.isMoving() && map.areTilesLoaded();
		},
		undefined,
		{ timeout: 120_000 }
	);
	await page.waitForTimeout(500);
}

/** The highest stored ground, sampled on a 200 x 200 lattice at level 0. */
function highest() {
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
		return best;
	});
}

await generate();
await page.screenshot({ path: resolve(out, 'region.png') });
const peak = await highest();
await page.evaluate(
	({ x, y }) => window.__atlas001Map.jumpTo({ center: [x, y], zoom: 10 }),
	peak
);
await settle();
await page.screenshot({ path: resolve(out, 'region-zoom10.png') });
console.log(`region peak ${peak.z.toFixed(0)} m at ${peak.x.toFixed(3)}, ${peak.y.toFixed(3)}`);

await generate('planet');
await page.screenshot({ path: resolve(out, 'planet.png') });

await browser.close();
console.log(`saved to ${out}`);
