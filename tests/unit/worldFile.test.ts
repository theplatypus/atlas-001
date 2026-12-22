import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	compareWithRecorded,
	JsonWorldSerializer,
	worldSerializer
} from '../../src/lib/world/serialization/serializer.js';
import { MAGIC, openContainer } from '../../src/lib/world/serialization/container.js';
import { createWorld, recordEdit, setStepParameter } from '../../src/lib/world/model/world.js';
import { invalidateDownstream, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_HOTSPOTS,
	FIELD_HEIGHT,
	GRAPH_CONTROL_POINTS,
	GRAPH_HOTSPOTS,
	type World
} from '../../src/lib/world/model/types.js';
import { hashesOf } from './worldHashes.js';

const FIXTURE = 'tests/unit/fixtures/world-v1-region.world.json';

/** A small world with a moved control point and a moved hotspot. */
async function editedWorld(): Promise<World> {
	const world = createWorld({
		seed: 'world-file',
		extent: { minX: -8, minY: 38, maxX: 8, maxY: 48 }
	});
	setStepParameter(world, 'controlPoints', 'count', 40);
	setStepParameter(world, 'height', 'resolution', 32);
	setStepParameter(world, 'skeleton', 'pointBudget', 2000);
	await runStale(world);
	const { x, y } = world.graphs.require(GRAPH_CONTROL_POINTS).getNodeAttributes('cp_g0005');
	recordEdit(world, {
		kind: 'moveControlPoint',
		target: ARTIFACT_CONTROL_POINTS,
		pointId: 'cp_g0005',
		x: x + 0.3,
		y: y + 0.2
	});
	invalidateDownstream(world, ARTIFACT_CONTROL_POINTS);
	await runStale(world);
	const hotspots = world.graphs.require(GRAPH_HOTSPOTS);
	const hotspotId = hotspots.nodes()[0]!;
	recordEdit(world, { kind: 'moveHotspot', target: ARTIFACT_HOTSPOTS, hotspotId, x: 1, y: 42 });
	invalidateDownstream(world, ARTIFACT_HOTSPOTS);
	await runStale(world);
	return world;
}

let world: World;
let file: Uint8Array<ArrayBuffer>;
beforeAll(async () => {
	world = await editedWorld();
	file = await worldSerializer.encode(world);
}, 60_000);

afterEach(() => {
	vi.useRealTimers();
});

