import Graph from 'graphology';
import type { World } from '../model/types.js';
import { ScalarField } from '../fields/scalarField.js';
import type { WorldPatch } from './patch.js';

/** The single place where a WorldPatch becomes mutation. */
export function applyPatch(world: World, patch: WorldPatch): void {
	for (const change of patch.graphChanges ?? []) {
		switch (change.kind) {
			case 'replaceGraph': {
				if (change.graph instanceof Graph) {
					world.graphs.set(change.graphId, change.graph);
					break;
				}
				const graph = new Graph({ type: change.graph.options?.type ?? 'undirected' });
				graph.import(change.graph);
				world.graphs.set(change.graphId, graph);
				break;
			}
			case 'removeGraph':
				world.graphs.delete(change.graphId);
				break;
			case 'setNodeAttributes': {
				const graph = world.graphs.require(change.graphId);
				graph.mergeNodeAttributes(change.nodeId, change.attributes);
				break;
			}
			case 'addNode': {
				const graph = world.graphs.require(change.graphId);
				graph.mergeNode(change.nodeId, change.attributes);
				break;
			}
			case 'removeNode': {
				const graph = world.graphs.require(change.graphId);
				if (graph.hasNode(change.nodeId)) graph.dropNode(change.nodeId);
				break;
			}
		}
	}

	for (const change of patch.geometryChanges ?? []) {
		switch (change.kind) {
			case 'setGeometry':
				world.geometries.set(change.geometryId, change.geometry);
				break;
			case 'removeGeometry':
				world.geometries.delete(change.geometryId);
				break;
			case 'removeGeometryPrefix':
				world.geometries.deleteWithPrefix(change.prefix);
				break;
		}
	}

	for (const change of patch.fieldChanges ?? []) {
		switch (change.kind) {
			case 'setField':
				world.fields.set(
					change.fieldId,
					new ScalarField({
						width: change.width,
						height: change.height,
						extent: change.extent,
						data: change.data
					})
				);
				break;
			case 'removeField':
				world.fields.delete(change.fieldId);
				break;
		}
	}
}
