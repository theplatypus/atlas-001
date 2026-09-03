import { describe, expect, it } from 'vitest';
import Graph from 'graphology';
import { computeStrahlerOrders, validateRiverDag } from '../../src/lib/world/graph/riverDag.js';

/** Builds a small hand-written network so the checks are testable in isolation. */
function network(): Graph {
	const graph = new Graph({ type: 'directed' });
	graph.addNode('a', { kind: 'source' });
	graph.addNode('b', { kind: 'source' });
	graph.addNode('j', { kind: 'junction' });
	graph.addNode('m', { kind: 'mouth' });
	graph.addDirectedEdgeWithKey('a-j', 'a', 'j', {});
	graph.addDirectedEdgeWithKey('b-j', 'b', 'j', {});
	graph.addDirectedEdgeWithKey('j-m', 'j', 'm', {});
	return graph;
}

describe('river DAG validation', () => {
	it('accepts a well-formed network', () => {
		const report = validateRiverDag(network());
		expect(report.valid).toBe(true);
		expect(report.errors).toEqual([]);
		expect(report.sources).toBe(2);
		expect(report.junctions).toBe(1);
		expect(report.mouths).toBe(1);
	});

	it('rejects an undirected graph', () => {
		const graph = new Graph({ type: 'undirected' });
		graph.addNode('a', { kind: 'mouth' });
		expect(validateRiverDag(graph).errors.join(' ')).toMatch(/must be directed/);
	});

	it('rejects a cycle', () => {
		const graph = new Graph({ type: 'directed' });
		graph.addNode('a', { kind: 'junction' });
		graph.addNode('b', { kind: 'junction' });
		graph.addNode('c', { kind: 'junction' });
		graph.addDirectedEdgeWithKey('a-b', 'a', 'b', {});
		graph.addDirectedEdgeWithKey('b-c', 'b', 'c', {});
		graph.addDirectedEdgeWithKey('c-a', 'c', 'a', {});
		const report = validateRiverDag(graph);
		expect(report.valid).toBe(false);
		expect(report.errors.join(' ')).toMatch(/cycle/);
	});

	it('rejects a node that forks downstream', () => {
		const graph = network();
		graph.addNode('m2', { kind: 'mouth' });
		graph.addDirectedEdgeWithKey('j-m2', 'j', 'm2', {});
		expect(validateRiverDag(graph).errors.join(' ')).toMatch(/2 outflows/);
	});

	it('rejects water that never reaches a mouth', () => {
		const graph = new Graph({ type: 'directed' });
		graph.addNode('a', { kind: 'source' });
		graph.addNode('b', { kind: 'junction' });
		graph.addDirectedEdgeWithKey('a-b', 'a', 'b', {});
		const report = validateRiverDag(graph);
		expect(report.valid).toBe(false);
		// 'b' is a dead end that is not a mouth, so nothing above it drains.
		expect(report.errors.join(' ')).toMatch(/dead end|never reaches a mouth/);
	});

	it('rejects a junction with a single inflow', () => {
		const graph = new Graph({ type: 'directed' });
		graph.addNode('a', { kind: 'source' });
		graph.addNode('j', { kind: 'junction' });
		graph.addNode('m', { kind: 'mouth' });
		graph.addDirectedEdgeWithKey('a-j', 'a', 'j', {});
		graph.addDirectedEdgeWithKey('j-m', 'j', 'm', {});
		expect(validateRiverDag(graph).errors.join(' ')).toMatch(/1 inflows/);
	});
});

describe('Strahler order', () => {
	it('starts headwaters at 1', () => {
		const orders = computeStrahlerOrders(network());
		expect(orders.get('a')).toBe(1);
		expect(orders.get('b')).toBe(1);
	});

	it('increments where two equal streams meet', () => {
		const orders = computeStrahlerOrders(network());
		expect(orders.get('j')).toBe(2);
		expect(orders.get('m')).toBe(2);
	});

	it('keeps the larger order where unequal streams meet', () => {
		// A third order-1 stream joining an order-2 river leaves it order 2.
		const graph = network();
		graph.addNode('c', { kind: 'source' });
		graph.addNode('j2', { kind: 'junction' });
		graph.dropEdge('j-m');
		graph.addDirectedEdgeWithKey('j-j2', 'j', 'j2', {});
		graph.addDirectedEdgeWithKey('c-j2', 'c', 'j2', {});
		graph.addDirectedEdgeWithKey('j2-m', 'j2', 'm', {});
		const orders = computeStrahlerOrders(graph);
		expect(orders.get('j')).toBe(2);
		expect(orders.get('j2')).toBe(2);
	});

	it('increments again where two order-2 rivers meet', () => {
		const graph = new Graph({ type: 'directed' });
		for (const id of ['a', 'b', 'c', 'd']) graph.addNode(id, { kind: 'source' });
		graph.addNode('j1', { kind: 'junction' });
		graph.addNode('j2', { kind: 'junction' });
		graph.addNode('j3', { kind: 'junction' });
		graph.addNode('m', { kind: 'mouth' });
		graph.addDirectedEdgeWithKey('a-j1', 'a', 'j1', {});
		graph.addDirectedEdgeWithKey('b-j1', 'b', 'j1', {});
		graph.addDirectedEdgeWithKey('c-j2', 'c', 'j2', {});
		graph.addDirectedEdgeWithKey('d-j2', 'd', 'j2', {});
		graph.addDirectedEdgeWithKey('j1-j3', 'j1', 'j3', {});
		graph.addDirectedEdgeWithKey('j2-j3', 'j2', 'j3', {});
		graph.addDirectedEdgeWithKey('j3-m', 'j3', 'm', {});
		const orders = computeStrahlerOrders(graph);
		expect(orders.get('j1')).toBe(2);
		expect(orders.get('j2')).toBe(2);
		expect(orders.get('j3')).toBe(3);
	});
});