describe('world files', () => {
	it('come back whole, with nothing to regenerate', async () => {
		const { world: loaded, kind, recordedHashes } = await worldSerializer.decode(file);
		expect(kind).toBe('full');
		expect(recordedHashes).toBeUndefined();
		expect(hashesOf(loaded)).toEqual(hashesOf(world));
		expect(loaded.metadata).toEqual(world.metadata);
		expect(loaded.pipeline).toEqual(world.pipeline);
		expect(loaded.edits).toEqual(world.edits);
		expect(await runStale(loaded)).toEqual([]);
	});

	it('keep every bit of a field, -0 included', async () => {
		const small = createWorld({ seed: 'bits' });
		const { ScalarField } = await import('../../src/lib/world/fields/scalarField.js');
		const data = Float32Array.of(-0, 0, NaN, Infinity, -Infinity, 1e-45);
		small.fields.set(
			'height',
			new ScalarField({ width: 3, height: 2, extent: small.metadata.extent, data })
		);
		const { world: loaded } = await worldSerializer.decode(await worldSerializer.encode(small));
		const back = loaded.fields.require('height');
		expect(new Uint32Array(back.data.buffer)).toEqual(new Uint32Array(data.buffer));
		expect([back.width, back.height, back.extent]).toEqual([3, 2, small.metadata.extent]);
	});

	it('are the same bytes for the same world, the export time aside', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:00:00Z') });
		const once = await worldSerializer.encode(world);
		const twice = await worldSerializer.encode(world);
		expect(Buffer.compare(once, twice)).toBe(0);
	});

	it('hold the world as it was when saving began', async () => {
		const edited = (await worldSerializer.decode(file)).world;
		const before = hashesOf(edited);
		const saving = worldSerializer.encode(edited);
		edited.fields.require(FIELD_HEIGHT).data.fill(7);
		edited.graphs.require(GRAPH_CONTROL_POINTS).setNodeAttribute('cp_g0001', 'x', 0);
		setStepParameter(edited, 'height', 'resolution', 64);
		edited.metadata.name = 'renamed';
		const { world: loaded } = await worldSerializer.decode(await saving);
		expect(hashesOf(edited)).not.toEqual(before);
		expect(hashesOf(loaded)).toEqual(before);
		expect(loaded.pipeline).toEqual(world.pipeline);
		expect(loaded.metadata).toEqual(world.metadata);
	});

	it('still open when they are version 1 JSON', async () => {
		const text = readFileSync(FIXTURE, 'utf8');
		const doc = JSON.parse(text);
		const { world: loaded, kind } = await worldSerializer.decode(new TextEncoder().encode(text));
		expect(kind).toBe('full');
		const again = new JsonWorldSerializer().serialize(loaded);
		expect(again.graphs).toEqual(doc.graphs);
		expect(again.geometries).toEqual(doc.geometries);
		expect(again.fields).toEqual(doc.fields);
		expect(again.edits).toEqual(doc.edits);
		expect(again.metadata).toEqual(doc.metadata);
		for (const [step, params] of Object.entries(doc.pipeline.stepParams)) {
			expect(loaded.pipeline.stepParams[step], step).toMatchObject(params as object);
		}
		expect(loaded.edits).toHaveLength(2);
		for (const artifact of Object.values(loaded.pipeline.artifacts)) {
			expect(artifact.state, artifact.id).toBe('valid');
		}
	});

	it('open and regenerate with a stage that no longer exists', async () => {
		const doc = JSON.parse(readFileSync(FIXTURE, 'utf8'));
		doc.pipeline.stepParams.contours = { interval: 200 };
		doc.pipeline.artifacts.contours = { id: 'contours', state: 'valid', producedBy: 'contours' };
		const fromJson = new TextEncoder().encode(JSON.stringify(doc));
		const { world: loaded } = await worldSerializer.decode(fromJson);
		for (const bytes of [fromJson, await worldSerializer.encode(loaded)]) {
			const { world: old } = await worldSerializer.decode(bytes);
			expect(old.pipeline.stepParams.contours).toEqual({ interval: 200 });
			setStepParameter(old, 'controlPoints', 'count', 30);
			await runStale(old);
			expect(old.pipeline.artifacts.biomeMap!.state).toBe('valid');
		}
		const recipe = await worldSerializer.decode(
			await worldSerializer.encode(loaded, { kind: 'recipe' })
		);
		expect(recipe.recordedHashes).not.toHaveProperty('contours');
		// The file's own hashes are those of the generator that wrote it. What
		// today's makes of the recipe, it makes again.
		await runStale(recipe.world);
		const again = await worldSerializer.decode(
			await worldSerializer.encode(recipe.world, { kind: 'recipe' })
		);
		await runStale(again.world);
		expect(compareWithRecorded(again.world, again.recordedHashes!)).toEqual([]);
	}, 60_000);

	it('name the damaged chunk', async () => {
		await expect(worldSerializer.decode(file.slice(0, -10))).rejects.toThrow(/chunk "geometries"/);
		const { chunks } = await openContainer(file);
		const total = chunks.reduce((sum, c) => sum + c.length, 0);
		const height = chunks.find((c) => c.name === 'field:height')!;
		const damaged = file.slice();
		damaged[file.length - total + height.offset + (height.length >> 1)]! ^= 0xff;
		await expect(worldSerializer.decode(damaged)).rejects.toThrow(/chunk "field:height"/);
	});

	it('refuse another format version, and files that are not worlds', async () => {
		const newer = file.slice();
		newer[MAGIC.length] = 3;
		await expect(worldSerializer.decode(newer)).rejects.toThrow(
			/Unsupported world format version 3/
		);
		for (const text of ['', '   ', 'PK', '[1, 2]', '<svg/>']) {
			await expect(worldSerializer.decode(new TextEncoder().encode(text))).rejects.toThrow(
				/Not a world file/
			);
		}
	});
});

describe('recipes', () => {
	it('regenerate the same world in the same build, edits included', async () => {
		const recipe = await worldSerializer.encode(world, { kind: 'recipe' });
		expect(recipe.length).toBeLessThan(16_000);
		const { world: loaded, kind, recordedHashes } = await worldSerializer.decode(recipe);
		expect(kind).toBe('recipe');
		expect(recordedHashes).toEqual(hashesOf(world));
		expect(loaded.fields.ids()).toEqual([]);
		expect(loaded.graphs.ids()).toEqual([]);
		expect(loaded.geometries.size).toBe(0);
		expect(loaded.pipeline.provenance).toEqual({});
		for (const artifact of Object.values(loaded.pipeline.artifacts)) {
			expect(artifact.state, artifact.id).toBe('missing');
		}
		await runStale(loaded);
		expect(compareWithRecorded(loaded, recordedHashes!)).toEqual([]);
		expect(hashesOf(loaded)).toEqual(hashesOf(world));
	}, 60_000);

	it('record the world as edited, not as its stages left it', async () => {
		const moved = (await worldSerializer.decode(file)).world;
		// Applied in place: the control points stay valid, unlike their provenance.
		recordEdit(moved, {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId: 'cp_g0007',
			x: 0,
			y: 43
		});
		invalidateDownstream(moved, ARTIFACT_CONTROL_POINTS);
		const { world: loaded, recordedHashes } = await worldSerializer.decode(
			await worldSerializer.encode(moved, { kind: 'recipe' })
		);
		expect(Object.keys(recordedHashes!)).toEqual([ARTIFACT_CONTROL_POINTS]);
		await runStale(loaded);
		expect(compareWithRecorded(loaded, recordedHashes!)).toEqual([]);
	}, 60_000);

	it('report only the stages that differ', () => {
		const recorded = { ...hashesOf(world), height: 'another generator', gone: 'a removed stage' };
		expect(compareWithRecorded(world, recorded)).toEqual(['height']);
	});
});
