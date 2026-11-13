import type Graph from 'graphology';

/**
 * River network invariants.
 *
 * A river network is a directed acyclic graph of in-trees: water flows one way,
 * every node has at most one outflow, and every path ends at a mouth. These are
 * cheap to check and catch routing mistakes that would otherwise show up much
 * later as impossible geography.
 */
export interface RiverDagReport {
	valid: boolean;
	errors: string[];
	nodeCount: number;
	edgeCount: number;
	sources: number;
	junctions: number;
	mouths: number;
	/** Rivers that dry up on land. */
	sinks: number;
	deltas: number;
	maxOrder: number;
}

export function validateRiverDag(graph: Graph): RiverDagReport {
	const errors: string[] = [];
	if (graph.type !== 'directed') errors.push(`river graph must be directed, got "${graph.type}"`);

	let sources = 0;
	let junctions = 0;
	let mouths = 0;
	let sinks = 0;
	let deltas = 0;
	let maxOrder = 0;

	graph.forEachNode((nodeId, attributes) => {
		const kind = attributes.kind as string;
		if (kind === 'source') sources += 1;
		else if (kind === 'junction') junctions += 1;
		else if (kind === 'mouth') mouths += 1;
		else if (kind === 'sink') sinks += 1;
		else if (kind === 'delta') deltas += 1;
		else errors.push(`node ${nodeId} has unknown kind "${kind}"`);

		const out = graph.outDegree(nodeId);
		const terminal = kind === 'mouth' || kind === 'sink';
		// D8 gives every cell a single downstream neighbour, so only a delta,
		// which the river stage builds on purpose, may fork.
		if (kind === 'delta') {
			if (out < 2) errors.push(`delta ${nodeId} has ${out} outflows, expected at least 2`);
		} else if (out > 1) errors.push(`node ${nodeId} has ${out} outflows, expected at most 1`);
		if (terminal && out !== 0) errors.push(`${kind} ${nodeId} must not flow onwards`);
		if (!terminal && out === 0) errors.push(`node ${nodeId} is a dead end but not a mouth`);
		if (kind === 'source' && graph.inDegree(nodeId) !== 0) {
			errors.push(`source ${nodeId} has upstream inflow`);
		}
		if (kind === 'junction' && graph.inDegree(nodeId) < 2) {
			errors.push(`junction ${nodeId} has ${graph.inDegree(nodeId)} inflows, expected at least 2`);
		}
	});

	graph.forEachEdge((edgeId, attributes, source, target) => {
		if (!graph.hasNode(source)) errors.push(`edge ${edgeId} references missing node ${source}`);
		if (!graph.hasNode(target)) errors.push(`edge ${edgeId} references missing node ${target}`);
		if (source === target) errors.push(`edge ${edgeId} is a self loop`);
		const order = attributes.order as number | undefined;
		if (order !== undefined && order > maxOrder) maxOrder = order;
	});

	for (const cycle of findCycles(graph)) {
		errors.push(`river graph contains a cycle: ${cycle.join(' -> ')}`);
	}
	for (const stranded of findNodesWithoutMouth(graph)) {
		errors.push(`node ${stranded} never reaches a mouth`);
	}

	return {
		valid: errors.length === 0,
		errors,
		nodeCount: graph.order,
		edgeCount: graph.size,
		sources,
		junctions,
		mouths,
		sinks,
		deltas,
		maxOrder
	};
}

/** Iterative three-colour DFS; returns at most a handful of example cycles. */
function findCycles(graph: Graph, limit = 3): string[][] {
	const WHITE = 0;
	const GREY = 1;
	const BLACK = 2;
	const colour = new Map<string, number>();
	graph.forEachNode((nodeId) => colour.set(nodeId, WHITE));
	const cycles: string[][] = [];

	for (const start of graph.nodes()) {
		if (colour.get(start) !== WHITE) continue;
		const stack: { node: string; neighbours: string[]; index: number }[] = [
			{ node: start, neighbours: graph.outNeighbors(start), index: 0 }
		];
		colour.set(start, GREY);
		const path = [start];

		while (stack.length > 0) {
			const frame = stack[stack.length - 1]!;
			if (frame.index >= frame.neighbours.length) {
				colour.set(frame.node, BLACK);
				stack.pop();
				path.pop();
				continue;
			}
			const next = frame.neighbours[frame.index++]!;
			const state = colour.get(next);
			if (state === GREY) {
				const from = path.indexOf(next);
				cycles.push([...path.slice(from >= 0 ? from : 0), next]);
				if (cycles.length >= limit) return cycles;
			} else if (state === WHITE) {
				colour.set(next, GREY);
				path.push(next);
				stack.push({ node: next, neighbours: graph.outNeighbors(next), index: 0 });
			}
		}
	}
	return cycles;
}

/** Nodes from which no mouth or sink is reachable, following the flow direction. */
function findNodesWithoutMouth(graph: Graph, limit = 5): string[] {
	const reaches = new Map<string, boolean>();

	const resolve = (start: string): boolean => {
		const chain: string[] = [];
		let current = start;
		for (;;) {
			const known = reaches.get(current);
			if (known !== undefined) {
				for (const node of chain) reaches.set(node, known);
				return known;
			}
			const kind = graph.getNodeAttribute(current, 'kind');
			if (kind === 'mouth' || kind === 'sink') {
				reaches.set(current, true);
				for (const node of chain) reaches.set(node, true);
				return true;
			}
			const next = graph.outNeighbors(current)[0];
			if (next === undefined) {
				reaches.set(current, false);
				for (const node of chain) reaches.set(node, false);
				return false;
			}
			if (chain.includes(current)) {
				// A cycle; findCycles reports it separately.
				for (const node of chain) reaches.set(node, false);
				return false;
			}
			chain.push(current);
			current = next;
		}
	};

	const stranded: string[] = [];
	for (const nodeId of graph.nodes()) {
		if (!resolve(nodeId)) {
			stranded.push(nodeId);
			if (stranded.length >= limit) break;
		}
	}
	return stranded;
}

/**
 * Strahler stream order.
 *
 * A headwater is order 1. Where two streams of equal order meet the order goes
 * up by one; where unequal, the larger wins. It is the standard way to say how
 * important a river is without reference to its discharge.
 */
export function computeStrahlerOrders(graph: Graph): Map<string, number> {
	const orders = new Map<string, number>();
	const pending = new Map<string, number>();
	const queue: string[] = [];

	graph.forEachNode((nodeId) => {
		const inDegree = graph.inDegree(nodeId);
		pending.set(nodeId, inDegree);
		if (inDegree === 0) {
			orders.set(nodeId, 1);
			queue.push(nodeId);
		}
	});

	// Kahn's algorithm: a node's order is known once every inflow is resolved.
	while (queue.length > 0) {
		const nodeId = queue.shift()!;
		for (const target of graph.outNeighbors(nodeId)) {
			const remaining = pending.get(target)! - 1;
			pending.set(target, remaining);
			if (remaining > 0) continue;

			const inbound = graph.inNeighbors(target).map((source) => orders.get(source) ?? 1);
			const max = Math.max(...inbound);
			const sameAsMax = inbound.filter((order) => order === max).length;
			orders.set(target, sameAsMax >= 2 ? max + 1 : max);
			queue.push(target);
		}
	}

	// Anything left unresolved sits on a cycle; validation reports that.
	graph.forEachNode((nodeId) => {
		if (!orders.has(nodeId)) orders.set(nodeId, 1);
	});
	return orders;
}
