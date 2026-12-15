// Every stage's output hashes on the bench seeds, without a browser.
//
//   npm run hashes                      all presets, printed as JSON
//   npm run hashes -- planet > a.json   some of them
//   npm run hashes -- --diff a.json     compare with an earlier run
//   npm run hashes -- --threads 6       with the row kernels on 6 threads
//
// An optimisation that must leave the output unchanged is checked by
// running this before and after it: every stage's hashes must match.

import { readFileSync } from 'node:fs';
import { BENCH_SEEDS } from '../src/lib/world/bench/benchmark.js';
import { createWorld, WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { runStale } from '../src/lib/world/pipeline/pipeline.js';
import { installNodeRowPool, threadsOption } from './nodeRowPool.js';

type Hashes = Record<string, Record<string, string>>;

const argv = process.argv.slice(2);
const diffAt = argv.indexOf('--diff');
const against = diffAt >= 0 ? argv[diffAt + 1] : undefined;
const threads = threadsOption(argv);
const stopPool = await installNodeRowPool(threads);
const asked = argv.filter(
	(a, i) =>
		!a.startsWith('-') &&
		(diffAt < 0 || i !== diffAt + 1) &&
		!(argv[i - 1] === '--threads' && /^\d+$/.test(a))
);
const presets = asked.length ? asked : WORLD_PRESETS.map((p) => p.id);

/** `preset/seed` -> `step.output` -> hash. */
const hashes: Hashes = {};
for (const presetId of presets) {
	const preset = WORLD_PRESETS.find((p) => p.id === presetId);
	if (!preset) throw new Error(`Unknown preset: ${presetId}`);
	for (const seed of BENCH_SEEDS) {
		const world = createWorld({ seed, extent: preset.extent });
		await runStale(world);
		const run: Record<string, string> = {};
		for (const [step, provenance] of Object.entries(world.pipeline.provenance))
			for (const [output, hash] of Object.entries(provenance.outputHashes))
				run[`${step}.${output}`] = hash;
		hashes[`${presetId}/${seed}`] = run;
	}
}
stopPool();

if (!against) {
	console.log(JSON.stringify(hashes, null, '\t'));
} else {
	const before = JSON.parse(readFileSync(against, 'utf8')) as Hashes;
	let differ = 0;
	for (const [run, outputs] of Object.entries(hashes)) {
		const was = before[run];
		if (!was) {
			console.log(`${run}: not in ${against}`);
			continue;
		}
		const changed = Object.keys(outputs).filter((k) => outputs[k] !== was[k]);
		differ += changed.length;
		console.log(`${run}: ${changed.length ? 'changed ' + changed.join(', ') : 'identical'}`);
	}
	process.exitCode = differ ? 1 : 0;
}
