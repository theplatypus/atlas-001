// How well the climate foresees the lakes the water stage keeps.
//
//   npx vite-node --config scripts/vite.bench.config.ts scripts/lake-estimate.ts [preset ...]
//
// The climate runs first and works the lakes out from the rain there would be
// without them; the water stage settles them from the final rain. Prints both areas,
// in square degrees, and the share of the kept lakes that was foreseen.

import { BENCH_SEEDS } from '../src/lib/world/bench/benchmark.js';
import { computeClimate } from '../src/lib/world/generation/climate/computeClimate.js';
import type { ClimateParams } from '../src/lib/world/generation/climate/types.js';
import { gridGeometry } from '../src/lib/world/generation/gridGeometry.js';
import { landFromElevation } from '../src/lib/world/generation/land.js';
import { waterStep } from '../src/lib/world/generation/steps/water.js';
import {
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	FIELD_LAKES,
	GRAPH_LAKES
} from '../src/lib/world/model/types.js';
import { createWorld, WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { runStale } from '../src/lib/world/pipeline/pipeline.js';

const asked = process.argv.slice(2);
for (const preset of WORLD_PRESETS) {
	if (asked.length > 0 && !asked.includes(preset.id)) continue;
	for (const seed of BENCH_SEEDS) {
		const world = createWorld({ seed, extent: preset.extent });
		await runStale(world);
		const height = world.fields.require(FIELD_HEIGHT);
		const { width, height: gridHeight } = height;
		const geometry = gridGeometry(preset.extent, width, gridHeight);
		const { lakes } = computeClimate({
			seed: `${seed}::climate`,
			extent: preset.extent,
			height: height.data as Float32Array,
			landMask: landFromElevation(world, width, gridHeight),
			width,
			gridHeight,
			geometry,
			params: world.pipeline.stepParams.climate as ClimateParams,
			sites: new Float64Array(0),
			drainage: {
				direction: world.fields.require(FIELD_FLOW_DIRECTION).data as Float32Array,
				filled: world.fields.require(FIELD_FILLED_HEIGHT).data as Float32Array,
				params: waterStep.defaultParams
			}
		});
		const kinds: string[] = [];
		world.graphs.require(GRAPH_LAKES).forEachNode((_id, a) => {
			kinds[a.index as number] = a.kind as string;
		});
		const kept = world.fields.require(FIELD_LAKES).data;
		let foreseen = 0;
		let settled = 0;
		let both = 0;
		for (let i = 0; i < kept.length; i++) {
			const area = geometry.cellWidth[(i / width) | 0]! * geometry.cellHeight;
			const wet = kept[i]! > 0 && kinds[kept[i]! - 1] !== 'playa';
			if (lakes![i]) foreseen += area;
			if (wet) settled += area;
			if (wet && lakes![i]) both += area;
		}
		console.log(
			`${preset.id}/${seed}: foreseen ${foreseen.toFixed(1)}, kept ${settled.toFixed(1)} deg², ` +
				`${((100 * foreseen) / settled - 100).toFixed(0)} %, ` +
				`${((100 * both) / settled).toFixed(0)} % of the kept lakes foreseen`
		);
	}
}
