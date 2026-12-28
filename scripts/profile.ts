// CPU profile of each generation stage, without a browser.
//
//   npm run profile -- [preset] [outDir]     default: planet, ./profiles
//
// Generates the preset once from `bench-2` to warm the JIT, then from
// `bench-1` with the V8 profiler started and stopped round each stage, and
// writes one `<stage>.cpuprofile` per stage (they open in Chrome DevTools or
// speedscope). Prints each stage's duration and, for the stages over 150 ms,
// the functions it spends its time in: by self time, and inclusive of what
// they call.

import { Session } from 'node:inspector/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createWorld, WORLD_PRESETS } from '../src/lib/world/model/world.js';
import { orderedSteps, runStep } from '../src/lib/world/pipeline/pipeline.js';

interface ProfileNode {
	id: number;
	callFrame: { functionName: string; url: string; lineNumber: number };
	children?: number[];
}
interface CpuProfile {
	nodes: ProfileNode[];
	samples: number[];
}

const argv = process.argv.slice(2);
const args = argv.filter((a) => !a.startsWith('-'));
const presetId = args[0] ?? 'planet';
const out = resolve(args[1] ?? 'profiles');
const preset = WORLD_PRESETS.find((p) => p.id === presetId);
if (!preset) throw new Error(`Unknown preset: ${presetId}`);
mkdirSync(out, { recursive: true });

async function generate(seed: string, profile: boolean): Promise<Map<string, CpuProfile | null>> {
	const world = createWorld({ seed, extent: preset!.extent });
	const session = new Session();
	session.connect();
	await session.post('Profiler.enable');
	await session.post('Profiler.setSamplingInterval', { interval: 200 });
	const profiles = new Map<string, CpuProfile | null>();
	for (const step of orderedSteps()) {
		if (profile) await session.post('Profiler.start');
		const started = performance.now();
		await runStep(world, step.id);
		const ms = performance.now() - started;
		const result = profile ? ((await session.post('Profiler.stop')).profile as CpuProfile) : null;
		if (result) writeFileSync(resolve(out, `${step.id}.cpuprofile`), JSON.stringify(result));
		profiles.set(`${step.id}\t${ms}`, result);
	}
	session.disconnect();
	return profiles;
}

/** `name file:line`, the file relative to `src/lib/`. */
function frame(node: ProfileNode): string {
	const { functionName, url, lineNumber } = node.callFrame;
	const file = url.replace(/^.*\/src\/lib\//, '').replace(/^.*node_modules\//, '');
	return `${functionName || '(anonymous)'} ${file}:${lineNumber + 1}`;
}

function report(id: string, ms: number, profile: CpuProfile): void {
	const byId = new Map(profile.nodes.map((n) => [n.id, n]));
	const parent = new Map<number, number>();
	for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
	const self = new Map<string, number>();
	const inclusive = new Map<string, number>();
	for (const sample of profile.samples) {
		const node = byId.get(sample)!;
		self.set(frame(node), (self.get(frame(node)) ?? 0) + 1);
		const seen = new Set<string>();
		for (let n: ProfileNode | undefined = node; n; n = byId.get(parent.get(n.id)!)) {
			const key = frame(n);
			if (seen.has(key)) continue;
			seen.add(key);
			inclusive.set(key, (inclusive.get(key) ?? 0) + 1);
		}
	}
	const total = profile.samples.length;
	const share = (v: number) => `${((100 * v) / total).toFixed(1).padStart(5)}%`;
	const top = (m: Map<string, number>, keep: (k: string) => boolean, n: number) =>
		[...m]
			.filter(([k]) => keep(k))
			.sort((a, b) => b[1] - a[1])
			.slice(0, n);
	console.log(`\n${id}: ${ms.toFixed(0)} ms`);
	console.log('  self time');
	for (const [k, v] of top(self, () => true, 10)) console.log(`    ${share(v)}  ${k}`);
	console.log('  inclusive, in the project');
	const own = (k: string) =>
		!k.startsWith('(') && /\.(ts|js):/.test(k) && !k.includes('pipeline/pipeline');
	for (const [k, v] of top(inclusive, own, 12)) console.log(`    ${share(v)}  ${k}`);
}

await generate('bench-2', false);
const profiles = await generate('bench-1', true);
const stages = [...profiles].map(([key, profile]) => {
	const [id, ms] = key.split('\t');
	return { id: id!, ms: Number(ms), profile: profile! };
});
let total = 0;
for (const { id, ms } of stages) {
	total += ms;
	console.log(`${id.padEnd(16)}${ms.toFixed(0).padStart(7)} ms`);
}
console.log(`${'total'.padEnd(16)}${total.toFixed(0).padStart(7)} ms`);
for (const { id, ms, profile } of [...stages].sort((a, b) => b.ms - a.ms)) {
	if (ms > 150) report(id, ms, profile);
}
console.log(`\nprofiles in ${out}`);
