import type { Attributes, SerializedEdge, SerializedGraph, SerializedNode } from 'graphology-types';
import { FieldStore, ScalarField } from '../fields/fieldStore.js';
import type { GridSpec } from '../fields/grid.js';
import { GeometryStore } from '../geometry/geometryStore.js';
import type { Geometry } from '../geometry/geometry.js';
import { GraphStore } from '../graph/graphStore.js';
import type { Graph } from '../graph/graphStore.js';
import type { GeometryId, GraphId } from '../model/ids.js';
import type { World, WorldExtent } from '../model/types.js';
import { parseExact, stringifyExact } from './container.js';
import { decodeGeometries, encodeGeometries } from './geometryCodec.js';

/**
 * A piece of a world, to send to another thread. Copying a whole planet at
 * once would hold the page up for some 300 ms; a piece takes a few.
 */
export type WorldPart =
	| ({ kind: 'head' } & Pick<World, 'metadata' | 'pipeline' | 'edits'>)
	| {
			kind: 'field';
			id: string;
			width: number;
			height: number;
			extent: WorldExtent;
			grid: GridSpec;
			values: ArrayBuffer;
	  }
	/** JSON: a graph without its nodes and edges, then some of them at a time. */
	| { kind: 'graph' | 'nodes' | 'edges'; id: GraphId; text: string }
	| { kind: 'geometries'; bytes: Uint8Array<ArrayBuffer> };

const ELEMENTS_PER_PART = 1000;

/**
 * Every part of a world, one at a time. Each is a copy, except the head, which
 * is copied when it is sent. The world must not change until the last is taken:
 * the parts would be of two different worlds.
 */
export function* partsOf(world: World): Generator<WorldPart, void> {
	const { metadata, pipeline, edits } = world;
	yield { kind: 'head', metadata, pipeline, edits };
	for (const id of world.fields.ids()) {
		const { width, height, extent, grid, data } = world.fields.require(id);
		const values = new Float32Array(data).buffer;
		yield { kind: 'field', id, width, height, extent, grid: grid.spec, values };
	}
	for (const id of world.graphs.ids()) {
		const graph = world.graphs.require(id);
		const { type, multi, allowSelfLoops } = graph;
		const empty = { attributes: graph.getAttributes(), options: { type, multi, allowSelfLoops } };
		yield { kind: 'graph', id, text: stringifyExact(empty) };
		for (const keys of slices(graph.nodes())) {
			yield { kind: 'nodes', id, text: stringifyExact(keys.map((k) => nodeOf(graph, k))) };
		}
		for (const keys of slices(graph.edges())) {
			yield { kind: 'edges', id, text: stringifyExact(keys.map((k) => edgeOf(graph, k))) };
		}
	}
	for (const ids of slices(world.geometries.ids())) {
		const some: Record<GeometryId, Geometry> = {};
		for (const id of ids) some[id] = world.geometries.require(id);
		yield { kind: 'geometries', bytes: encodeGeometries(some) };
	}
}

// One node and one edge as `Graph.export` writes them: it only does them all.

function nodeOf(graph: Graph, key: string): SerializedNode {
	return { key, ...attributesIn(graph.getNodeAttributes(key)) };
}

function edgeOf(graph: Graph, key: string): SerializedEdge {
	return {
		key,
		source: graph.source(key),
		target: graph.target(key),
		...attributesIn(graph.getEdgeAttributes(key)),
		...(graph.type === 'mixed' && graph.isUndirected(key) ? { undirected: true } : {})
	};
}

function attributesIn(attributes: Attributes): { attributes?: Attributes } {
	for (const _ in attributes) return { attributes };
	return {};
}

function* slices<T>(all: T[]): Generator<T[], void> {
	for (let i = 0; i < all.length; i += ELEMENTS_PER_PART) yield all.slice(i, i + ELEMENTS_PER_PART);
}

/** What of a part can be handed over instead of copied. */
export function transferable(part: WorldPart): Transferable[] {
	if (part.kind === 'field') return [part.values];
	return part.kind === 'geometries' ? [part.bytes.buffer] : [];
}

/** Puts the parts of a world together again. */
export class WorldAssembler {
	#head: Extract<WorldPart, { kind: 'head' }> | null = null;
	readonly #fields = new FieldStore();
	readonly #graphs: Record<GraphId, SerializedGraph> = {};
	readonly #geometries = new GeometryStore();

	add(part: WorldPart): void {
		switch (part.kind) {
			case 'head':
				this.#head = part;
				break;
			case 'field': {
				const { id, width, height, extent, grid } = part;
				const data = new Float32Array(part.values);
				this.#fields.set(id, new ScalarField({ width, height, extent, grid, data }));
				break;
			}
			case 'graph': {
				const empty = parseExact(part.text) as Omit<SerializedGraph, 'nodes' | 'edges'>;
				this.#graphs[part.id] = { ...empty, nodes: [], edges: [] };
				break;
			}
			case 'nodes':
			case 'edges': {
				const into: unknown[] = this.#graphs[part.id]![part.kind];
				for (const element of parseExact(part.text) as unknown[]) into.push(element);
				break;
			}
			case 'geometries':
				for (const [id, geometry] of Object.entries(decodeGeometries(part.bytes))) {
					this.#geometries.set(id, geometry);
				}
		}
	}

	finish(): World {
		if (!this.#head) throw new Error('The world has no head');
		const { metadata, pipeline, edits } = this.#head;
		return {
			metadata,
			pipeline,
			edits,
			fields: this.#fields,
			graphs: GraphStore.import(this.#graphs),
			geometries: this.#geometries
		};
	}
}
