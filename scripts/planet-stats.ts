// What the bench planets hold, in numbers, to compare one grid with another.
//
//   npx vite-node --config scripts/vite.bench.config.ts scripts/planet-stats.ts [outFile] [--bands]
//
// Generates a planet from each bench seed and prints, as JSON, its share of
// land, mean rainfall on land, rivers, lakes and lake area: over the whole
// planet, and below 85 degrees of latitude, where planets once stopped.
// Everything is weighed by the ground a cell covers. With --bands, also how
// densely rivers run in each belt of latitude.

import { writeFileSync } from 'node:fs';
import { BENCH_SEEDS } from '../src/lib/world/bench/benchmark.js';
import {
	FIELD_HEIGHT,
	FIELD_LAKES,
	FIELD_MOISTURE,
	GRAPH_LAKES,
	GRAPH_RIVERS
} from '../src/lib/world/model/types.js';
import { GLOBE_EXTENT } from '../src/lib/world/model/planetGrid.js';
import { createWorld } from '../src/lib/world/model/world.js';
import { runStale } from '../src/lib/world/pipeline/pipeline.js';

const args = process.argv.slice(2);
const outFile = args.find((a) => !a.startsWith('-'));
const report: Record<string, unknown> = {};
for (const seed of BENCH_SEEDS) {
	const world = createWorld({ seed, extent: GLOBE_EXTENT });
	await runStale(world);
	const height = world.fields.require(FIELD_HEIGHT);
	const rain = world.fields.require(FIELD_MOISTURE);
	const lakes = world.fields.require(FIELD_LAKES);
	const rivers = world.graphs.require(GRAPH_RIVERS);
	const lakeGraph = world.graphs.require(GRAPH_LAKES);

	const upTo = (limit: number) => {
		const at: [number, number] = [0, 0];
		let ground = 0;
		let land = 0;
		let landRain = 0;
		let lakeArea = 0;
		for (let i = 0; i < height.grid.cellCount; i++) {
			if (Math.abs(height.grid.lonLatOf(i, at)[1]) > limit) continue;
			const area = height.grid.areaKm2(i);
			ground += area;
			if (height.data[i]! > 0) {
				land += area;
				landRain += area * rain.data[i]!;
			}
			if (lakes.data[i]! > 0) lakeArea += area;
		}
		let ends = 0;
		let atEdge = 0;
		rivers.forEachNode((_id, a) => {
			if (Math.abs(a.y as number) > limit || (a.kind !== 'mouth' && a.kind !== 'sink')) return;
			ends++;
			if (a.into === 'edge') atEdge++;
		});
		let reaches = 0;
		rivers.forEachEdge((_id, _a, _s, _t, source) => {
			if (Math.abs(source.y as number) <= limit) reaches++;
		});
		let lakeCount = 0;
		lakeGraph.forEachNode((_id, a) => {
			if (Math.abs(a.y as number) <= limit) lakeCount++;
		});
		return {
			groundKm2: Math.round(ground),
			landShare: +(land / ground).toFixed(4),
			landRainMm: Math.round(landRain / land),
			riverEnds: ends,
			riverEndsAtEdge: atEdge,
			riverReaches: reaches,
			lakes: lakeCount,
			lakeAreaKm2: Math.round(lakeArea)
		};
	};
	/** River reaches for every million square kilometres of land, by belts of 15 degrees. */
	const bands = () => {
		const land = new Array<number>(6).fill(0);
		const reaches = new Array<number>(6).fill(0);
		const bandOf = (y: number) => Math.min(5, Math.floor(Math.abs(y) / 15));
		const at: [number, number] = [0, 0];
		for (let i = 0; i < height.grid.cellCount; i++)
			if (height.data[i]! > 0)
				land[bandOf(height.grid.lonLatOf(i, at)[1])]! += height.grid.areaKm2(i) / 1e6;
		rivers.forEachEdge((_id, _a, _s, _t, source) => {
			reaches[bandOf(source.y as number)]!++;
		});
		return Object.fromEntries(
			land.map((km2, b) => [
				`${b * 15}-${b * 15 + 15}`,
				km2 > 0 ? Math.round(reaches[b]! / km2) : 0
			])
		);
	};
	report[seed] = {
		whole: upTo(90),
		below85: upTo(85),
		...(args.includes('--bands') ? { reachesPerMillionKm2: bands() } : {})
	};
}
const text = JSON.stringify(report, null, '\t');
if (outFile) writeFileSync(outFile, text + '\n');
console.log(text);
