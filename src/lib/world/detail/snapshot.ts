import type { ReadonlyWorld, WorldExtent } from '../model/types.js';
import { FIELD_HEIGHT, FIELD_LAND_POTENTIAL, GRAPH_REGIONS, GRAPH_RIVERS } from '../model/types.js';
import type { Position } from '../geometry/geometry.js';
import type { RegionAttributes } from '../generation/steps/regions.js';
import type { RiverEdgeAttributes } from '../generation/steps/rivers.js';
import { landMaskStep } from '../generation/steps/landMask.js';

/** A stored field as plain data: cell-centre samples over an extent. */
export interface DetailField {
	width: number;
	height: number;
	extent: WorldExtent;
	data: Float32Array;
}

/**
 * Everything detail is computed from, as plain data.
 *
 * Plain so it can be posted to a worker and used there unchanged: no graph
 * instances, no stores. It holds nothing that is not already in the world -
 * detail adds no state, only computation.
 */
export interface DetailSnapshot {
	seed: string;
	extent: WorldExtent;
	/** The land mask's coast roughness: how strongly its detail noise bends the coast. */
	coastRoughness: number;
	height?: DetailField;
	potential?: DetailField;
	/** Each region's stored outline, its first ring. */
	regions: { id: string; ring: Position[] }[];
	/** Adjacent region pairs. */
	neighbours: [string, string][];
	/**
	 * The rivers valleys are carved along: each reach's stored line and its
	 * Strahler order. Delta distributaries are left out, so deltas stay flat.
	 */
	rivers: { points: Position[]; order: number }[];
}

const fieldOf = (world: ReadonlyWorld, id: string): DetailField | undefined => {
	const field = world.fields.get(id);
	if (!field) return undefined;
	return {
		width: field.width,
		height: field.height,
		extent: field.extent,
		data: field.data as Float32Array
	};
};

/** The world's detail inputs, as plain data. */
export function snapshotForDetail(world: ReadonlyWorld): DetailSnapshot {
	const params = { ...landMaskStep.defaultParams, ...(world.pipeline.stepParams.landMask ?? {}) };
	const regions: DetailSnapshot['regions'] = [];
	const neighbours: DetailSnapshot['neighbours'] = [];
	const graph = world.graphs.get(GRAPH_REGIONS);
	graph?.forEachNode((id, raw) => {
		const attributes = raw as unknown as RegionAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (geometry?.type === 'Polygon' && geometry.coordinates[0]) {
			regions.push({ id, ring: geometry.coordinates[0] });
		}
	});
	graph?.forEachEdge((_edge, _attributes, a, b) => {
		neighbours.push(a < b ? [a, b] : [b, a]);
	});
	const rivers: DetailSnapshot['rivers'] = [];
	world.graphs.get(GRAPH_RIVERS)?.forEachEdge((_edge, raw) => {
		const attributes = raw as unknown as RiverEdgeAttributes;
		if (attributes.distributary) return;
		const geometry = world.geometries.get(attributes.geometryId);
		if (geometry?.type === 'LineString' && geometry.coordinates.length > 1) {
			rivers.push({ points: geometry.coordinates, order: attributes.order });
		}
	});
	return {
		seed: world.metadata.seed,
		extent: world.metadata.extent,
		coastRoughness: Number(params.coastRoughness) || 0,
		height: fieldOf(world, FIELD_HEIGHT),
		potential: fieldOf(world, FIELD_LAND_POTENTIAL),
		regions,
		neighbours,
		rivers
	};
}
