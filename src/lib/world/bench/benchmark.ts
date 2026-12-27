import { createWorld, WORLD_PRESETS } from '../model/world.js';
import { runStale } from '../pipeline/pipeline.js';

/** Seeds every preset is generated from, one run each. */
export const BENCH_SEEDS = ['bench-1', 'bench-2', 'bench-3'] as const;

/**
 * Generation time budgets on the reference machine (Apple M3 Pro), in
 * milliseconds, with the row kernels on threads: the whole pipeline per
 * preset, and the relief and river stages of a planet together.
 *
 * Set a little above what generation takes, so that `npm run budget` fails
 * when it gets slower. The goals are lower: 1, 2 and 5 s, and 2 s for the
 * planet's relief and rivers (`docs/relief-skeleton/performance.md`).
 */
export const BUDGETS = {
	total: { region: 1500, continent: 2200, planet: 6500 } as Record<string, number>,
	reliefStages: ['skeleton', 'height', 'flow', 'rivers'],
	planetRelief: 3200
};

export interface PresetTiming {
	preset: string;
	/** Median whole-pipeline duration over the seeds. */
	total: number;
	/** Median duration of each stage over the seeds. */
	stages: Record<string, number>;
}

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Generates a preset from each bench seed, without a browser, and returns
 * the median duration of the whole pipeline and of each stage.
 */
export async function benchPreset(
	presetId: string,
	seeds: readonly string[] = BENCH_SEEDS
): Promise<PresetTiming> {
	const preset = WORLD_PRESETS.find((p) => p.id === presetId);
	if (!preset) throw new Error(`Unknown preset: ${presetId}`);
	const totals: number[] = [];
	const perStage = new Map<string, number[]>();
	for (const seed of seeds) {
		const world = createWorld({ seed, extent: preset.extent });
		const started = performance.now();
		const results = await runStale(world);
		totals.push(performance.now() - started);
		for (const result of results) {
			const list = perStage.get(result.stepId) ?? [];
			list.push(result.durationMs);
			perStage.set(result.stepId, list);
		}
	}
	const stages: Record<string, number> = {};
	for (const [id, list] of perStage) stages[id] = median(list);
	return { preset: presetId, total: median(totals), stages };
}

/** The summed median durations of some stages of a timing. */
export function stagesTotal(timing: PresetTiming, ids: readonly string[]): number {
	return ids.reduce((sum, id) => sum + (timing.stages[id] ?? 0), 0);
}

/** A table of every stage's median per preset, and the totals, in milliseconds. */
export function formatTimings(timings: PresetTiming[]): string {
	const stageIds: string[] = [];
	for (const t of timings)
		for (const id of Object.keys(t.stages)) if (!stageIds.includes(id)) stageIds.push(id);
	const width = Math.max(...stageIds.map((s) => s.length), 'total'.length) + 2;
	const header = 'stage'.padEnd(width) + timings.map((t) => t.preset.padStart(11)).join('');
	const rows = stageIds.map(
		(id) =>
			id.padEnd(width) +
			timings
				.map((t) => (t.stages[id] === undefined ? '-' : t.stages[id]!.toFixed(0)).padStart(11))
				.join('')
	);
	const total =
		'total'.padEnd(width) + timings.map((t) => t.total.toFixed(0).padStart(11)).join('');
	return [header, ...rows, total].join('\n');
}
