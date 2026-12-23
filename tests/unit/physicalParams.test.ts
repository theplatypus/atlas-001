import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import type { World } from '../../src/lib/world/model/types.js';
import {
	JsonWorldSerializer,
	worldSerializer
} from '../../src/lib/world/serialization/serializer.js';
import { BEFORE_PHYSICAL_PROCESSES } from '../../src/lib/world/serialization/migrate.js';
import { STEPS } from '../../src/lib/world/pipeline/registry.js';

/** Each process: its stage, its key, a new world's value, a saved world's. */
const PROCESSES = [
	['climate', 'conserveMoisture', true, false],
	['climate', 'recycling', 0.5, 0.5],
	['climate', 'evaporationModel', 'seasonal', 'mean'],
	['skeleton', 'snowline', 'climate', 'latitude'],
	['skeleton', 'rainErosion', 1, 0],
	['height', 'deposition', 1, 0],
	['flow', 'diffuseFlow', 1, 0],
	['flow', 'channelArea', 0.3, 0.3]
] as const;

const valuesOf = (world: World) =>
	PROCESSES.map(([step, key]) => world.pipeline.stepParams[step]?.[key]);
const NEW = PROCESSES.map((p) => p[2]);
const SAVED = PROCESSES.map((p) => p[3]);

/** A world as it was saved before the processes: without their parameters. */
function savedBefore(): World {
	const world = createWorld({ seed: 'before-processes' });
	for (const [step, key] of PROCESSES) delete world.pipeline.stepParams[step]![key];
	return world;
}

describe('the parameters of the physical processes', () => {
	it('are on in a new world', () => {
		expect(valuesOf(createWorld({ seed: 'new' }))).toEqual(NEW);
	});

	it.each(['full', 'recipe'] as const)(
		'are off in a %s file saved without them, and kept in one saved with them',
		async (kind) => {
			const old = await worldSerializer.decode(
				await worldSerializer.encode(savedBefore(), { kind })
			);
			expect(valuesOf(old.world)).toEqual(SAVED);
			const recent = createWorld({ seed: 'new' });
			const loaded = await worldSerializer.decode(await worldSerializer.encode(recent, { kind }));
			expect(valuesOf(loaded.world)).toEqual(NEW);
		}
	);

	it('are off in a version 1 document saved without them', () => {
		const json = new JsonWorldSerializer();
		expect(valuesOf(json.parse(json.stringify(savedBefore())))).toEqual(SAVED);
	});

	it('are off in a world saved before a whole stage', () => {
		const world = savedBefore();
		delete world.pipeline.stepParams.flow;
		const json = new JsonWorldSerializer();
		expect(valuesOf(json.parse(json.stringify(world)))).toEqual(SAVED);
	});

	it('are all listed, and all declared by their stage', () => {
		const listed = Object.entries(BEFORE_PHYSICAL_PROCESSES).flatMap(([step, values]) =>
			Object.keys(values).map((key) => `${step}.${key}`)
		);
		expect(listed.sort()).toEqual(PROCESSES.map(([step, key]) => `${step}.${key}`).sort());
		for (const [step, key] of PROCESSES) {
			const declared = STEPS.find((s) => s.id === step)!.paramSpecs.map((spec) => spec.key);
			expect(declared).toContain(key);
		}
	});
});
