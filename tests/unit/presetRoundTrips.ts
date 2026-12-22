import { expect, it } from 'vitest';
import { BENCH_SEEDS } from '../../src/lib/world/bench/benchmark.js';
import { createWorld, recordEdit, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { ARTIFACT_RIVERS, GRAPH_RIVERS, type World } from '../../src/lib/world/model/types.js';
import type { Geometry } from '../../src/lib/world/geometry/geometry.js';
import { hashesOf } from './worldHashes.js';

const flat = (geometry: Geometry): number[] =>
	(geometry.coordinates as unknown[]).flat(9) as number[];

/** How many coordinates differ, 0 and -0 told apart. */
function differentCoordinates(a: World, b: World): number {
	let different = 0;
	for (const id of a.geometries.ids()) {
		const before = flat(a.geometries.require(id));
		const after = flat(b.geometries.require(id));
		if (before.length !== after.length) different++;
		for (let i = 0; i < before.length; i++) {
			if (!Object.is(before[i], after[i])) different++;
		}
	}
	return different;
}

/** Saves and loads one preset from every bench seed. A file per preset runs them in parallel. */
export function testPresetRoundTrips(presetId: string): void {
	const { extent } = WORLD_PRESETS.find((p) => p.id === presetId)!;
	for (const seed of BENCH_SEEDS) {
		it(`${seed}: every artifact keeps its hash`, async () => {
			const world = createWorld({ seed, extent });
			await runStale(world);
			const file = await worldSerializer.encode(world);
			const { world: loaded } = await worldSerializer.decode(file);
			expect(hashesOf(loaded)).toEqual(hashesOf(world));
			for (const artifact of Object.values(loaded.pipeline.artifacts)) {
				expect(artifact.state, artifact.id).toBe('valid');
			}
			if (presetId !== 'planet' || seed !== 'bench-1') return;

			// A quarter of the 202 MB its version 1 JSON takes.
			expect(file.length).toBeLessThanOrEqual(50_000_000);
			expect(loaded.geometries.ids()).toEqual(world.geometries.ids());
			expect(differentCoordinates(world, loaded)).toBe(0);

			// And a recipe of it, with ten edits, fits in 64 KB.
			const nodes = world.graphs.require(GRAPH_RIVERS).nodes().slice(0, 10);
			nodes.forEach((nodeId, i) =>
				recordEdit(world, { kind: 'moveRiverNode', target: ARTIFACT_RIVERS, nodeId, x: i, y: i })
			);
			expect(world.edits).toHaveLength(10);
			const recipe = await worldSerializer.encode(world, { kind: 'recipe' });
			expect(recipe.length).toBeLessThanOrEqual(64 * 1024);
		}, 60_000);
	}
}
