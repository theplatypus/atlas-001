import type Graph from 'graphology';
import type { SerializedGraph } from 'graphology-types';
import type { ArtifactId, GeometryId, GraphId } from '../model/ids.js';
import type { Geometry } from '../geometry/geometry.js';

/**
 * Generation results are expressed as declarative patches.
 *
 * Steps never touch the stores (or any UI state) directly: they describe what
 * changed, and `applyPatch` is the single place that mutates the world.
 */
export type GraphPatch =
	/** A graph given whole becomes the world's own: the step must not keep or change it. */
	| { kind: 'replaceGraph'; graphId: GraphId; graph: SerializedGraph | Graph }
	| { kind: 'removeGraph'; graphId: GraphId }
	| {
			kind: 'setNodeAttributes';
			graphId: GraphId;
			nodeId: string;
			attributes: Record<string, unknown>;
	  }
	| { kind: 'addNode'; graphId: GraphId; nodeId: string; attributes: Record<string, unknown> }
	| { kind: 'removeNode'; graphId: GraphId; nodeId: string };

export type GeometryPatch =
	| { kind: 'setGeometry'; geometryId: GeometryId; geometry: Geometry }
	| { kind: 'removeGeometry'; geometryId: GeometryId }
	| { kind: 'removeGeometryPrefix'; prefix: string };

export type FieldPatch =
	| {
			kind: 'setField';
			fieldId: string;
			width: number;
			height: number;
			extent: import('../model/types.js').WorldExtent;
			data: Float32Array;
	  }
	| { kind: 'removeField'; fieldId: string };

export interface WorldPatch {
	graphChanges?: GraphPatch[];
	geometryChanges?: GeometryPatch[];
	fieldChanges?: FieldPatch[];
	/** Extra artifacts this step invalidated beyond its declared outputs. */
	invalidates?: ArtifactId[];
	/** Free-form counters recorded in the step provenance (node counts, ...). */
	counts?: Record<string, number>;
	/** Short human-readable facts about the run, shown in the pipeline panel. */
	notes?: string[];
}

export const EMPTY_PATCH: WorldPatch = {};
