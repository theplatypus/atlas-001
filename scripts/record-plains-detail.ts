/**
 * Records `tests/unit/fixtures/plainsDetail.json`: detailed elevation at
 * levels 1 to 9 on 300 plains points of a region and a planet, the reference
 * the "leaves plains exactly as they were" test compares close-zoom detail
 * with. Plains are land the detail gives no mountain weight. Re-record only
 * when the stored elevation changes on purpose, never for a detail change.
 *
 *   npx vite-node --config scripts/vite.bench.config.ts scripts/record-plains-detail.ts
 */
import { writeFileSync } from 'node:fs';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { runStale } from '../src/lib/world/pipeline/pipeline.js';
import {
	createWorldDetail,
	reliefFields,
	sampleBSpline,
	snapshotForDetail
} from '../src/lib/world/detail/index.js';

const POINTS = 300;
const LEVELS = 9;

const worlds = {
	region: createWorld({ seed: 'zoom-detail' }),
	planet: createWorld({
		seed: 'erosion-noise-planet',
		extent: WORLD_PRESETS.find((p) => p.id === 'planet')!.extent
	})
};

const out: Record<string, { points: [number, number][]; levels: number[][] }> = {};
for (const [name, world] of Object.entries(worlds)) {
	// As the test builds them: control points thrown as darts, and no hotspot
	// or old-range heights.
	setStepParameter(world, 'controlPoints', 'sampler', 'dart');
	setStepParameter(world, 'height', 'hotspotRelief', 0);
	setStepParameter(world, 'height', 'ancientRelief', 0);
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
writeFileSync('tests/unit/fixtures/plainsDetail.json', JSON.stringify(out) + '\n');
