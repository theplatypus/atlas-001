import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit } from '../../src/lib/world/model/world.js';
import { applyPatch } from '../../src/lib/world/pipeline/applyPatch.js';
import { hashArtifact, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';
import {
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { RegionId } from '../../src/lib/world/model/ids.js';

/**
 * Provenance hashes are cached for graphs, so the cache has to give way the
 * moment the content does - through every route a graph can actually change.
 * Each test below takes one of those routes.
 */
async function generated(): Promise<World> {
	const world = createWorld({ seed: 'provenance' });
	await runStale(world);
	return world;
}

describe('provenance hashes', () => {
	it('are stable while nothing changes', async () => {
		const world = await generated();
		expect(hashArtifact(world, ARTIFACT_REGIONS)).toBe(hashArtifact(world, ARTIFACT_REGIONS));
		expect(hashArtifact(world, ARTIFACT_HEIGHT)).toBe(hashArtifact(world, ARTIFACT_HEIGHT));
	});

	it('are the same for the same content generated twice', async () => {
		const a = await generated();
		const b = await generated();
		expect(hashArtifact(a, ARTIFACT_REGIONS)).toBe(hashArtifact(b, ARTIFACT_REGIONS));
		expect(hashArtifact(a, ARTIFACT_HEIGHT)).toBe(hashArtifact(b, ARTIFACT_HEIGHT));
	});

	it('follow a graph changed by a stage patch', async () => {
		const world = await generated();
		const before = hashArtifact(world, ARTIFACT_REGIONS);
		const regionId = world.graphs.get(GRAPH_REGIONS)!.nodes()[0]!;
		applyPatch(world, {
			graphChanges: [
				{
					kind: 'setNodeAttributes',
					graphId: GRAPH_REGIONS,
					nodeId: regionId,
					attributes: { biome: 'desert' }
				}
			]
		});
		expect(hashArtifact(world, ARTIFACT_REGIONS)).not.toBe(before);
	});

	it('follow a graph changed by a manual edit', async () => {
		const world = await generated();
		const before = hashArtifact(world, ARTIFACT_REGIONS);
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const regionId = regions.nodes()[0]! as RegionId;
		recordEdit(world, {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId,
			land: regions.getNodeAttribute(regionId, 'land') !== true
		});
		expect(hashArtifact(world, ARTIFACT_REGIONS)).not.toBe(before);
	});

	it('follow a graph changed directly through its own API', async () => {
		// Anything holding the graph can call graphology's methods, so the
		// invalidation lives on the graph's events rather than in our callers.
		const world = await generated();
		const before = hashArtifact(world, ARTIFACT_REGIONS);
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		regions.setNodeAttribute(regions.nodes()[0]!, 'note', 'touched');
		const touched = hashArtifact(world, ARTIFACT_REGIONS);
		expect(touched).not.toBe(before);
		regions.dropNode(regions.nodes()[1]!);
		expect(hashArtifact(world, ARTIFACT_REGIONS)).not.toBe(touched);
	});

	it('follow a field written in place', async () => {
		// Fields have no events - a land override stamps straight into the
		// mask - so they are hashed afresh every time rather than cached.
		const world = await generated();
		const before = hashArtifact(world, ARTIFACT_HEIGHT);
		const height = world.fields.get(ARTIFACT_HEIGHT)!;
		height.data[Math.floor(height.data.length / 2)] = height.data[0]! + 1234.5;
		expect(hashArtifact(world, ARTIFACT_HEIGHT)).not.toBe(before);
	});

	it('tell apart fields that share a range but not their contents', () => {
		// The old field hash was width, height, minimum and maximum, which
		// recorded these two as the same input.
		const world = createWorld({ seed: 'provenance' });
		const extent = world.metadata.extent;
		const rising = new ScalarField({
			width: 4,
			height: 1,
			extent,
			data: Float32Array.of(0, 1, 2, 3)
		});
		const falling = new ScalarField({
			width: 4,
			height: 1,
			extent,
			data: Float32Array.of(3, 2, 1, 0)
		});
		world.fields.set(ARTIFACT_HEIGHT, rising);
		const a = hashArtifact(world, ARTIFACT_HEIGHT);
		world.fields.set(ARTIFACT_HEIGHT, falling);
		expect(hashArtifact(world, ARTIFACT_HEIGHT)).not.toBe(a);
	});
});

describe('digests', () => {
	it('ignore the order attributes were written in', async () => {
		const { default: Graph } = await import('graphology');
		const { digestGraph } = await import('../../src/lib/world/pipeline/digest.js');
		const a = new Graph();
		a.addNode('n', { x: 1, y: 2, label: 'a' });
		const b = new Graph();
		b.addNode('n', { label: 'a', y: 2, x: 1 });
		expect(digestGraph(a)).toBe(digestGraph(b));
	});

	it('tell apart values that would print alike', async () => {
		const { default: Graph } = await import('graphology');
		const { digestGraph } = await import('../../src/lib/world/pipeline/digest.js');
		const variants: unknown[] = [
			1,
			'1',
			[1],
			{ 0: 1 },
			true,
			null,
			undefined,
			1.0000001,
			[[1], 2],
			[1, [2]]
		];
		const seen = new Set<string>();
		for (const value of variants) {
			const g = new Graph();
			g.addNode('n', { value });
			seen.add(digestGraph(g));
		}
		expect(seen.size).toBe(variants.length);
	});
});
