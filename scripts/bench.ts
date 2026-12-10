// Generation benchmark: every size preset from fixed seeds, without a browser.
//
//   npm run bench               all presets
//   npm run bench -- region     some of them
//
// Prints each stage's median duration over the bench seeds, and the totals,
// in milliseconds. The budgets it is held to live in `budget.test.ts`.

import {
	BUDGETS,
	benchPreset,
	formatTimings,
	stagesTotal
} from '../src/lib/world/bench/benchmark.js';
import { WORLD_PRESETS } from '../src/lib/world/model/world.js';

const asked = process.argv.slice(2).filter((a) => !a.startsWith('-'));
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
