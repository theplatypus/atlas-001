import type { World } from '$world/model/types.js';
import { GRAPH_CONTROL_POINTS, GRAPH_REGIONS } from '$world/model/types.js';
import type { RegionAttributes } from '$world/generation/steps/regions.js';
import type { ControlPointAttributes } from '$world/generation/steps/controlPoints.js';
import type { Geometry } from '$world/geometry/geometry.js';
import { hashString } from '$world/generation/rng.js';

/**
 * Export adapters.
 *
 * Rendering never reads the stores directly: it consumes GeoJSON produced here.
 * These are the same adapters a future MVT/tile exporter would build on.
 */
export interface Feature<G = Geometry> {
	type: 'Feature';
	id: string;
	geometry: G;
	properties: Record<string, unknown>;
}

export interface FeatureCollection<G = Geometry> {
	type: 'FeatureCollection';
	features: Feature<G>[];
}

export function emptyCollection<G = Geometry>(): FeatureCollection<G> {
	return { type: 'FeatureCollection', features: [] };
}

export function geometryToGeoJSON(world: World, geometryId: string): Geometry | undefined {
	return world.geometries.get(geometryId);
}

/** Stable pseudo-category used by the debug colouring mode. */
export function debugCategory(id: string, buckets = 8): number {
	return hashString(id)[0] % buckets;
}

export function regionsToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_REGIONS);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachNode((nodeId, rawAttributes) => {
		const attributes = rawAttributes as unknown as RegionAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (!geometry) return;
		features.push({
			type: 'Feature',
			id: nodeId,
			geometry,
			properties: {
				regionId: nodeId,
				sourceControlPointId: attributes.sourceControlPointId,
				area: attributes.area,
				neighbors: graph.degree(nodeId),
				debugCategory: debugCategory(nodeId),
				// Undefined until the land mask / height stages have run.
				land: attributes.land ?? null,
				landOverridden: attributes.landOverridden === true,
				meanElevation: attributes.elevation?.mean ?? null,
				maxElevation: attributes.elevation?.max ?? null
			}
		});
	});
	return { type: 'FeatureCollection', features };
}

export function controlPointsToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_CONTROL_POINTS);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachNode((nodeId, rawAttributes) => {
		const attributes = rawAttributes as unknown as ControlPointAttributes;
		features.push({
			type: 'Feature',
			id: nodeId,
			geometry: { type: 'Point', coordinates: [attributes.x, attributes.y] },
			properties: {
				pointId: nodeId,
				locked: attributes.locked === true,
				manual: attributes.manual === true,
				moved: attributes.moved === true
			}
		});
	});
	return { type: 'FeatureCollection', features };
}

/** Region adjacency drawn as straight centroid-to-centroid links. */
export function regionAdjacencyToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_REGIONS);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachEdge((edgeId, _attributes, source, target) => {
		const a = graph.getNodeAttribute(source, 'centroid') as [number, number] | undefined;
		const b = graph.getNodeAttribute(target, 'centroid') as [number, number] | undefined;
		if (!a || !b) return;
		features.push({
			type: 'Feature',
			id: edgeId,
			geometry: { type: 'LineString', coordinates: [a, b] },
			properties: { source, target }
		});
	});
	return { type: 'FeatureCollection', features };
}
