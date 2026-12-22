// How big a saved world is, and how long saving and loading one take.
//
//   npm run world-size             every preset, seed bench-1
//   npm run world-size -- planet   some of them
//
// The figures are recorded in docs/binary-world-format/measurements.md.

import { gzipSync } from 'node:zlib';
import { createWorld, WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { runStale } from '../src/lib/world/pipeline/pipeline.js';
import { openContainer } from '../src/lib/world/serialization/container.js';
import { JsonWorldSerializer, worldSerializer } from '../src/lib/world/serialization/serializer.js';

const SEED = 'bench-1';
const asked = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const presets = asked.length ? asked : WORLD_PRESETS.map((p) => p.id);
const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

async function timed<T>(run: () => T | Promise<T>): Promise<[T, string]> {
	const started = performance.now();
	const result = await run();
	return [result, `${((performance.now() - started) / 1000).toFixed(2)} s`];
}

for (const id of presets) {
	const preset = WORLD_PRESETS.find((p) => p.id === id);
	if (!preset) throw new Error(`Unknown preset: ${id}`);
	const world = createWorld({ seed: SEED, extent: preset.extent });
	const [, generate] = await timed(() => runStale(world));

	const json = new JsonWorldSerializer();
	const [text, jsonWrite] = await timed(() => json.stringify(world));
	const [, jsonRead] = await timed(() => json.parse(text));
	const fieldBytes = world.fields
		.ids()
		.reduce((sum, f) => sum + world.fields.require(f).data.byteLength, 0);

	console.log(`${id} (${SEED}): generated in ${generate}`);
	console.log(`  points     ${world.graphs.require('controlPoints').order}`);
	console.log(`  fields     ${world.fields.ids().length}, ${mb(fieldBytes)} raw`);
	console.log(`  graphs     ${mb(JSON.stringify(world.graphs.export()).length)} of JSON`);
	console.log(`  geometries ${mb(JSON.stringify(world.geometries.export()).length)} of JSON`);
	console.log(
		`  json v1    ${mb(text.length)} (${mb(gzipSync(text).length)} gzipped), written in ${jsonWrite}, read in ${jsonRead}`
	);

	const [file, write] = await timed(() => worldSerializer.encode(world));
	const [, read] = await timed(() => worldSerializer.decode(file));
	const recipe = await worldSerializer.encode(world, { kind: 'recipe' });
	const { chunks } = await openContainer(file);
	const chunkBytes = (test: (name: string) => boolean): string =>
		mb(chunks.filter((c) => test(c.name)).reduce((sum, c) => sum + c.length, 0));
	console.log(`  .world     ${mb(file.length)}, written in ${write}, read in ${read}`);
	console.log(
		`    of which fields ${chunkBytes((n) => n.startsWith('field:'))}, graphs ${chunkBytes((n) => n === 'graphs')}, geometries ${chunkBytes((n) => n === 'geometries')}`
	);
	console.log(`  recipe     ${(recipe.length / 1000).toFixed(1)} kB`);
}
