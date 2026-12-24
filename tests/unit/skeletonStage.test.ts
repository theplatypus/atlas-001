import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { JsonWorldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import {
	artifactState,
	orderedSteps,
	runStale,
	runStep
} from '../../src/lib/world/pipeline/pipeline.js';
import { getStep } from '../../src/lib/world/pipeline/registry.js';
import {
	ARTIFACT_SKELETON,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import { asLonLat } from '../../src/lib/world/fields/grid.js';
import { DIRECTION_COL, DIRECTION_ROW } from '../../src/lib/world/fields/directions.js';
import { burnValleys } from '../../src/lib/world/skeleton/burn.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import {
	createWorkerSkeletonGenerator,
	inlineSkeletonGenerator
} from '../../src/lib/world/skeleton/generator.js';
import { beltInput } from './helpers/skeletonFixtures.js';

describe('the relief skeleton stage', () => {
	it('runs after intra-plate relief and before height, and feeds flow and rivers', () => {
		const ids = orderedSteps().map((step) => step.id);
		expect(ids.indexOf('skeleton')).toBeGreaterThan(ids.indexOf('intraplate'));
		expect(ids.indexOf('skeleton')).toBeLessThan(ids.indexOf('height'));
		for (const id of ['height', 'flow', 'rivers']) {
			expect(getStep(id).inputs).toContain(ARTIFACT_SKELETON);
		}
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

describe('flow through the skeleton’s valleys', () => {
	it('sends the water in a valley down that valley or its parent, and leaves the elevation alone', async () => {
		const world = createWorld({ seed: 'skeleton-flow' });
		await runStale(world);
		const height = world.fields.require(FIELD_HEIGHT);
		const before = Float32Array.from(height.data);
		const direction = world.fields.require(FIELD_FLOW_DIRECTION).data;
		const curves = skeletonCurves(
			world.graphs.require(GRAPH_SKELETON_VALLEYS),
			world.graphs.require(GRAPH_SKELETON_RIDGES)
		);
		const { width, height: rows, extent } = height;
		const burned = burnValleys(curves, asLonLat(height.grid));
		const v = curves.valleys;
		const count = v.offsets.length - 1;
		// Each valley's parent: the valley whose anchors, mouth aside, hold its mouth.
		const owner = new Map<string, number>();
		for (let c = 0; c < count; c++) {
			for (let a = v.offsets[c]! + 1; a < v.offsets[c + 1]!; a++)
				owner.set(`${v.x[a]},${v.y[a]}`, c);
		}
		const cellKm2 = (y: number) =>
			((extent.maxX - extent.minX) / width) *
			111.32 *
			Math.cos((y * Math.PI) / 180) *
			(((extent.maxY - extent.minY) / rows) * 111.32);
		let followed = 0;
		let total = 0;
		for (let c = 0; c < count; c++) {
			const mouth = v.offsets[c]!;
			if (v.area[mouth + 1]! < 20 * cellKm2(v.y[mouth]!)) continue;
			const own = new Set(burned.cells[c]);
			const parent = owner.get(`${v.x[mouth]},${v.y[mouth]}`);
			const theirs = new Set(parent === undefined ? [] : burned.cells[parent]);
			const path = burned.cells[c]!;
			for (let k = 0; k + 1 < path.length; k++) {
				const i = path[k]!;
				const d = direction[i]!;
				if (d === 0) continue;
				const row = Math.floor(i / width);
				let col = i - row * width + DIRECTION_COL[d]!;
				if (col < 0 || col >= width) col = (col + width) % width;
				const next = (row + DIRECTION_ROW[d]!) * width + col;
				total++;
				if (own.has(next) || theirs.has(next)) followed++;
			}
		}
		expect(total).toBeGreaterThan(100);
		expect(followed / total).toBeGreaterThanOrEqual(0.9);
		// Burning changes the routing only.
		await runStep(world, 'flow');
		expect(world.fields.require(FIELD_HEIGHT).data).toEqual(before);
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
		const world = new JsonWorldSerializer().deserialize(doc as never);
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
