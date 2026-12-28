import type { World } from '$world/model/types.js';
import {
	GRAPH_BIOME_MAP,
	GRAPH_COASTLINE,
	GRAPH_RELIEF,
	GRAPH_CONTROL_POINTS,
	GRAPH_HOTSPOTS,
	GRAPH_HOTSPOT_TRACKS,
	GRAPH_LAKES,
	GRAPH_PLATE_BOUNDARIES,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	GRAPH_RIVERS
} from '$world/model/types.js';
import type { CoastlineNodeAttributes } from '$world/generation/steps/coastline.js';
import type { PlateAttributes } from '$world/generation/steps/plates.js';
import type { BoundaryKind, PlateBoundaryAttributes } from '$world/generation/steps/tectonics.js';
import { SUTURES_GEOMETRY_ID } from '$world/generation/steps/intraplate.js';
import type { HotspotTrackAttributes } from '$world/generation/steps/intraplate.js';
import type { HotspotAttributes } from '$world/generation/steps/hotspots.js';
import { RELIEF_LEVELS } from '$world/generation/steps/relief.js';
import type { ReliefAttributes } from '$world/generation/steps/relief.js';
import { ELEVATION_RAMP, sampleRamp } from './fieldImage.js';
import type { BiomeShapeAttributes } from '$world/generation/steps/biomeMap.js';
import { biomeById } from '$world/biome/biomes.js';
import type { RegionAttributes } from '$world/generation/steps/regions.js';
import type { ControlPointAttributes } from '$world/generation/steps/controlPoints.js';
import type { RiverEdgeAttributes, RiverNodeAttributes } from '$world/generation/steps/rivers.js';
import type { LakeAttributes } from '$world/generation/steps/water.js';
import type { LakeKind } from '$world/generation/water/computeWater.js';
import type { Geometry, Position } from '$world/geometry/geometry.js';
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
				moistureMean: attributes.moistureMean ?? null,
				// Undefined until the plates stage has run.
				plate: attributes.plate ?? null,
				plateColor: attributes.plate ? plateColor(attributes.plate) : null,
				// The biome most of the region's land is, for maps that follow
				// region borders. Null where the region has no land.
				landBiomeColor: attributes.landBiome
					? biomeColor(attributes.landBiome as Parameters<typeof biomeById>[0])
					: null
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
				discharge: attributes.discharge,
				length: attributes.length,
				slope: attributes.slope,
				intermittent: attributes.intermittent === true,
				distributary: attributes.distributary === true
			}
		});
	});
	return { type: 'FeatureCollection', features };
}

/** Lake fill colours by kind: fresh water, a saline lake, a dry salt flat. */
export const LAKE_COLORS: Record<LakeKind, string> = {
	fresh: '#3f7fb3',
	saline: '#4fa6a2',
	playa: '#e6dcc0'
};

