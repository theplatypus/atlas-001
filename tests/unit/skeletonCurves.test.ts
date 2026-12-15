import Graph from 'graphology';
import { describe, expect, it } from 'vitest';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';

/** One valley of three anchors, from its head `a` down to its mouth `c`. */
function valleyGraph(): Graph {
	const graph = new Graph({ type: 'directed' });
	graph.setAttribute('spacingKm', 4.5);
	graph.addNode('a', { x: 2, y: 2, z: 900, area: 10, order: 1 });
	graph.addNode('b', { x: 1, y: 1, z: 500, area: 40, order: 1 });
	graph.addNode('c', { x: 0, y: 0, z: 100, area: 90, order: 1 });
	graph.addEdge('a', 'b', { valleyId: 'v1' });
	graph.addEdge('b', 'c', { valleyId: 'v1' });
	return graph;
}

describe('the skeleton curves', () => {
	it('come out the same each time they are read from the same graphs', () => {
		const graph = valleyGraph();
		const first = skeletonCurves(graph);
		const second = skeletonCurves(graph);
		expect(Array.from(second.valleys.x)).toEqual([0, 1, 2]);
		expect(second).toEqual(first);
	});

	it('are each caller’s own copy, free to change or send to a worker', () => {
		const graph = valleyGraph();
		const first = skeletonCurves(graph);
		first.valleys.x[0] = 99;
		first.valleys.area[0] = -1;
		const second = skeletonCurves(graph);
		expect(second.valleys.x[0]).toBe(0);
		expect(second.valleys.area[0]).toBe(90);
		expect(second.valleys.x.buffer).not.toBe(first.valleys.x.buffer);
	});

	it('follow the graph when it changes', () => {
		const graph = valleyGraph();
		expect(skeletonCurves(graph).valleys.x[0]).toBe(0);
		graph.mergeNodeAttributes('c', { x: 0.5 });
		expect(skeletonCurves(graph).valleys.x[0]).toBe(0.5);
		graph.dropNode('a');
		expect(Array.from(skeletonCurves(graph).valleys.x)).toEqual([0.5, 1]);
	});
});
