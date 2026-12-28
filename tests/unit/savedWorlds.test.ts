import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contentHashes } from '../../src/lib/world/bench/contentHashes.js';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import {
	FIELD_DELTA_LAND,
	FIELD_FLOW_DIFFUSE,
	FIELD_SEDIMENT
} from '../../src/lib/world/model/types.js';
import { orderedSteps, runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import { BEFORE_PHYSICAL_PROCESSES } from '../../src/lib/world/serialization/migrate.js';
import {
	compareWithRecorded,
	worldSerializer
} from '../../src/lib/world/serialization/serializer.js';

/**
 * What the generator made of each of these files just before the physical
 * processes, one hash per field, graph and set of geometries: commit a38888d,
 * with rivers that start at their valley's mouth no longer running back up it,
 * and with every lake one body of water, which changes the lakes, the discharge
 * and the rivers of the recipes (docs/physical-processes/baseline.md). Hashes only compare within one
 * JavaScript engine: if they all change with a new version of Node, check
 * against that code before recording them again.
 */
const EXPECTED = JSON.parse(
	readFileSync('tests/unit/fixtures/before-physical-processes.json', 'utf8')
) as Record<string, Record<string, string>>;

/**
 * What comes out with other last digits than on the Mac with Apple silicon that
 * recorded the hashes: one set of tracks, on GitHub's Linux machines with ARM.
 */
const ROUNDED_ELSEWHERE: Record<string, { artifact: string; step: string }> =
	process.platform === 'darwin'
		? {}
		: { 'continent-bench-1.world': { artifact: 'geometry:intraplate/', step: 'intraplate' } };

const RECIPES = 'docs/physical-processes/recipes';
const FIXTURES = 'tests/unit/fixtures';

describe('worlds saved before the physical processes', () => {
	it.each([
		`${RECIPES}/region-bench-1.world`,
		`${RECIPES}/region-terrain.world`,
		`${RECIPES}/continent-bench-1.world`,
		`${RECIPES}/continent-terrain.world`,
		// Whole documents of format version 1, the last two from before the
		// relief skeleton.
		`${FIXTURES}/world-v1-region.world.json`,
		`${FIXTURES}/world-before-hotspots.json`,
		`${FIXTURES}/world-before-intraplate.json`
	])(
		'regenerate as they were (%s)',
		async (path) => {
			const file = new Uint8Array(readFileSync(path));
			const { world, recordedHashes } = await worldSerializer.decode(file);
			for (const step of orderedSteps()) await runStep(world, step.id);

			const name = path.split('/').at(-1)!;
			const rounded = ROUNDED_ELSEWHERE[name];
			const expected = EXPECTED[name]!;
			const hashes = contentHashes(world);
			const changed = Object.keys(expected).filter((id) => hashes[id] !== expected[id]);
			expect(changed.filter((id) => id !== rounded?.artifact)).toEqual([]);
			// Of what is new, no sediment, no lobe and no spread water.
			expect(world.fields.require(FIELD_SEDIMENT).data.every((v) => v === 0)).toBe(true);
			expect(world.fields.get(FIELD_DELTA_LAND)?.data.every((v) => v === 0) ?? true).toBe(true);
			expect(world.fields.get(FIELD_FLOW_DIFFUSE)).toBeUndefined();

			// A recipe keeps a hash per artifact, so the stages whose artifacts
			// have a new field are named, the rivers for commit a38888d and the
			// water for connected lakes, which came after these recipes.
			if (recordedHashes) {
				const stages = compareWithRecorded(world, recordedHashes);
				expect(stages.filter((id) => id !== rounded?.step).sort()).toEqual(
					['climate', 'flow', 'height', 'rivers', 'skeleton', 'water'].sort()
				);
			}
		},
		180_000
	);

	it('take on each process with only its stage and those after it regenerated', async () => {
		const world = createWorld({ seed: 'saved', extent: { minX: -8, minY: 38, maxX: 8, maxY: 48 } });
		setStepParameter(world, 'height', 'resolution', 32);
		setStepParameter(world, 'skeleton', 'pointBudget', 2000);
		for (const [step, values] of Object.entries(BEFORE_PHYSICAL_PROCESSES)) {
			for (const [key, value] of Object.entries(values)) setStepParameter(world, step, key, value);
		}
		await runStale(world);

		const steps = orderedSteps();
		const after = (id: string, key: string): string[] => {
			const reached = new Set([id]);
			// Some stages read another's parameters: the relief skeleton those of
			// the climate, which runs after it.
			for (const step of steps) {
				const reads = (step.paramInputs ?? []).some((input) =>
					typeof input === 'string' ? input === id : input.step === id && input.keys.includes(key)
				);
				if (reads) reached.add(step.id);
			}
			// In order, so whatever reads a stage's output comes after it.
			for (const step of steps) {
				const reads = steps.filter((s) => s.outputs.some((o) => step.inputs.includes(o)));
				if (reads.some((s) => reached.has(s.id))) reached.add(step.id);
			}
			return steps.map((s) => s.id).filter((s) => reached.has(s));
		};
		for (const [step, key, value] of [
			['climate', 'conserveMoisture', true],
			['climate', 'evaporationModel', 'seasonal'],
			['skeleton', 'snowline', 'climate'],
			['skeleton', 'rainErosion', 1],
			['height', 'deposition', 1],
			['flow', 'diffuseFlow', 1]
		] as const) {
			setStepParameter(world, step, key, value);
			const ran = (await runStale(world)).map((r) => r.stepId);
			expect(ran, key).toEqual(after(step, key));
			expect(ran.length, key).toBeLessThan(steps.length);
		}
	});
});
