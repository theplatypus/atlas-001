// Calibration of the relief skeleton against real mountain ranges.
//
//   npm run calibrate                      region and continent, seeds bench-1..3
//   npm run calibrate -- --seeds calibration-2,calibration-3
//   npm run calibrate -- --presets region --no-lab
//
// Generates the calibration worlds, takes every measure of the relief
// skeleton's "Drainage like real ranges" and "Relief like real ranges" and
// of close zoom's mountain scenarios, and prints a Markdown table per preset:
// the value per seed, the median, the band, its source, and in or out. Then
// the straight belt's outlet spacing, and the mountain-lab comparison of
// `calibrate-relief.ts` as a reference that is not checked.
//
// Exits with code 1, naming them, when a gated median lies outside its band.
// CAL_PARAMS='{"strikeAlignment":0.3}' overrides skeleton parameters.

import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	BELT_MEASURES,
	inBand,
	measureWorld,
	MEASURES
} from '../src/lib/world/skeleton/calibration.js';
import type { Measure } from '../src/lib/world/skeleton/calibration.js';
import {
	CALIBRATION_PRESETS,
	CALIBRATION_SEEDS,
	calibrationWorld
} from '../src/lib/world/skeleton/calibrationWorld.js';
import { median, outletSpacing } from '../src/lib/world/skeleton/geomorphometry.js';
import { generateSkeleton } from '../src/lib/world/skeleton/generate.js';
import { BELT_EXTENT, BELT_LATITUDE, beltInput } from '../tests/unit/helpers/skeletonFixtures.js';
import { DEFAULT_SKELETON_PARAMS } from '../src/lib/world/skeleton/types.js';

const argv = process.argv.slice(2);
const option = (name: string): string | undefined => {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : undefined;
};
const seeds = option('--seeds')?.split(',') ?? [...CALIBRATION_SEEDS];
const presets = option('--presets')?.split(',') ?? [...CALIBRATION_PRESETS];
const params = JSON.parse(process.env.CAL_PARAMS ?? '{}') as Record<string, unknown>;

const failures: string[] = [];
const fmt = (m: Measure, v: number) => {
	if (!Number.isFinite(v)) return String(v);
	if (m.unit === 'm') return v.toFixed(0);
	if (m.id === 'steep' || m.id === 'flat') return `${(100 * v).toFixed(1)} %`;
	return v.toFixed(m.unit === '°' ? 1 : 2);
};
const band = (m: Measure) =>
	m.band[1] === Infinity
		? `≥ ${m.band[0]}`
		: m.band[0] === 0 && m.band[1] === 0
			? '0'
			: `${m.band[0]}–${m.band[1]}`;

for (const preset of presets) {
	const started = performance.now();
	const results = [];
	for (const seed of seeds) {
		const cw = await calibrationWorld(preset, seed, params);
		results.push({ seed, ...measureWorld(cw) });
	}
	console.log(`\n### ${preset}\n`);
	console.log(`| Measure | ${seeds.join(' | ')} | Median | Band | Source | |`);
	console.log(`| --- | ${seeds.map(() => '---:').join(' | ')} | ---: | ---: | --- | --- |`);
	for (const m of MEASURES) {
		const values = results.map((r) => r.values[m.id] ?? NaN);
		const med = median(values);
		const ok = inBand(m, med);
		if (m.gated && !ok) failures.push(`${preset}: ${m.label} (${m.scenario}) = ${fmt(m, med)}`);
		const unit = m.unit ? ` (${m.unit})` : '';
		console.log(
			`| ${m.label}${unit} | ${values.map((v) => fmt(m, v)).join(' | ')} | ${fmt(m, med)} | ${band(m)} | ${m.source} | ${ok ? 'in' : '**out**'} |`
		);
	}
	console.log('');
	for (const r of results) {
		console.log(
			`- ${r.seed}: ${Object.entries(r.reported)
				.map(([k, v]) => `${k} ${typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(2) : v}`)
				.join(', ')}`
		);
	}
	console.log(`\n_${preset}: ${((performance.now() - started) / 1000).toFixed(0)} s_`);
}

// The straight belt: Hovius's outlet spacing.
{
	const strikeAlignment = Number(params.strikeAlignment ?? DEFAULT_SKELETON_PARAMS.strikeAlignment);
	const { valleys } = generateSkeleton(beltInput({ params: { ...params, strikeAlignment } }));
	const spacing = outletSpacing(valleys, BELT_LATITUDE, BELT_EXTENT.minX, BELT_EXTENT.maxX);
	const m = BELT_MEASURES[0]!;
	const ok = inBand(m, spacing.ratio);
	if (!ok) failures.push(`belt: ${m.label} (${m.scenario}) = ${fmt(m, spacing.ratio)}`);
	console.log(`\n### Straight belt, strike alignment ${strikeAlignment}\n`);
	console.log('| Measure | Value | Band | Source | |');
	console.log('| --- | ---: | ---: | --- | --- |');
	console.log(
		`| ${m.label} | ${fmt(m, spacing.ratio)} | ${band(m)} | ${m.source} | ${ok ? 'in' : '**out**'} |`
	);
	console.log(
		`\n- ${spacing.outlets} outlets, spacing ${spacing.spacingKm.toFixed(1)} km, half-width ${spacing.halfWidthKm.toFixed(1)} km`
	);
}

if (!argv.includes('--no-lab')) {
	console.log('\n### Mountain lab (reference, not checked)\n');
	const out = join(mkdtempSync(join(tmpdir(), 'calibrate-')), 'lab.png');
	const lab = execFileSync(
		'npx',
		['vite-node', '--config', 'scripts/vite.bench.config.ts', 'scripts/calibrate-relief.ts', out],
		{ encoding: 'utf8', env: process.env }
	);
	console.log(lab.replace(/^saved .*$/m, '').trim());
}

if (failures.length) {
	console.log(`\nOut of band:\n${failures.map((f) => `- ${f}`).join('\n')}`);
	process.exit(1);
}
console.log('\nEvery gated measure is in band.');