/** Lakes as polygons, coloured by kind. */
export function lakesToGeoJSON(world: World): FeatureCollection {
	const graph = world.graphs.get(GRAPH_LAKES);
	if (!graph) return emptyCollection();
	const features: Feature[] = [];
	graph.forEachNode((lakeId, raw) => {
		const attributes = raw as unknown as LakeAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (!geometry) return;
		features.push({
			type: 'Feature',
			id: lakeId,
			geometry,
			properties: { lakeId, kind: attributes.kind, color: LAKE_COLORS[attributes.kind] }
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

/** Colours plate boundaries are drawn in, by kind. */
export const BOUNDARY_COLORS: Record<BoundaryKind, string> = {
	convergent: '#e4572e',
	divergent: '#2ec4d6',
	transform: '#f2c14e'
};

/** Distinct, muted fills for telling plates apart. */
const PLATE_PALETTE = [
	'#8a6db1',
	'#5c9e6e',
	'#c47a4f',
	'#4f86b8',
	'#b5a14a',
	'#a85d7d',
	'#4fa3a0',
	'#7f8f4e',
	'#9c6b4a',
	'#6a74b8',
	'#b07b9e',
	'#5f9bc2'
];

/** A plate's fill colour: fixed by its id, so it does not shift between runs. */
export function plateColor(plateId: string): string {
	let hash = 0;
	for (let i = 0; i < plateId.length; i++) hash = (hash * 31 + plateId.charCodeAt(i)) >>> 0;
	return PLATE_PALETTE[hash % PLATE_PALETTE.length]!;
}

/** How long a motion arrow is drawn per cm per year, in degrees of arc. */
export const ARROW_DEGREES_PER_CM = 1;

/**
 * Plate boundaries, one feature per stretch of each kind between two plates,
 * and one arrow per plate showing how it moves at its centre.
 *
 * The arrow's tip is also a handle: dragging it sets the plate's motion, so
 * its length is the speed at a fixed scale and its direction the heading.
 */
export function platesToGeoJSON(
	world: World,
	/** A motion to draw one plate's arrow with instead of its own, while it is dragged. */
	preview?: { plateId: string; speed: number; heading: number }
): FeatureCollection {
	const features: Feature[] = [];
	world.graphs.get(GRAPH_PLATE_BOUNDARIES)?.forEachNode((boundaryId, raw) => {
		const attributes = raw as unknown as PlateBoundaryAttributes;
		for (const [kind, geometryId] of Object.entries(attributes.geometryIds) as [
			BoundaryKind,
			string
		][]) {
			const geometry = world.geometries.get(geometryId);
			if (!geometry) continue;
			features.push({
				type: 'Feature',
				id: `${boundaryId}/${kind}`,
				geometry,
				properties: {
					part: 'boundary',
					boundaryId,
					plates: attributes.plates,
					kind,
					color: BOUNDARY_COLORS[kind],
					closingRate: attributes.closingRate
				}
			});
		}
	});
	world.graphs.get(GRAPH_PLATES)?.forEachNode((plateId, raw) => {
		const plate =
			preview?.plateId === plateId
				? { ...(raw as unknown as PlateAttributes), speed: preview.speed, heading: preview.heading }
				: (raw as unknown as PlateAttributes);
		const [x, y] = plate.centroid;
		const [tx, ty] = motionArrowTip(plate);
		const length = Math.hypot((tx - x) * Math.cos((y * Math.PI) / 180), ty - y) || 1;
		// Barbs a quarter of the way back from the tip, thirty degrees either side.
		const back = Math.min(0.35 * length, 3);
		const ux = ((tx - x) * Math.cos((y * Math.PI) / 180)) / length;
		const uy = (ty - y) / length;
		const barb = (turn: number): [number, number] => {
			const c = Math.cos(turn);
			const s = Math.sin(turn);
			const bx = -(ux * c - uy * s) * back;
			const by = -(ux * s + uy * c) * back;
			return [tx + bx / Math.max(Math.cos((ty * Math.PI) / 180), 0.05), ty + by];
		};
		features.push({
			type: 'Feature',
			id: `${plateId}/arrow`,
			geometry: {
				type: 'MultiLineString',
				coordinates: [
					[
						[x, y],
						[tx, ty]
					],
					[barb(Math.PI / 6), [tx, ty], barb(-Math.PI / 6)]
				]
			},
			properties: {
				part: 'arrow',
				plateId,
				speed: plate.speed,
				heading: plate.heading,
				edited: plate.motionEdited === true
			}
		});
		features.push({
			type: 'Feature',
			id: `${plateId}/tip`,
			geometry: { type: 'Point', coordinates: [tx, ty] },
			properties: { part: 'tip', plateId, edited: plate.motionEdited === true }
		});
	});
	return { type: 'FeatureCollection', features };
}

/** Colours of the intra-plate overlay: hotspots and their tracks, and sutures. */
export const INTRAPLATE_COLORS = {
	hotspot: '#ff6b35',
	track: '#ff9f5a',
	suture: '#f3dfb4'
} as const;

/**
 * Hotspots, their tracks and the sutures of the older plates: one point per
 * hotspot, one feature per track, and one feature holding every suture.
 */
export function intraplateToGeoJSON(world: World): FeatureCollection {
	const features: Feature[] = [];
	// Points from the hotspots themselves, so a hotspot just dragged or added
	// shows where it is before its track is traced again.
	const tracks = world.graphs.get(GRAPH_HOTSPOT_TRACKS);
	world.graphs.get(GRAPH_HOTSPOTS)?.forEachNode((hotspotId, raw) => {
		const hotspot = raw as unknown as HotspotAttributes;
		const found = tracks?.hasNode(hotspotId)
			? (tracks.getNodeAttributes(hotspotId) as unknown as HotspotTrackAttributes)
			: undefined;
		features.push({
			type: 'Feature',
			id: `${hotspotId}/hotspot`,
			geometry: { type: 'Point', coordinates: hotspot.position },
			properties: {
				part: 'hotspot',
				hotspotId,
				manual: hotspot.manual === true,
				plate: found?.plate ?? null,
				land: found?.land ?? null,
				color: INTRAPLATE_COLORS.hotspot
			}
		});
		const track = found?.trackGeometryId ? world.geometries.get(found.trackGeometryId) : undefined;
		if (track) {
			features.push({
				type: 'Feature',
				id: `${hotspotId}/track`,
				geometry: track,
				properties: {
					part: 'track',
					hotspotId,
					trackLength: found!.trackLength,
					color: INTRAPLATE_COLORS.track
				}
			});
		}
	});
	const sutures = world.geometries.get(SUTURES_GEOMETRY_ID);
	if (sutures) {
		features.push({
			type: 'Feature',
			id: 'sutures',
			geometry: sutures,
			properties: { part: 'suture', color: INTRAPLATE_COLORS.suture }
		});
	}
	return { type: 'FeatureCollection', features };
}

/** Where a plate's motion arrow ends: from its centroid, by speed and heading. */
export function motionArrowTip(plate: PlateAttributes): [number, number] {
	const [x, y] = plate.centroid;
	const length = plate.speed * ARROW_DEGREES_PER_CM;
	const heading = (plate.heading * Math.PI) / 180;
	const cos = Math.max(Math.cos((y * Math.PI) / 180), 0.05);
	return [x + (length * Math.sin(heading)) / cos, y + length * Math.cos(heading)];
}

/** The motion an arrow dragged to (lon, lat) stands for. */
export function motionFromArrowTip(
	plate: PlateAttributes,
	lon: number,
	lat: number
): { speed: number; heading: number } {
	const [x, y] = plate.centroid;
	let dx = lon - x;
	if (dx > 180) dx -= 360;
	if (dx < -180) dx += 360;
	const east = dx * Math.max(Math.cos((y * Math.PI) / 180), 0.05);
	const north = lat - y;
	return {
		speed: Math.hypot(east, north) / ARROW_DEGREES_PER_CM,
		heading: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
	};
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

/**
 * Just the sea ice from the biome map, for drawing over any other view: it is
 * the one biome that says something the relief or a climate field does not.
 * Its area and its edge are told apart by `part`.
 */
export function seaIceToGeoJSON(world: World): FeatureCollection {
	const features: Feature[] = [];
	for (const feature of biomeMapToGeoJSON(world).features) {
		const { id, geometry, properties } = feature;
		if (properties.kind !== 'ice' || geometry.type !== 'MultiPolygon') continue;
		features.push({ ...feature, properties: { ...properties, part: 'area' } });
		features.push({
			type: 'Feature',
			id: `${id}/edge`,
			geometry: { type: 'MultiLineString', coordinates: geometry.coordinates.flatMap(edgesOf) },
			properties: { ...properties, part: 'edge' }
		});
	}
	return { type: 'FeatureCollection', features };
}

/**
 * The lines round an area. One that runs right round the world is stored cut
 * open along a way to the pole or to its other border: the ring goes along the
 * way twice, up and down, and that is no edge.
 */
function edgesOf(rings: readonly Position[][]): Position[][] {
	const nameOf = ([lon, lat]: Position): string =>
		Math.abs(lat) >= 90
			? `${lat}`
			: `${Math.round((((lon % 360) + 360) % 360) * 1e5) % 36e6},${lat}`;
	const between = (a: Position, b: Position): string => [nameOf(a), nameOf(b)].sort().join(' ');
	const times = new Map<string, number>();
	const eachStep = (visit: (ring: Position[], i: number, name: string) => void): void => {
		for (const ring of rings)
			for (let i = 1; i < ring.length; i++) visit(ring, i, between(ring[i - 1]!, ring[i]!));
	};
	eachStep((_ring, _i, name) => times.set(name, (times.get(name) ?? 0) + 1));
	const lines: Position[][] = [];
	eachStep((ring, i, name) => {
		const [from, to] = [ring[i - 1]!, ring[i]!];
		if (times.get(name)! > 1 || (Math.abs(from[1]) >= 90 && Math.abs(to[1]) >= 90)) return;
		const line = lines[lines.length - 1];
		if (i > 1 && line && line[line.length - 1] === from) line.push(to);
		else lines.push([from, to]);
	});
	return lines;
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
