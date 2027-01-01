import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit, setStepParameter } from '../../src/lib/world/model/world.js';
import {
	artifactState,
	invalidateDownstream,
	orderedSteps,
	runStale,
	runStep
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_FLOW_DIRECTION,
	ARTIFACT_REGIONS,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import { nextManualControlPointId } from '../../src/lib/world/model/ids.js';

describe('pipeline state and invalidation', () => {
	it('runs every step after the steps that produce its inputs', () => {
		const order = orderedSteps();
		const position = new Map(order.map((step, index) => [step.id, index]));
		for (const step of order) {
			for (const input of step.inputs) {
				const producer = order.find((other) => other.outputs.includes(input));
				expect(producer, `${step.id} needs ${input}`).toBeDefined();
				expect(position.get(producer!.id)!, `${producer!.id} before ${step.id}`).toBeLessThan(
					position.get(step.id)!
				);
			}
		}
	});

	it('tells of each step before it runs, and of the whole run', async () => {
		const world = createWorld({ seed: 'told', extent: { minX: 0, minY: 0, maxX: 24, maxY: 16 } });
		const order = orderedSteps().map((step) => step.id);
		const told: string[] = [];
		await runStale(world, undefined, (stepId, planned) => {
			expect(planned).toEqual(order);
			expect(world.pipeline.provenance[stepId]).toBeUndefined();
			told.push(stepId);
		});
		expect(told).toEqual(order);
		await runStale(world, undefined, () => expect.unreachable());
	});

	it('orders steps by their declared dependencies', () => {
		expect(orderedSteps().map((s) => s.id)).toEqual([
			'controlPoints',
			'regions',
			'landMask',
			'plates',
			'tectonics',
			'hotspots',
			'intraplate',
			'skeleton',
			'height',
			'coastline',
			'relief',
			'flow',
			'climate',
			'water',
			'rivers',
			'biomes',
			'biomeMap'
		]);
	});

	it('runs the climate after the flow it foresees the lakes from', async () => {
		const order = orderedSteps().map((s) => s.id);
		expect(order.indexOf('climate')).toBeGreaterThan(order.indexOf('flow'));
		expect(orderedSteps().find((s) => s.id === 'climate')!.inputs).toContain(
			ARTIFACT_FLOW_DIRECTION
		);
		const world = createWorld({ seed: 'p', extent: { minX: -8, minY: 38, maxX: 8, maxY: 48 } });
		await runStale(world);
		setStepParameter(world, 'flow', 'fillEpsilon', 0.002);
		const dirty = orderedSteps().filter((s) =>
			s.outputs.some((artifact) => artifactState(world, artifact) === 'dirty')
		);
		expect(dirty.map((s) => s.id)).toEqual([
			'flow',
			'climate',
			'water',
			'rivers',
			'biomes',
			'biomeMap'
		]);
	});

	it('makes the relief again when the climate that shapes it changes', async () => {
		const world = createWorld({ seed: 'p', extent: { minX: -8, minY: 38, maxX: 8, maxY: 48 } });
		await runStale(world);
		setStepParameter(world, 'climate', 'meanTemperature', 10);
		const states = orderedSteps().map((s) => [
			s.id,
			s.outputs.some((artifact) => artifactState(world, artifact) === 'dirty')
		]);
		const from = orderedSteps().findIndex((s) => s.id === 'skeleton');
		expect(states).toEqual(orderedSteps().map((s, i) => [s.id, i >= from]));
	});

	it('starts with every artifact missing', () => {
		const world = createWorld({ seed: 'p' });
		expect(artifactState(world, ARTIFACT_CONTROL_POINTS)).toBe('missing');
		expect(artifactState(world, ARTIFACT_REGIONS)).toBe('missing');
	});

	it('marks artifacts valid once computed', async () => {
		const world = createWorld({ seed: 'p' });
		await runStale(world);
		expect(artifactState(world, ARTIFACT_CONTROL_POINTS)).toBe('valid');
		expect(artifactState(world, ARTIFACT_REGIONS)).toBe('valid');
	});

	it('dirties downstream artifacts when an upstream one changes', async () => {
		const world = createWorld({ seed: 'p' });
		await runStale(world);
		invalidateDownstream(world, ARTIFACT_CONTROL_POINTS);
		expect(artifactState(world, ARTIFACT_CONTROL_POINTS)).toBe('valid');
		expect(artifactState(world, ARTIFACT_REGIONS)).toBe('dirty');
	});

	it('dirties the owning step and downstream when a parameter changes', async () => {
		const world = createWorld({ seed: 'p' });
		await runStale(world);
		setStepParameter(world, 'controlPoints', 'count', 40);
		expect(artifactState(world, ARTIFACT_CONTROL_POINTS)).toBe('dirty');
		expect(artifactState(world, ARTIFACT_REGIONS)).toBe('dirty');
		await runStale(world);
		expect(world.graphs.require(GRAPH_CONTROL_POINTS).order).toBeLessThanOrEqual(40);
		expect(artifactState(world, ARTIFACT_REGIONS)).toBe('valid');
	});

	it('leaves missing artifacts missing instead of dirtying them', () => {
		const world = createWorld({ seed: 'p' });
		invalidateDownstream(world, ARTIFACT_CONTROL_POINTS);
		expect(artifactState(world, ARTIFACT_REGIONS)).toBe('missing');
	});

	it('records provenance for each executed step', async () => {
		const world = createWorld({ seed: 'p' });
		await runStale(world);
		const provenance = world.pipeline.provenance.regions;
		expect(provenance).toBeDefined();
		expect(provenance!.counts.regions).toBeGreaterThan(0);
		expect(provenance!.inputHashes[ARTIFACT_CONTROL_POINTS]).toBeTruthy();
		expect(provenance!.parametersHash).toHaveLength(32);
	});

	it('replays manual edits after the producing step re-runs', async () => {
		const world = createWorld({ seed: 'p' });
		await runStale(world);
		const pointId = nextManualControlPointId(world.metadata.counters);
		recordEdit(world, {
			kind: 'addControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId,
			x: 1,
			y: 2
		});
		const movedId = 'cp_g0000' as const;
		// Inside the default extent, which is centred on 30 degrees north.
		recordEdit(world, {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId: movedId,
			x: -5,
			y: 20
		});

		await runStep(world, 'controlPoints');
		const graph = world.graphs.require(GRAPH_CONTROL_POINTS);
		expect(graph.hasNode(pointId)).toBe(true);
		expect(graph.getNodeAttribute(movedId, 'x')).toBe(-5);
		expect(graph.getNodeAttribute(movedId, 'y')).toBe(20);
	});

	it('propagates a moved control point into the region geometry', async () => {
		const world = createWorld({ seed: 'p' });
		await runStale(world);
		const before = world.graphs.require(GRAPH_REGIONS).getNodeAttribute('rg_g0000', 'centroid');
		recordEdit(world, {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId: 'cp_g0000',
			x: 12,
			y: 38
		});
		invalidateDownstream(world, ARTIFACT_CONTROL_POINTS);
		await runStale(world);
		const after = world.graphs.require(GRAPH_REGIONS).getNodeAttribute('rg_g0000', 'centroid');
		expect(after).not.toEqual(before);
	});
});

describe('manual edit clamping', () => {
	it('keeps a point dropped outside the world strictly inside its own region', async () => {
		const world = createWorld({ seed: 'clamp' });
		await runStale(world);
		recordEdit(world, {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId: 'cp_g0000',
			x: -999,
			y: -999
		});
		invalidateDownstream(world, ARTIFACT_CONTROL_POINTS);
		await runStale(world);

		const points = world.graphs.require(GRAPH_CONTROL_POINTS);
		const x = points.getNodeAttribute('cp_g0000', 'x') as number;
		const y = points.getNodeAttribute('cp_g0000', 'y') as number;
		const e = world.metadata.extent;
		expect(x).toBeGreaterThan(e.minX);
		expect(y).toBeGreaterThan(e.minY);

		// The generator must be strictly inside its own cell, not on its edge.
		const regions = world.graphs.require(GRAPH_REGIONS);
		const geometryId = regions.getNodeAttribute('rg_g0000', 'geometryId') as string;
		const ring = (world.geometries.require(geometryId) as { coordinates: [number, number][][] })
			.coordinates[0]!;
		let inside = false;
		for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
			const [xi, yi] = ring[i]!;
			const [xj, yj] = ring[j]!;
			if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
		}
		expect(inside).toBe(true);
	});
});
