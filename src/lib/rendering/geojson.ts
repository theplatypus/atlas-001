import type { World } from '$world/model/types.js';
import {
	GRAPH_BIOME_MAP,
	GRAPH_COASTLINE,
	GRAPH_CONTOURS,
	GRAPH_RELIEF,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS,
	GRAPH_RIVERS
} from '$world/model/types.js';
import type { CoastlineNodeAttributes } from '$world/generation/steps/coastline.js';
import type { ContourAttributes } from '$world/generation/steps/contours.js';
import { RELIEF_LEVELS } from '$world/generation/steps/relief.js';
import type { ReliefAttributes } from '$world/generation/steps/relief.js';
import { ELEVATION_RAMP, sampleRamp } from './fieldImage.js';
import type { BiomeShapeAttributes } from '$world/generation/steps/biomeMap.js';
import { biomeById } from '$world/biome/biomes.js';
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
 * Land and water as polygons, and the shoreline between them as lines.
 *
 * All in one collection, told apart by `part` ('land', 'water', 'shore'), so
 * fill and line layers can share one source. The shore is what is stroked,
 * because it leaves out the stretches where a body was only closed along the
 * edge of the world.
 */
export function coastlineToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_COASTLINE);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachNode((bodyId, raw) => {
		const attributes = raw as unknown as CoastlineNodeAttributes;
		const properties = { bodyId, area: attributes.area, holes: attributes.holes };
		const body = world.geometries.get(attributes.geometryId);
		if (body) {
			features.push({
				type: 'Feature',
				id: `${bodyId}/${attributes.kind}`,
				geometry: body,
				properties: { ...properties, part: attributes.kind }
			});
		}
		const shore = attributes.shoreGeometryId
			? world.geometries.get(attributes.shoreGeometryId)
			: undefined;
		if (shore) {
			features.push({
				type: 'Feature',
				id: `${bodyId}/shore`,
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

function hex([r, g, b]: [number, number, number]): string {
	return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Colour of the band starting at `level`: the elevation ramp at the middle of
 * the band, so the tint matches the raster it replaces band for band.
 */
export function reliefBandColor(level: number): string {
	const levels = [...RELIEF_LEVELS, 0].sort((a, b) => a - b);
	const next = levels.find((l) => l > level);
	const middle = next === undefined ? level + 500 : (level + next) / 2;
	return hex(sampleRamp(ELEVATION_RAMP, middle));
}

/**
 * Banded relief: a base under everything, then the ground above each level.
 *
 * Each feature carries its level - for `fill-sort-key`, so higher ground draws
 * over lower - and its colour. Sea level is not here: it is the land polygon
 * of the coastline, drawn between the sea bands and the land bands, so the
 * relief meets the sea exactly where the coastline says.
 */
export function reliefToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_RELIEF);
	if (!graph) return emptyCollection();
	const { minX, minY, maxX, maxY } = world.metadata.extent;
	const lowest = RELIEF_LEVELS[0]!;
	const features: Feature[] = [
		{
			type: 'Feature',
			id: 'relief/base',
			geometry: {
				type: 'Polygon',
				coordinates: [
					[
						[minX, minY],
						[maxX, minY],
						[maxX, maxY],
						[minX, maxY],
						[minX, minY]
					]
				]
			},
			properties: {
				level: lowest - 1000,
				kind: 'depth',
				color: hex(sampleRamp(ELEVATION_RAMP, lowest - 1000))
			}
		}
	];
	graph.forEachNode((reliefId, raw) => {
		const attributes = raw as unknown as ReliefAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (!geometry) return;
		features.push({
			type: 'Feature',
			id: reliefId,
			geometry,
			properties: {
				level: attributes.level,
				kind: attributes.level < 0 ? 'depth' : 'elevation',
				color: reliefBandColor(attributes.level)
			}
		});
	});
	return { type: 'FeatureCollection', features };
}

/** Colour of a biome, as the map draws it. */
export function biomeColor(id: Parameters<typeof biomeById>[0]): string {
	return hex(biomeById(id).color);
}

/** Biome shapes, one feature per biome, carrying its colour and whether it is land or sea ice. */
export function biomeMapToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_BIOME_MAP);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachNode((shapeId, raw) => {
		const attributes = raw as unknown as BiomeShapeAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (!geometry) return;
		features.push({
			type: 'Feature',
			id: shapeId,
			geometry,
			properties: {
				biome: attributes.biome,
				kind: attributes.kind,
				color: biomeColor(attributes.biome)
			}
		});
	});
	return { type: 'FeatureCollection', features };
}
