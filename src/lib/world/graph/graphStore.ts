import Graph from 'graphology';
import type { SerializedGraph } from 'graphology-types';
import type { GraphId } from '../model/ids.js';

/**
 * Relational world structures.
 *
 * Graph nodes/edges reference geometry and field ids; they never embed bulk
 * geometric or raster data.
 */
export class GraphStore {
	readonly #graphs = new Map<GraphId, Graph>();

	has(id: GraphId): boolean {
		return this.#graphs.has(id);
	}

	get(id: GraphId): Graph | undefined {
		return this.#graphs.get(id);
	}

	/** Throwing accessor for call sites that already checked the pipeline state. */
	require(id: GraphId): Graph {
		const g = this.#graphs.get(id);
		if (!g) throw new Error(`Graph not found: ${id}`);
		return g;
	}

	set(id: GraphId, graph: Graph): void {
		this.#graphs.set(id, graph);
	}

	delete(id: GraphId): boolean {
		return this.#graphs.delete(id);
	}

	ids(): GraphId[] {
		return [...this.#graphs.keys()].sort();
	}

	clear(): void {
		this.#graphs.clear();
	}

	export(): Record<GraphId, SerializedGraph> {
		const out: Record<GraphId, SerializedGraph> = {};
		for (const id of this.ids()) out[id] = this.require(id).export();
		return out;
	}

	static import(data: Record<GraphId, SerializedGraph>): GraphStore {
		const store = new GraphStore();
		for (const [id, serialized] of Object.entries(data)) {
			const graph = new Graph({ type: serialized.options?.type ?? 'undirected' });
			graph.import(serialized);
			store.set(id, graph);
		}
		return store;
	}
}

export { Graph };
