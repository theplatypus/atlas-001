// Close-zoom screenshots of water and light, for before/after comparisons.
//
//   node scripts/screenshots-water.mjs <label> [appFolder]
//
// Serves the build in `appFolder` (default: this checkout; run `npm run build`
// there first), generates seed `bench-1` as a continent and saves into
// docs/close-zoom-water/<label>/:
//
//   mouth-z12.png, mouth-z14.png   a river mouth on the relief map
//   valley-z11.png                 a plains river and its valley
//   lake-z11.png, lake-z11-3d.png  a lake, flat and tilted towards its shore
//   ice-z10.png                    an icy coast
//   range-3d-000.png, range-3d-135.png   the highest range in 3D, two bearings
//
// Places are found from the stored world, so two builds show the same ones.

import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const label = process.argv[2];
if (!label) {
	console.error('usage: node scripts/screenshots-water.mjs <label> [appFolder]');
	process.exit(1);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = process.argv[3] ? resolve(process.argv[3]) : root;
const out = resolve(root, 'docs/close-zoom-water', label);
await mkdir(out, { recursive: true });

const PORT = 4291;
const base = `http://localhost:${PORT}`;
const server = spawn(
	process.execPath,
	['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'],
	{ cwd: app, stdio: 'ignore' }
);
const stopServer = () => server.kill();
process.on('exit', stopServer);

for (let tries = 0; ; tries++) {
	try {
		if ((await fetch(base)).ok) break;
	} catch {
		if (tries > 60) throw new Error(`no app at ${base}`);
	}
	await new Promise((r) => setTimeout(r, 250));
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
await page.goto(base);
await page.waitForFunction(() => Boolean(window.__atlas001Map));
await page.getByTestId('seed-input').fill('bench-1');
await page.getByTestId('world-size').selectOption('continent');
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
	// Let a jump ask for its tiles before looking whether they are loaded.
	await page.waitForTimeout(400);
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
	await settle();
}

const places = await page.evaluate(() => {
	const map = window.__atlas001Map;
	const detail = window.__atlas001Detail();
	const data = (id) => map.getSource(id).serialize().data.features;
	const { minX, minY, maxX, maxY } = detail.extent;
	const inner = (p, m) => p[0] > minX + m && p[0] < maxX - m && p[1] > minY + m && p[1] < maxY - m;
	const rivers = data('rivers');
	const lakes = data('lakes').map((f) => {
		const points = f.geometry.coordinates.flat(f.geometry.type === 'MultiPolygon' ? 2 : 1);
		const xs = points.map((p) => p[0]);
		const ys = points.map((p) => p[1]);
		const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
		return { kind: f.properties.kind, points, box, id: f.properties.lakeId };
	});
	const nearLake = (p) =>
		lakes.some(
			({ box }) =>
				p[0] > box[0] - 0.3 && p[0] < box[2] + 0.3 && p[1] > box[1] - 0.3 && p[1] < box[3] + 0.3
		);
	const upstream = new Set(rivers.map((f) => f.properties.source));
	const last = (f) => f.geometry.coordinates.at(-1);
	const range = (p, reach) => {
		let lo = Infinity;
		let hi = -Infinity;
		for (let j = -3; j <= 3; j++)
			for (let i = -3; i <= 3; i++) {
				const e = detail.elevation(p[0] + (i * reach) / 3, p[1] + (j * reach) / 3, 0);
				lo = Math.min(lo, e);
				hi = Math.max(hi, e);
			}
		return { lo, hi };
	};
	const best = (list, score) =>
		list.reduce((a, b) => (a === undefined || score(b) > score(a) ? b : a), undefined);

	const mouths = rivers.filter(
		(f) =>
			!upstream.has(f.properties.target) &&
			!f.properties.distributary &&
			inner(last(f), 2) &&
			!nearLake(last(f)) &&
			Math.abs(detail.potential(...last(f), 0)) < 0.05
	);
	const mouth = last(best(mouths, (f) => f.properties.order + Math.min(1, f.properties.length)));

	const middle = (f) => f.geometry.coordinates[f.geometry.coordinates.length >> 1];
	const plains = rivers.filter((f) => {
		const p = middle(f);
		if (f.properties.order < 2 || !inner(p, 2) || nearLake(p)) return false;
		const r = range(p, 0.6);
		return r.lo > 20 && r.hi - r.lo < 250;
	});
	const valley = middle(best(plains, (f) => f.geometry.coordinates.length));

	const lake = best(
		lakes.filter((l) => l.kind === 'fresh' && inner([l.box[0], l.box[1]], 1)),
		(l) => -Math.abs(Math.hypot(l.box[2] - l.box[0], l.box[3] - l.box[1]) - 0.8)
	);
	const lakeShore = lake.points.reduce((a, b) => (b[1] > a[1] ? b : a));

	const icy = data('sea-ice')
		.flatMap((f) => f.geometry.coordinates.flat(2))
		.filter((p) => inner(p, 0.5) && Math.abs(detail.potential(...p, 0)) < 0.02);
	const ice = best(
		icy.filter((_, i) => i % Math.max(1, Math.floor(icy.length / 300)) === 0),
		(p) => icy.filter((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5).length
	);

	let peak = { p: [0, 0], z: -Infinity };
	for (let j = 0; j < 200; j++) {
		for (let i = 0; i < 200; i++) {
			const p = [
				minX + ((i + 0.5) / 200) * (maxX - minX),
				minY + ((j + 0.5) / 200) * (maxY - minY)
			];
			const z = detail.elevation(...p, 0);
			if (z > peak.z) peak = { p, z };
		}
	}
	return { mouth, valley, lakeShore, ice, peak: peak.p, lake: lake.id };
});
console.log(JSON.stringify(places));

async function shoot(name, center, zoom, camera = {}) {
	if (!center) {
		console.warn(`${name}: no such place in this world`);
		return;
	}
	await page.evaluate((view) => window.__atlas001Map.jumpTo(view), {
		center,
		zoom,
		pitch: 0,
		bearing: 0,
		...camera
	});
	await settle();
	await page.screenshot({ path: resolve(out, `${name}.png`) });
	console.log(name);
}

await shoot('mouth-z12', places.mouth, 12);
await shoot('mouth-z14', places.mouth, 14);
await shoot('valley-z11', places.valley, 11);
await shoot('lake-z11', places.lakeShore, 11);
await shoot('ice-z10', places.ice, 10);
await setTerrain(true);
await shoot('lake-z11-3d', places.lakeShore, 11, { pitch: 60 });
await shoot('range-3d-000', places.peak, 10, { pitch: 55 });
await shoot('range-3d-135', places.peak, 10, { pitch: 55, bearing: 135 });

await browser.close();
stopServer();
console.log(`saved to ${out}`);
