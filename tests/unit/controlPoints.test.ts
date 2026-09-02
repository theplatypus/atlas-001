import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStep } from '../../src/lib/world/pipeline/pipeline.js';
import { GRAPH_CONTROL_POINTS } from '../../src/lib/world/model/types.js';
import { defaultSpacing } from '../../src/lib/world/generation/sampling.js';

async function generate(seed: string, count = 60) {
	const world = createWorld({ seed, createdAt: '2026-01-01T00:00:00.000Z' });
	world.pipeline.stepParams.controlPoints = { ...world.pipeline.stepParams.controlPoints, count };
	await runStep(world, 'controlPoints');
	return world;
}

describe('control point generation', () => {
	it('is deterministic for the same seed and parameters', async () => {
		const a = await generate('alpha');
		const b = await generate('alpha');
		expect(a.graphs.require(GRAPH_CONTROL_POINTS).export()).toEqual(
			b.graphs.require(GRAPH_CONTROL_POINTS).export()
		);
	});

	it('differs across seeds', async () => {
		const a = await generate('alpha');
		const b = await generate('beta');
		expect(a.graphs.require(GRAPH_CONTROL_POINTS).export()).not.toEqual(
			b.graphs.require(GRAPH_CONTROL_POINTS).export()
		);
	});

	it('assigns stable ids that do not depend on array position', async () => {
		const world = await generate('alpha');
		const ids = world.graphs.require(GRAPH_CONTROL_POINTS).nodes();
		expect(ids[0]).toBe('cp_g0000');
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('respects the minimum spacing', async () => {
		const world = await generate('spacing', 120);
		const graph = world.graphs.require(GRAPH_CONTROL_POINTS);
		const spacing = defaultSpacing(world.metadata.extent, 120);
		const points = graph
			.nodes()
			.map(
				(id) =>
					[
						graph.getNodeAttribute(id, 'x') as number,
						graph.getNodeAttribute(id, 'y') as number
					] as [number, number]
			);
		for (let i = 0; i < points.length; i++) {
			for (let j = i + 1; j < points.length; j++) {
				const a = points[i]!;
				const b = points[j]!;
				const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
				expect(d).toBeGreaterThanOrEqual(spacing - 1e-9);
			}
		}
	});

	it('keeps every point inside the world extent', async () => {
		const world = await generate('bounds', 200);
		const graph = world.graphs.require(GRAPH_CONTROL_POINTS);
		const e = world.metadata.extent;
		graph.forEachNode((_id, attributes) => {
			expect(attributes.x).toBeGreaterThanOrEqual(e.minX);
			expect(attributes.x).toBeLessThanOrEqual(e.maxX);
			expect(attributes.y).toBeGreaterThanOrEqual(e.minY);
			expect(attributes.y).toBeLessThanOrEqual(e.maxY);
		});
	});
});
