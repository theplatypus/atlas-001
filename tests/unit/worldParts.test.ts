import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import type { World } from '../../src/lib/world/model/types.js';
import { hashArtifact, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { WorldAssembler, partsOf } from '../../src/lib/world/serialization/worldParts.js';

/** The world as another thread puts it together. */
function sent(world: World): World {
	const assembler = new WorldAssembler();
	for (const part of partsOf(world)) assembler.add(structuredClone(part));
	return assembler.finish();
}

describe('a world sent in parts', () => {
	let world: World;
	beforeAll(async () => {
		world = createWorld({ seed: 'parts' });
		await runStale(world);
		setStepParameter(world, 'biomes', 'shapes', 'regions');
	});

	it('arrives whole, every artifact with its hash', () => {
		const copy = sent(world);
		expect(copy.metadata).toEqual(world.metadata);
		expect(copy.pipeline).toEqual(world.pipeline);
		expect(copy.edits).toEqual(world.edits);
		expect(copy.graphs.export()).toEqual(world.graphs.export());
		expect(copy.geometries.export()).toEqual(world.geometries.export());
		expect(copy.fields.ids()).toEqual(world.fields.ids());
		for (const id of world.fields.ids()) {
			expect(copy.fields.require(id).grid.spec, id).toEqual(world.fields.require(id).grid.spec);
		}
		for (const id of Object.keys(world.pipeline.artifacts)) {
			expect(hashArtifact(copy, id), id).toBe(hashArtifact(world, id));
		}
	});

	it('keeps the numbers JSON cannot write', () => {
		const points = world.graphs.require('controlPoints');
		const node = points.nodes()[0]!;
		points.mergeNodeAttributes(node, { a: -0, b: NaN, c: Infinity });
		const got = sent(world).graphs.require('controlPoints').getNodeAttributes(node);
		expect(got).toMatchObject({ a: -0, b: NaN, c: Infinity });
		expect(Object.is(got.a, -0)).toBe(true);
	});

	it('is a copy: the fields sent do not change with the world', () => {
		const copy = sent(world);
		const { data } = world.fields.require('height');
		const before = copy.fields.require('height').data[0];
		data[0]! += 1;
		expect(copy.fields.require('height').data[0]).toBe(before);
	});
});
