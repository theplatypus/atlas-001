// Close-zoom screenshots of the highest range, for before/after comparisons
// of a relief calibration.
//
//   node scripts/screenshots-range.mjs <label> [baseURL]
//
// Against a running app (default http://localhost:5180), generates seed
// `bench-1` as a region, finds its highest stored ground and saves into
// docs/relief-skeleton/<label>/, for zooms 10, 12 and 14:
//
//   zoom<z>-2d.png  the relief map from straight above
//   zoom<z>-3d.png  the same place with 3D relief, as the map tilts it

import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const label = process.argv[2];
if (!label) {
	console.error('usage: node scripts/screenshots-range.mjs <label> [baseURL]');
	process.exit(1);
}
const base = process.argv[3] ?? 'http://localhost:5180';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'docs/relief-skeleton', label);
await mkdir(out, { recursive: true });

const ZOOMS = [10, 12, 14];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });

await page.goto(base);
await page.waitForFunction(() => Boolean(window.__atlas001Map));
await page.getByTestId('seed-input').fill('bench-1');
await page.getByTestId('apply-seed').click();
await page.waitForFunction(
	() =>
		document.querySelector('[data-testid="stage-biomeMap"]')?.getAttribute('data-state') ===
		'valid',
	undefined,
	{ timeout: 120_000 }
);
await page.waitForFunction(() => Boolean(window.__atlas001Detail?.()));

async function settle() {
	await page.waitForFunction(
		() => {
			const map = window.__atlas001Map;
			if (map.isMoving() || !map.areTilesLoaded()) return false;
			const live = map.terrain;
			if (!live) return true;
			const wanted = Math.min(10, Math.max(1, 2 ** ((12 - map.getZoom()) / 1.8)));
			return live.exaggeration === wanted && map.getTerrain()?.exaggeration === wanted;
		},
		undefined,
		{ timeout: 180_000 }
	);
	await page.waitForTimeout(500);
}

async function setTerrain(on) {
	const toggle = page.getByTestId('layers-toggle');
	if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
	await page.getByTestId('terrain-3d').setChecked(on);
	if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
}

// The highest stored ground, sampled on a 200 x 200 lattice at level 0.
const peak = await page.evaluate(() => {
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
console.log(`region peak ${peak.z.toFixed(0)} m at ${peak.x.toFixed(3)}, ${peak.y.toFixed(3)}`);

for (const terrain of [false, true]) {
	await setTerrain(terrain);
	for (const zoom of ZOOMS) {
		await page.evaluate(({ x, y, zoom }) => window.__atlas001Map.jumpTo({ center: [x, y], zoom }), {
			x: peak.x,
			y: peak.y,
			zoom
		});
		await settle();
		await page.screenshot({ path: resolve(out, `zoom${zoom}-${terrain ? '3d' : '2d'}.png`) });
	}
}

await browser.close();
console.log(`saved to ${out}`);
