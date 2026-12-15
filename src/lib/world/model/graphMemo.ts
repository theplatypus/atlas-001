import type Graph from 'graphology';

/**
 * Something worked out from a graph, kept until the graph changes.
 *
 * "Until it changes" is decided by the graph itself rather than by its
 * callers remembering to say so: graphology emits an event on every
 * mutation, and any of them drops what was kept. A cache relying on every
 * writer to invalidate it would go quietly stale the first time someone
 * forgot.
 */
export function graphMemo<T>(compute: (graph: Graph) => T): (graph: Graph) => T {
	const kept = new WeakMap<Graph, T>();
	const watched = new WeakSet<Graph>();
	return (graph) => {
		if (kept.has(graph)) return kept.get(graph)!;
		if (!watched.has(graph)) {
			watched.add(graph);
			watch(graph, () => kept.delete(graph));
		}
		const value = compute(graph);
		kept.set(graph, value);
		return value;
	};
}

const GRAPH_MUTATIONS = [
	'nodeAdded',
	'edgeAdded',
	'nodeDropped',
	'edgeDropped',
	'cleared',
	'edgesCleared',
	'attributesUpdated',
	'nodeAttributesUpdated',
	'edgeAttributesUpdated',
	'eachNodeAttributesUpdated',
	'eachEdgeAttributesUpdated'
] as const;

/** Per graph, what to forget when it changes: one set of listeners each. */
const forgetters = new WeakMap<Graph, Set<() => void>>();

function watch(graph: Graph, forget: () => void): void {
	let set = forgetters.get(graph);
	if (!set) {
		const all = (set = new Set());
		forgetters.set(graph, all);
		const onChange = (): void => {
			for (const f of all) f();
		};
		for (const event of GRAPH_MUTATIONS) graph.on(event, onChange);
	}
	set.add(forget);
}
