import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import { artifactState, orderedSteps, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { getStep } from '../../src/lib/world/pipeline/registry.js';
import {
	ARTIFACT_SKELETON,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import {
	createWorkerSkeletonGenerator,
	inlineSkeletonGenerator
} from '../../src/lib/world/skeleton/generator.js';
import { beltInput } from './helpers/skeletonFixtures.js';

describe('the relief skeleton stage', () => {
	it('runs after intra-plate relief and before height, and feeds height', () => {
		const ids = orderedSteps().map((step) => step.id);
		expect(ids.indexOf('skeleton')).toBeGreaterThan(ids.indexOf('intraplate'));
		expect(ids.indexOf('skeleton')).toBeLessThan(ids.indexOf('height'));
		expect(getStep('height').inputs).toContain(ARTIFACT_SKELETON);
	});

	it('stores the valley tree and the ridges as graphs', async () => {
		const world = createWorld({ seed: 'skeleton-stage' });
		await runStale(world);
		const valleys = world.graphs.require(GRAPH_SKELETON_VALLEYS);
		const ridges = world.graphs.require(GRAPH_SKELETON_RIDGES);
		expect(valleys.order).toBeGreaterThan(1000);
		expect(ridges.order).toBeGreaterThan(100);
		valleys.forEachNode((id) => expect(id).toMatch(/^sk_v\d+_\d+_\d+$/));
		ridges.forEachNode((id) => expect(id).toMatch(/^sk_r(\d+_){5}\d+$/));
		valleys.forEachEdge((_edge, attributes) => expect(attributes.valleyId).toMatch(/^vl_v/));
		ridges.forEachEdge((_edge, attributes) => expect(attributes.ridgeId).toMatch(/^rd_r/));
		// A tributary's mouth is its parent's anchor, not a copy of it.
		let confluences = 0;
		valleys.forEachNode((id) => {
			if (valleys.inDegree(id) >= 2) confluences++;
		});
		expect(confluences).toBeGreaterThan(100);
	}, 60_000);

	it('makes the skeleton again when a height parameter changes', async () => {
		const world = createWorld({ seed: 'skeleton-stage' });
		await runStale(world);
		expect(artifactState(world, ARTIFACT_SKELETON)).toBe('valid');
		setStepParameter(world, 'height', 'maxElevation', 5000);
		expect(artifactState(world, ARTIFACT_SKELETON)).toBe('dirty');
	}, 60_000);
});

describe('the skeleton generator', () => {
	const realWorker = globalThis.Worker;
	afterEach(() => {
		globalThis.Worker = realWorker;
	});

	it('gives the same skeleton in a worker as inline', async () => {
		// A stand-in for a Web Worker, running the worker module in this
		// thread with messages cloned both ways, as a real one would.
		const scope: {
			onmessage?: (event: { data: unknown }) => void;
			postMessage: (message: unknown) => void;
		} = { postMessage: () => undefined };
		(globalThis as unknown as { self: unknown }).self = scope;
		await import('../../src/lib/world/skeleton/skeleton.worker.js');
		class FakeWorker {
			onmessage?: (event: { data: unknown }) => void;
			onerror?: (event: { message: string }) => void;
			constructor() {
				scope.postMessage = (message) =>
					setTimeout(() => this.onmessage?.({ data: structuredClone(message) }));
			}
			postMessage(message: unknown): void {
				setTimeout(() => scope.onmessage?.({ data: structuredClone(message) }));
			}
			terminate(): void {}
		}
		globalThis.Worker = FakeWorker as unknown as typeof Worker;
		const worker = createWorkerSkeletonGenerator();
		const input = beltInput();
		const tectonicsBefore = input.tectonics!.length;
		const viaWorker = await worker.generate(input);
		const inline = await inlineSkeletonGenerator.generate(input);
		worker.dispose?.();
		expect(worker.label).toBe('web worker');
		// The caller's buffers are not detached.
		expect(input.tectonics!.length).toBe(tectonicsBefore);
		expect(Array.from(viaWorker.valleys.cell)).toEqual(Array.from(inline.valleys.cell));
		expect(Array.from(viaWorker.valleys.z)).toEqual(Array.from(inline.valleys.z));
		expect(Array.from(viaWorker.ridges.cells)).toEqual(Array.from(inline.ridges.cells));
		expect(Array.from(viaWorker.ridges.links)).toEqual(Array.from(inline.ridges.links));
	});
});

describe('worlds saved before the skeleton', () => {
	it('move erosion and glaciation to the skeleton, and regenerate', async () => {
		const doc = JSON.parse(
			readFileSync('tests/unit/fixtures/world-before-hotspots.json', 'utf8')
		) as { pipeline: { stepParams: Record<string, Record<string, unknown>> } };
		doc.pipeline.stepParams.height!.erosion = 0.4;
		const world = worldSerializer.deserialize(doc as never);
		expect(world.pipeline.stepParams.skeleton?.erosion).toBe(0.4);
		expect(world.pipeline.stepParams.height).not.toHaveProperty('erosion');
		expect(world.pipeline.stepParams.height).not.toHaveProperty('glaciation');
		expect(artifactState(world, ARTIFACT_SKELETON)).toBe('missing');
		expect(artifactState(world, 'height')).not.toBe('valid');
		await runStale(world);
		expect(artifactState(world, ARTIFACT_SKELETON)).toBe('valid');
		expect(artifactState(world, 'biomeMap')).toBe('valid');
	}, 60_000);
});
