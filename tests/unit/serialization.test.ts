import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit, setStepParameter } from '../../src/lib/world/model/world.js';
import {
	orderedSteps,
	runStale,
	runStepAndDownstream
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	JsonWorldSerializer,
	worldSerializer
} from '../../src/lib/world/serialization/serializer.js';
import { GRAPH_CONTROL_POINTS, GRAPH_REGIONS } from '../../src/lib/world/model/types.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_HOTSPOTS,
	ARTIFACT_INTRAPLATE,
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	GRAPH_HOTSPOTS
} from '../../src/lib/world/model/types.js';
import { nextManualHotspotId } from '../../src/lib/world/model/ids.js';
import type { HotspotAttributes } from '../../src/lib/world/generation/steps/hotspots.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';
import type { World } from '../../src/lib/world/model/types.js';

const json = new JsonWorldSerializer();

/** Saved to a file and loaded again. */
async function roundTrip(world: World): Promise<World> {
	return (await worldSerializer.decode(await worldSerializer.encode(world))).world;
}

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

		const restored = await roundTrip(world);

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
		const restored = await roundTrip(world);
		expect(restored.pipeline.artifacts.regions!.state).toBe('valid');
		expect(restored.geometries.size).toBe(world.geometries.size);
	});

	it('round-trips scalar fields', async () => {
		const world = createWorld({ seed: 'fields' });
		const data = Float32Array.from({ length: 16 }, (_, i) => i * 0.5);
		world.fields.set(
			'height',
			new ScalarField({ width: 4, height: 4, extent: world.metadata.extent, data })
		);
		const restored = await roundTrip(world);
		expect(Array.from(restored.fields.require('height').data)).toEqual(Array.from(data));
	});

	it('round-trips a fully generated world including its fields', async () => {
		const world = createWorld({ seed: 'full-pipeline' });
		world.pipeline.stepParams.controlPoints = {
			...world.pipeline.stepParams.controlPoints,
			count: 40
		};
		world.pipeline.stepParams.height = { ...world.pipeline.stepParams.height, resolution: 32 };
		await runStale(world);

		const restored = await roundTrip(world);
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

	it('keeps erosion and glaciation for new worlds, and none for worlds saved before them', async () => {
		const world = createWorld({ seed: 'erosion-params' });
		expect(world.pipeline.stepParams.skeleton!.erosion).toBe(1);
		const reloaded = (await roundTrip(world)).pipeline.stepParams;
		expect(reloaded.skeleton!.erosion).toBe(1);
		expect(reloaded.skeleton!.glaciation).toBe(1);
		// A world saved before erosion, and before the skeleton that holds it.
		const doc = json.serialize(world) as {
			pipeline: { stepParams: Record<string, Record<string, unknown>> };
		};
		delete doc.pipeline.stepParams.skeleton;
		const loaded = json.deserialize(doc).pipeline.stepParams;
		expect(loaded.skeleton!.erosion).toBe(0);
		expect(loaded.skeleton!.glaciation).toBe(0);
		expect(loaded.height).not.toHaveProperty('erosion');
		expect(world.pipeline.stepParams.skeleton!.glaciation).toBe(1);
	});

	it('gives new worlds intra-plate relief, and none to worlds saved before it', async () => {
		const world = createWorld({ seed: 'intraplate-params' });
		const height = world.pipeline.stepParams.height!;
		expect(height.hotspotRelief).toBe(3000);
		expect(height.ancientRelief).toBe(1500);
		const reloaded = (await roundTrip(world)).pipeline.stepParams.height!;
		expect(reloaded.hotspotRelief).toBe(3000);
		expect(reloaded.ancientRelief).toBe(1500);
		const doc = json.serialize(world) as {
			pipeline: { stepParams: Record<string, Record<string, unknown>> };
		};
		delete doc.pipeline.stepParams.height!.hotspotRelief;
		delete doc.pipeline.stepParams.height!.ancientRelief;
		const loaded = json.deserialize(doc).pipeline.stepParams.height!;
		expect(loaded.hotspotRelief).toBe(0);
		expect(loaded.ancientRelief).toBe(0);
	});

	it('regenerates a world saved before intra-plate relief with its elevation unchanged', async () => {
		// Saved by the editor as it was just before intra-plate relief (commit
		// cd285b7): no intraplate stage, no hotspot or ancient range heights.
		const world = json.parse(
			readFileSync('tests/unit/fixtures/world-before-intraplate.json', 'utf8')
		);
		expect(world.pipeline.stepParams.intraplate).toBeUndefined();
		expect(world.pipeline.artifacts[ARTIFACT_INTRAPLATE]).toBeUndefined();
		const saved = Array.from(world.fields.require(FIELD_HEIGHT).data);
		// Saved worlds take the defaults of arc volcanoes, coastal islands and
		// continental islands, which raise parts of the sea floor or cut
		// straits: off, to compare the rest.
		withoutNewIslands(world);

		// Loading runs the new stages, which dirty the height below them. The
		// relief skeleton has since remade the mountains, so only the sea
		// floor is as it was saved.
		const ran = (await runStale(world)).map((r) => r.stepId);
		expect(ran).toContain('intraplate');
		expect(ran).toContain('skeleton');
		expect(ran).toContain('height');
		const loaded = Array.from(world.fields.require(FIELD_HEIGHT).data);
		expectSeaFloorKept(loaded, saved);

		// Regenerating it all from the first stage gives the same world.
		await runStepAndDownstream(world, orderedSteps()[0]!.id);
		expect(Array.from(world.fields.require(FIELD_HEIGHT).data)).toEqual(loaded);
	}, 60_000);

	it('regenerates a world saved before editable hotspots with its hotspots and elevation unchanged', async () => {
		// Saved by the editor as it was just before editable hotspots (commit
		// dd3445d): hotspots placed by the intra-plate stage, its count there.
		const text = readFileSync('tests/unit/fixtures/world-before-hotspots.json', 'utf8');
		const doc = JSON.parse(text);
		expect(doc.pipeline.stepParams.intraplate.hotspotCount).toBe(3);
		expect(doc.pipeline.stepParams.hotspots).toBeUndefined();
		const world = json.deserialize(doc);
		// The count moved to the new stage; islands are off; hand ids start at 0.
		expect(world.pipeline.stepParams.hotspots).toEqual({ count: 3 });
		expect(world.pipeline.stepParams.intraplate).not.toHaveProperty('hotspotCount');
		expect(world.pipeline.stepParams.height!.hotspotIslands).toBe(false);
		expect(world.pipeline.stepParams.height!.islandsOffEdges).toBe(false);
		expect(world.pipeline.stepParams.rivers!.meandersOnGround).toBe(false);
		expect(world.metadata.counters.manualHotspot).toBe(0);
		expect(world.pipeline.artifacts[ARTIFACT_HOTSPOTS]).toBeUndefined();
		const savedHeight = Array.from(world.fields.require(FIELD_HEIGHT).data);
		const savedHotspots = world.graphs.require(GRAPH_HOTSPOTS);
		withoutNewIslands(world);
		const positions = new Map(
			savedHotspots.mapNodes((id, a) => [id, (a as unknown as HotspotAttributes).position] as const)
		);

		const ran = (await runStale(world)).map((r) => r.stepId);
		expect(ran).toContain('hotspots');
		expect(ran).toContain('height');
		// The relief skeleton has since remade the mountains: the sea floor stays.
		const loaded = Array.from(world.fields.require(FIELD_HEIGHT).data);
		expectSeaFloorKept(loaded, savedHeight);
		expect(world.fields.require(FIELD_ISLANDS).data.every((v) => v === 0)).toBe(true);
		const hotspots = world.graphs.require(GRAPH_HOTSPOTS);
		expect(hotspots.nodes().sort()).toEqual([...positions.keys()].sort());
		// The saved graph kept positions to 4 decimals.
		hotspots.forEachNode((id, a) => {
			const [x, y] = (a as unknown as HotspotAttributes).position;
			expect(x).toBeCloseTo(positions.get(id)![0], 4);
			expect(y).toBeCloseTo(positions.get(id)![1], 4);
		});
		expect(nextManualHotspotId(world.metadata.counters)).toBe('hs_m0000');

		// Regenerating it all from the first stage gives the same world.
		await runStepAndDownstream(world, orderedSteps()[0]!.id);
		expect(Array.from(world.fields.require(FIELD_HEIGHT).data)).toEqual(loaded);
	}, 60_000);

	it('round-trips the hotspots, the islands switch and the hand-added hotspot counter', async () => {
		const world = createWorld({ seed: 'hotspots-saved' });
		await runStale(world);
		nextManualHotspotId(world.metadata.counters);
		recordEdit(world, {
			kind: 'addHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: 'hs_m0000',
			x: 1,
			y: 30
		});
		const restored = await roundTrip(world);
		expect(restored.pipeline.stepParams.height!.hotspotIslands).toBe(true);
		expect(restored.pipeline.stepParams.height!.islandsOffEdges).toBe(true);
		expect(restored.pipeline.stepParams.rivers!.meandersOnGround).toBe(true);
		expect(restored.pipeline.stepParams.hotspots).toEqual(world.pipeline.stepParams.hotspots);
		expect(restored.metadata.counters.manualHotspot).toBe(1);
		expect(restored.graphs.require(GRAPH_HOTSPOTS).export()).toEqual(
			world.graphs.require(GRAPH_HOTSPOTS).export()
		);
		expect(Array.from(restored.fields.require(FIELD_ISLANDS).data)).toEqual(
			Array.from(world.fields.require(FIELD_ISLANDS).data)
		);
		expect(restored.edits).toEqual(world.edits);
	}, 60_000);

	it('saves nothing more for an eroded world', async () => {
		const fieldsOf = async (erosion: number) => {
			const world = createWorld({ seed: 'erosion-saved' });
			world.pipeline.stepParams.skeleton = { ...world.pipeline.stepParams.skeleton, erosion };
			await runStale(world);
			const doc = json.serialize(world) as {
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

	it('rejects a JSON document of an unknown format version', () => {
		expect(() => json.deserialize({ formatVersion: 999 })).toThrow(
			/Unsupported world format version/
		);
	});
});

/**
 * Turns off the islands added after these worlds were saved, which take their
 * defaults on loading, as every new parameter does.
 */
function withoutNewIslands(world: World): void {
	setStepParameter(world, 'height', 'arcVolcanoes', 0);
	setStepParameter(world, 'height', 'coastalIslands', 0);
	setStepParameter(world, 'landMask', 'continentalIslands', 0);
}

/** Every cell saved below sea level is loaded exactly as it was saved. */
function expectSeaFloorKept(loaded: number[], saved: number[]): void {
	let sea = 0;
	for (let i = 0; i < saved.length; i++) {
		if (saved[i]! >= 0) continue;
		sea++;
		expect(loaded[i], `cell ${i}`).toBe(saved[i]);
	}
	expect(sea).toBeGreaterThan(0);
}
