import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit } from '../../src/lib/world/model/world.js';
import { applyPatch } from '../../src/lib/world/pipeline/applyPatch.js';
import {
	hashArtifact,
	runStale,
	runStep,
	runStepAndDownstream
} from '../../src/lib/world/pipeline/pipeline.js';
import { STEPS, artifactContents } from '../../src/lib/world/pipeline/registry.js';
import { digestGraph } from '../../src/lib/world/pipeline/digest.js';
import { Graph } from '../../src/lib/world/graph/graphStore.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';
import {
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	ARTIFACT_WATER,
	GRAPH_LAKES,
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

describe('artifact contents', () => {
	it('are declared for every output of every step, and only for outputs', () => {
		for (const step of STEPS) {
			expect(Object.keys(step.contents).sort(), step.id).toEqual([...step.outputs].sort());
		}
	});

	it('claim everything a generated world holds, each piece exactly once', async () => {
		// Anything a step writes but no artifact lists would change without
		// its provenance noticing - which is how the water stage's lakes went
		// unhashed while its record said 'missing'.
		const world = await generated();
		const owners = new Map<string, string[]>();
		const claim = (key: string, artifact: string): void => {
			owners.set(key, [...(owners.get(key) ?? []), artifact]);
		};
		for (const step of STEPS) {
			for (const output of step.outputs) {
				const contents = artifactContents(output)!;
				for (const id of contents.graphs ?? []) claim(`graph:${id}`, output);
				for (const id of contents.fields ?? []) claim(`field:${id}`, output);
				for (const prefix of contents.geometryPrefixes ?? []) {
					for (const id of world.geometries.idsWithPrefix(prefix)) claim(`geometry:${id}`, output);
				}
				expect(hashArtifact(world, output), output).not.toBe('missing');
			}
		}
		const held = [
			...world.graphs.ids().map((id) => `graph:${id}`),
			...world.fields.ids().map((id) => `field:${id}`),
			...world.geometries.ids().map((id) => `geometry:${id}`)
		];
		const unclaimed = held.filter((key) => !owners.has(key));
		const shared = [...owners].filter(([, artifacts]) => artifacts.length > 1);
		expect(unclaimed).toEqual([]);
		expect(shared).toEqual([]);
	});
});

describe('water provenance', () => {
	it('follows the lakes when the water stage re-runs', async () => {
		const world = await generated();
		const lakes = (): number => world.graphs.get(GRAPH_LAKES)?.order ?? 0;
		const first = { ...world.pipeline.provenance.water!.outputHashes };
		expect(first[ARTIFACT_WATER]).not.toBe('missing');

		// Unchanged: the same content, the same hash.
		await runStep(world, 'water');
		expect(world.pipeline.provenance.water!.outputHashes).toEqual(first);

		// Basins cut deeper drain more of their lakes.
		const lakesBefore = lakes();
		world.pipeline.stepParams.water = { ...world.pipeline.stepParams.water, sillErosion: 300 };
		await runStepAndDownstream(world, 'water');
		expect(lakes()).not.toBe(lakesBefore);
		const second = world.pipeline.provenance.water!.outputHashes;
		expect(second[ARTIFACT_WATER]).not.toBe(first[ARTIFACT_WATER]);

		// And the rivers record the water they were actually built from.
		expect(world.pipeline.provenance.rivers!.inputHashes[ARTIFACT_WATER]).toBe(
			second[ARTIFACT_WATER]
		);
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

	it('count an attribute set to undefined as no attribute, as a saved world does', () => {
		const plain = new Graph();
		plain.addNode('a', { x: 1 });
		const cleared = new Graph();
		cleared.addNode('a', { x: 1, island: undefined });
		expect(digestGraph(cleared)).toBe(digestGraph(plain));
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
