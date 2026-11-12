import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit, setStepParameter } from '../../src/lib/world/model/world.js';
import { runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import { ARTIFACT_RIVERS, GRAPH_RIVERS } from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { LineStringGeometry } from '../../src/lib/world/geometry/geometry.js';
import { validateRiverDag } from '../../src/lib/world/graph/riverDag.js';

async function world(): Promise<World> {
	const w = createWorld({ seed: 'river-edits' });
	await runStale(w);
	return w;
}

/** A confluence: a node with at least two reaches flowing in and one out. */
function junction(w: World): string {
	const graph = w.graphs.get(GRAPH_RIVERS)!;
	return graph.findNode((id) => graph.inDegree(id) >= 2 && graph.outDegree(id) === 1)!;
}

function ends(w: World, nodeId: string) {
	const graph = w.graphs.get(GRAPH_RIVERS)!;
	return graph.mapEdges(nodeId, (_edge, a, source) => {
		const line = (w.geometries.get(a.geometryId as string) as LineStringGeometry).coordinates;
		const near = source === nodeId ? line[0]! : line[line.length - 1]!;
		const far = source === nodeId ? line[line.length - 1]! : line[0]!;
		return { near, far, length: a.length as number };
	});
}

describe('moving a river node', () => {
	it('moves the node and bends every reach that meets it to follow', async () => {
		const w = await world();
		const id = junction(w);
		const graph = w.graphs.get(GRAPH_RIVERS)!;
		const before = ends(w, id);
		const x = (graph.getNodeAttribute(id, 'x') as number) + 0.6;
		const y = (graph.getNodeAttribute(id, 'y') as number) - 0.4;
		recordEdit(w, { kind: 'moveRiverNode', target: ARTIFACT_RIVERS, nodeId: id, x, y });

		expect(graph.getNodeAttribute(id, 'x')).toBeCloseTo(x, 9);
		expect(graph.getNodeAttribute(id, 'y')).toBeCloseTo(y, 9);
		const after = ends(w, id);
		expect(after.length).toBeGreaterThanOrEqual(3);
		after.forEach((reach, i) => {
			// Every reach now meets the node where it is...
			expect(Math.hypot(reach.near[0] - x, reach.near[1] - y)).toBeLessThan(1e-5);
			// ...and still meets the node at its other end where that one is.
			expect(reach.far).toEqual(before[i]!.far);
			expect(reach.length).not.toBeCloseTo(before[i]!.length, 6);
		});
		expect(validateRiverDag(graph).valid).toBe(true);
	});

	it('survives the rivers being regenerated', async () => {
		const w = await world();
		const id = junction(w);
		const graph = w.graphs.get(GRAPH_RIVERS)!;
		const x = (graph.getNodeAttribute(id, 'x') as number) + 0.5;
		const y = graph.getNodeAttribute(id, 'y') as number;
		recordEdit(w, { kind: 'moveRiverNode', target: ARTIFACT_RIVERS, nodeId: id, x, y });
		await runStep(w, 'rivers');
		expect(w.graphs.get(GRAPH_RIVERS)!.getNodeAttribute(id, 'x')).toBeCloseTo(x, 9);
	});

	it('does nothing, harmlessly, once the node no longer exists', async () => {
		const w = await world();
		const id = junction(w);
		recordEdit(w, { kind: 'moveRiverNode', target: ARTIFACT_RIVERS, nodeId: id, x: 0, y: 20 });
		// A much sparser network: that confluence is very likely gone.
		setStepParameter(w, 'rivers', 'minCatchment', 40);
		await runStale(w);
		const graph = w.graphs.get(GRAPH_RIVERS)!;
		if (graph.hasNode(id)) expect(graph.getNodeAttribute(id, 'x')).toBeCloseTo(0, 9);
		expect(validateRiverDag(graph).valid).toBe(true);
	});
});
