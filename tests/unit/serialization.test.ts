import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { GRAPH_CONTROL_POINTS, GRAPH_REGIONS } from '../../src/lib/world/model/types.js';
import { ARTIFACT_CONTROL_POINTS } from '../../src/lib/world/model/types.js';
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

	it('rejects an unknown format version', () => {
		expect(() => worldSerializer.deserialize({ formatVersion: 999 })).toThrow(
			/Unsupported world format version/
		);
	});
});
