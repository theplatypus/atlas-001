// Generation benchmark: every size preset from fixed seeds, without a browser.
//
//   npm run bench               all presets
//   npm run bench -- region     some of them
//   npm run bench -- --threads 6   row kernels on 6 threads (bare: all cores but one)
//
// Prints each stage's median duration over the bench seeds, and the totals,
// in milliseconds. `npm run budget` holds generation to
// its budgets, on threads.

import {
	BUDGETS,
	benchPreset,
	formatTimings,
	stagesTotal
} from '../src/lib/world/bench/benchmark.js';
import { WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { installNodeRowPool, threadsOption } from './nodeRowPool.js';

const argv = process.argv.slice(2);
const threads = threadsOption(argv);
const stopPool = await installNodeRowPool(threads);
const asked = argv.filter(
	(a, i) => !a.startsWith('-') && !(argv[i - 1] === '--threads' && /^\d+$/.test(a))
);
const presets = asked.length ? asked : WORLD_PRESETS.map((p) => p.id);
const timings = [];
for (const preset of presets) timings.push(await benchPreset(preset));
console.log(formatTimings(timings));
console.log('');
for (const t of timings) {
	const budget = BUDGETS.total[t.preset];
	const relief = stagesTotal(t, BUDGETS.reliefStages);
	console.log(
		`${t.preset}: total ${t.total.toFixed(0)} ms` +
			(budget ? ` (budget ${budget})` : '') +
			`, relief stages ${relief.toFixed(0)} ms` +
			(t.preset === 'planet' ? ` (budget ${BUDGETS.planetRelief})` : '')
	);
}
console.log(threads > 0 ? `row kernels on ${threads} threads` : 'row kernels inline');
stopPool();
