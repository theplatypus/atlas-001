// What the physical processes do to a world, in numbers.
//
//   npx vite-node --config scripts/vite.bench.config.ts scripts/physical-stats.ts [outFile]
//   ... physical-stats.ts --recipes docs/physical-processes    also saves each world as a recipe
//
// Generates the region and the continent of seeds `bench-1` and `terrain`
// and prints, as JSON: the land rainfall by band, the lakes, the anchors ice
// ran through, the land below 200 m, and the hash of everything in the world.
// PARAMS='{"climate":{"recycling":0}}' overrides stage parameters.

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contentHashes } from '../src/lib/world/bench/contentHashes.js';
import { landFromElevation } from '../src/lib/world/generation/land.js';
import { gridGeometry } from '../src/lib/world/generation/gridGeometry.js';
import {
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	GRAPH_LAKES,
	GRAPH_RIVERS,
	GRAPH_SKELETON_VALLEYS
} from '../src/lib/world/model/types.js';
import { createWorld, WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { runStale } from '../src/lib/world/pipeline/pipeline.js';
import { worldSerializer } from '../src/lib/world/serialization/serializer.js';

const argv = process.argv.slice(2);
const recipesAt = argv.indexOf('--recipes');
const recipes = recipesAt >= 0 ? resolve(argv[recipesAt + 1]!) : undefined;
const outFile = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--recipes');
const overrides = JSON.parse(process.env.PARAMS ?? '{}') as Record<string, Record<string, unknown>>;

/** Upper ends of the rainfall bands, mm a year. */
const BANDS = [100, 250, 500, 1000, 1500, 2000, 3000, 4000, Infinity];

const report: Record<string, unknown> = {};
if (recipes) mkdirSync(recipes, { recursive: true });
for (const presetId of ['region', 'continent']) {
	const preset = WORLD_PRESETS.find((p) => p.id === presetId)!;
	for (const seed of ['bench-1', 'terrain']) {
		const world = createWorld({ seed, extent: preset.extent });
		for (const [step, values] of Object.entries(overrides))
			Object.assign(world.pipeline.stepParams[step]!, values);
		await runStale(world);
		const height = world.fields.require(FIELD_HEIGHT);
		const rain = world.fields.require(FIELD_MOISTURE);
		const land = landFromElevation(world, height.width, height.height);
		const geometry = gridGeometry(world.metadata.extent, height.width, height.height);
		const bands = BANDS.map(() => 0);
		let area = 0;
		let low = 0;
		let total = 0;
		for (let i = 0; i < land.length; i++) {
			if (land[i]! < 0.5) continue;
			// By area: a cell is narrower towards the poles.
			const a = geometry.cellWidth[(i / height.width) | 0]! * geometry.cellHeight;
			area += a;
			total += a * rain.data[i]!;
			if (height.data[i]! < 200) low += a;
			const band = BANDS.findIndex((top) => rain.data[i]! < top);
			bands[band] = bands[band]! + a;
		}
		let lakeArea = 0;
		let lakes = 0;
		world.graphs.get(GRAPH_LAKES)?.forEachNode((_id, a) => {
			lakes++;
			lakeArea += a.area as number;
		});
		let anchors = 0;
		let iced = 0;
		world.graphs.get(GRAPH_SKELETON_VALLEYS)?.forEachNode((_id, a) => {
			anchors++;
			if ((a.glacial as number) > 0) iced++;
		});
		// Where the largest river reaches the sea: what the river screenshots show.
		let mouth = { discharge: -1, at: [0, 0] };
		world.graphs.get(GRAPH_RIVERS)?.forEachNode((_id, a) => {
			if (a.into === 'sea' && (a.discharge as number) > mouth.discharge)
				mouth = { discharge: a.discharge as number, at: [a.x as number, a.y as number] };
		});
		report[`${presetId}/${seed}`] = {
			mouth: mouth.at,
			landRain: Math.round(total / area),
			rainShares: Object.fromEntries(
				BANDS.map((top, k) => [`<${top}`, +(bands[k]! / area).toFixed(3)])
			),
			lakes,
			lakeArea: +lakeArea.toFixed(2),
			anchors,
			iced,
			lowShare: +(low / area).toFixed(3),
			hashes: contentHashes(world)
		};
		if (recipes) {
			const file = await worldSerializer.encode(world, { kind: 'recipe' });
			writeFileSync(resolve(recipes, `${presetId}-${seed}.world`), file);
		}
	}
}
const text = JSON.stringify(report, null, '\t');
if (outFile) writeFileSync(outFile, text + '\n');
console.log(
	JSON.stringify(report, (key, value) => (key === 'hashes' ? undefined : (value as unknown)), '\t')
);
