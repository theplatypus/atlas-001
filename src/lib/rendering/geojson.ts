import type { World } from '$world/model/types.js';
import {
	GRAPH_COASTLINE,
	GRAPH_CONTOURS,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS,
	GRAPH_RIVERS
} from '$world/model/types.js';
import type { LandmassAttributes } from '$world/generation/steps/coastline.js';
import type { ContourAttributes } from '$world/generation/steps/contours.js';
import type { RegionAttributes } from '$world/generation/steps/regions.js';
import type { ControlPointAttributes } from '$world/generation/steps/controlPoints.js';
import type { RiverEdgeAttributes, RiverNodeAttributes } from '$world/generation/steps/rivers.js';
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
				maxElevation: attributes.elevation?.max ?? null,
				// Undefined until the climate and biome stages have run.
				biome: attributes.biome ?? null,
				temperatureMean: attributes.temperatureMean ?? null,
				moistureMean: attributes.moistureMean ?? null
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

/**
 * River segments as lines.
 *
 * One feature per DAG edge, keyed by the edge id, so a click on the map maps
 * straight back to an edge in the graph.
 */
export function riversToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_RIVERS);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachEdge((edgeId, rawAttributes, source, target) => {
		const attributes = rawAttributes as unknown as RiverEdgeAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (!geometry) return;
		features.push({
			type: 'Feature',
			id: edgeId,
			geometry,
			properties: {
				edgeId,
				source,
				target,
				order: attributes.order,
				accumulation: attributes.accumulation,
				length: attributes.length,
				slope: attributes.slope
			}
		});
	});
	return { type: 'FeatureCollection', features };
}

/** River nodes: headwaters, confluences and outlets. */
export function riverNodesToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_RIVERS);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachNode((nodeId, rawAttributes) => {
		const attributes = rawAttributes as unknown as RiverNodeAttributes;
		features.push({
			type: 'Feature',
			id: nodeId,
			geometry: { type: 'Point', coordinates: [attributes.x, attributes.y] },
			properties: {
				nodeId,
				kind: attributes.kind,
				order: attributes.order,
				accumulation: attributes.accumulation,
				elevation: attributes.elevation
			}
		});
	});
	return { type: 'FeatureCollection', features };
}

/**
 * Shorelines, one feature per landmass, and the land itself as polygons.
 *
 * Both in one collection, told apart by `part`, so a fill and a line layer can
 * share one source. The fill is what a future export or hit test reads; the
 * line is what is drawn, because it leaves out the stretches where land was
 * only closed along the edge of the world.
 */
export function coastlineToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_COASTLINE);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachNode((landmassId, raw) => {
		const attributes = raw as unknown as LandmassAttributes;
		const land = world.geometries.get(attributes.geometryId);
		const shore = world.geometries.get(attributes.shoreGeometryId);
		const properties = { landmassId, area: attributes.area, lakes: attributes.lakes };
		if (land) {
			features.push({
				type: 'Feature',
				id: `${landmassId}/land`,
				geometry: land,
				properties: { ...properties, part: 'land' }
			});
		}
		if (shore) {
			features.push({
				type: 'Feature',
				id: `${landmassId}/shore`,
				geometry: shore,
				properties: { ...properties, part: 'shore' }
			});
		}
	});
	return { type: 'FeatureCollection', features };
}

/** Contour lines, one feature per level, carrying the level and whether it is an index line. */
export function contoursToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_CONTOURS);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachNode((contourId, raw) => {
		const attributes = raw as unknown as ContourAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (!geometry) return;
		features.push({
			type: 'Feature',
			id: contourId,
			geometry,
			properties: {
				contourId,
				level: attributes.level,
				kind: attributes.kind,
				index: attributes.index
			}
		});
	});
	return { type: 'FeatureCollection', features };
}
