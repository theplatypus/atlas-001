/**
 * Records `tests/unit/fixtures/plainsDetail.json`: detailed elevation at
 * levels 1 to 9 on 300 plains points of a region and a planet, the reference
 * the "leaves plains exactly as they were" test compares close-zoom detail
 * with. Plains are land the detail gives no mountain weight. Re-record only
 * when the stored elevation changes on purpose, never for a detail change, and
 * only the entry it changed.
 *
 *   npx vite-node --config scripts/vite.bench.config.ts scripts/record-plains-detail.ts <entry>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { plainsWorlds } from '../tests/unit/helpers/plainsWorlds.js';
import { runStale } from '../src/lib/world/pipeline/pipeline.js';
import {
	createWorldDetail,
	reliefFields,
	sampleBSpline,
	snapshotForDetail
} from '../src/lib/world/detail/index.js';

const POINTS = 300;
const LEVELS = 9;

const FIXTURE = 'tests/unit/fixtures/plainsDetail.json';

const out = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<
	string,
	{ points: [number, number][]; levels: number[][] }
>;
const wanted = Object.entries(plainsWorlds()).filter(([name]) => process.argv.includes(name));
if (wanted.length === 0)
	throw new Error(`Name an entry: ${Object.keys(plainsWorlds()).join(', ')}`);
for (const [name, world] of wanted) {
	await runStale(world);
	const snap = snapshotForDetail(world);
	const detail = createWorldDetail(snap);
	const { mountain } = reliefFields(snap.height!);
	const { extent } = world.metadata;
	const points: [number, number][] = [];
	for (let k = 1; points.length < POINTS && k < 1_000_000; k++) {
		// Spread evenly, away from the poles and the edges.
		const x = extent.minX + (0.02 + 0.96 * ((k * 0.6180339887) % 1)) * (extent.maxX - extent.minX);
		const y = extent.minY + (0.05 + 0.9 * ((k * 0.4142135624) % 1)) * (extent.maxY - extent.minY);
		if (detail.elevation(x, y, 0) <= 0 || sampleBSpline(mountain, x, y) !== 0) continue;
		points.push([Number(x.toFixed(4)), Number(y.toFixed(4))]);
	}
	const levels: number[][] = [];
	for (let level = 1; level <= LEVELS; level++) {
		levels.push(points.map(([x, y]) => detail.elevation(x, y, level)));
	}
	out[name] = { points, levels };
	console.log(`${name}: ${points.length} plains points`);
}
writeFileSync(FIXTURE, JSON.stringify(out) + '\n');
