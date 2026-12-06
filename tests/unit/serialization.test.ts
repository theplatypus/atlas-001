import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit } from '../../src/lib/world/model/world.js';
import {
	orderedSteps,
	runStale,
	runStepAndDownstream
} from '../../src/lib/world/pipeline/pipeline.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { GRAPH_CONTROL_POINTS, GRAPH_REGIONS } from '../../src/lib/world/model/types.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_INTRAPLATE,
	FIELD_HEIGHT
} from '../../src/lib/world/model/types.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';

describe('world serialization', () => {
	it('round-trips topology, geometry, pipeline state and edits', async () => {
		const world = createWorld({ seed: 'serialize-me' });
		await runStale(world);
		recordEdit(world, {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId: 'cp_g0000',
			x: 3,
			y: 4
		});

		const restored = worldSerializer.parse(worldSerializer.stringify(world));

		expect(restored.metadata).toEqual(world.metadata);
		expect(restored.graphs.require(GRAPH_CONTROL_POINTS).export()).toEqual(
			world.graphs.require(GRAPH_CONTROL_POINTS).export()
		);
		expect(restored.graphs.require(GRAPH_REGIONS).export()).toEqual(
			world.graphs.require(GRAPH_REGIONS).export()
		);
		expect(restored.geometries.export()).toEqual(world.geometries.export());
		expect(restored.pipeline).toEqual(world.pipeline);
		expect(restored.edits).toEqual(world.edits);
	});

	it('reproduces the visual state without regenerating', async () => {
		const world = createWorld({ seed: 'no-regen' });
		await runStale(world);
		const restored = worldSerializer.parse(worldSerializer.stringify(world));
		expect(restored.pipeline.artifacts.regions!.state).toBe('valid');
		expect(restored.geometries.size).toBe(world.geometries.size);
	});

	it('round-trips scalar fields through base64', () => {
		const world = createWorld({ seed: 'fields' });
		const data = Float32Array.from({ length: 16 }, (_, i) => i * 0.5);
		world.fields.set(
			'height',
			new ScalarField({ width: 4, height: 4, extent: world.metadata.extent, data })
		);
		const restored = worldSerializer.parse(worldSerializer.stringify(world));
		expect(Array.from(restored.fields.require('height').data)).toEqual(Array.from(data));
	});

	it('round-trips a fully generated world including its fields', async () => {
		const world = createWorld({ seed: 'full-pipeline' });
		world.pipeline.stepParams.controlPoints = {
			...world.pipeline.stepParams.controlPoints,
			count: 40
		};
		world.pipeline.stepParams.landMask = { ...world.pipeline.stepParams.landMask, resolution: 32 };
		world.pipeline.stepParams.height = { ...world.pipeline.stepParams.height, resolution: 32 };
		await runStale(world);

		const restored = worldSerializer.parse(worldSerializer.stringify(world));
		for (const id of world.fields.ids()) {
			expect(Array.from(restored.fields.require(id).data)).toEqual(
				Array.from(world.fields.require(id).data)
			);
			expect(restored.fields.require(id).width).toBe(world.fields.require(id).width);
		}
		expect(restored.graphs.require(GRAPH_REGIONS).export()).toEqual(
			world.graphs.require(GRAPH_REGIONS).export()
		);
		// Every stage reloads valid: nothing needs regenerating to see the world.
		for (const artifact of Object.values(restored.pipeline.artifacts)) {
			expect(artifact.state).toBe('valid');
		}
	});

	it('keeps erosion and glaciation for new worlds, and none for worlds saved before them', () => {
		const world = createWorld({ seed: 'erosion-params' });
		expect(world.pipeline.stepParams.height!.erosion).toBe(1);
		expect(
			worldSerializer.parse(worldSerializer.stringify(world)).pipeline.stepParams.height!.erosion
		).toBe(1);
		const doc = worldSerializer.serialize(world) as {
			pipeline: { stepParams: Record<string, Record<string, unknown>> };
		};
		delete doc.pipeline.stepParams.height!.erosion;
		delete doc.pipeline.stepParams.height!.glaciation;
		const loaded = worldSerializer.deserialize(doc).pipeline.stepParams.height!;
		expect(loaded.erosion).toBe(0);
		expect(loaded.glaciation).toBe(0);
		expect(world.pipeline.stepParams.height!.glaciation).toBe(1);
	});

	it('gives new worlds intra-plate relief, and none to worlds saved before it', () => {
		const world = createWorld({ seed: 'intraplate-params' });
		const height = world.pipeline.stepParams.height!;
		expect(height.hotspotRelief).toBe(3000);
		expect(height.ancientRelief).toBe(1500);
		const reloaded = worldSerializer.parse(worldSerializer.stringify(world)).pipeline.stepParams
			.height!;
		expect(reloaded.hotspotRelief).toBe(3000);
		expect(reloaded.ancientRelief).toBe(1500);
		const doc = worldSerializer.serialize(world) as {
			pipeline: { stepParams: Record<string, Record<string, unknown>> };
		};
		delete doc.pipeline.stepParams.height!.hotspotRelief;
		delete doc.pipeline.stepParams.height!.ancientRelief;
		const loaded = worldSerializer.deserialize(doc).pipeline.stepParams.height!;
		expect(loaded.hotspotRelief).toBe(0);
		expect(loaded.ancientRelief).toBe(0);
	});

	it('regenerates a world saved before intra-plate relief with its elevation unchanged', async () => {
		// Saved by the editor as it was just before intra-plate relief (commit
		// cd285b7): no intraplate stage, no hotspot or ancient range heights.
		const world = worldSerializer.parse(
			readFileSync('tests/unit/fixtures/world-before-intraplate.json', 'utf8')
		);
		expect(world.pipeline.stepParams.intraplate).toBeUndefined();
		expect(world.pipeline.artifacts[ARTIFACT_INTRAPLATE]).toBeUndefined();
		const saved = Array.from(world.fields.require(FIELD_HEIGHT).data);

		// Loading runs the new stage, which dirties the height below it.
		const ran = (await runStale(world)).map((r) => r.stepId);
		expect(ran).toContain('intraplate');
		expect(ran).toContain('height');
		expect(Array.from(world.fields.require(FIELD_HEIGHT).data)).toEqual(saved);

		// And so does regenerating it all from the first stage.
		await runStepAndDownstream(world, orderedSteps()[0]!.id);
		expect(Array.from(world.fields.require(FIELD_HEIGHT).data)).toEqual(saved);
	}, 60_000);

	it('saves nothing more for an eroded world', async () => {
		const fieldsOf = async (erosion: number) => {
			const world = createWorld({ seed: 'erosion-saved' });
			world.pipeline.stepParams.height = { ...world.pipeline.stepParams.height, erosion };
			await runStale(world);
			const doc = worldSerializer.serialize(world) as {
				fields: Record<string, { width: number; height: number; data: string }>;
			};
			return doc.fields;
		};
		const eroded = await fieldsOf(1);
		const plain = await fieldsOf(0);
		expect(Object.keys(eroded).sort()).toEqual(Object.keys(plain).sort());
		expect(eroded.height!.data.length).toBe(plain.height!.data.length);
		expect(eroded.height!.data).not.toBe(plain.height!.data);
	}, 60_000);

	it('rejects an unknown format version', () => {
		expect(() => worldSerializer.deserialize({ formatVersion: 999 })).toThrow(
			/Unsupported world format version/
		);
	});
});
