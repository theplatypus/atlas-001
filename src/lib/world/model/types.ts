import type { ArtifactId, GraphId, IdCounters, StepId } from './ids.js';
import type { GeometryStore } from '../geometry/geometryStore.js';
import type { GraphStore } from '../graph/graphStore.js';
import type { FieldStore } from '../fields/fieldStore.js';
import type { WorldEdit } from './edits.js';

/**
 * Axis-aligned world extent.
 *
 * For milestone A world coordinates are interpreted directly as longitude (x)
 * and latitude (y) so MapLibre can render them without a projection step. The
 * generation code never assumes this — it only ever sees plain numbers.
 */
export interface WorldExtent {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export function extentWidth(e: WorldExtent): number {
	return e.maxX - e.minX;
}

export function extentHeight(e: WorldExtent): number {
	return e.maxY - e.minY;
}

export function extentArea(e: WorldExtent): number {
	return extentWidth(e) * extentHeight(e);
}

/**
 * Whether the world wraps all the way round in longitude.
 *
 * Derived from the extent rather than stored, so no format change is needed and
 * there is no second source of truth to keep in step. A world that spans the
 * full 360 degrees is a planet: its noise, its Voronoi cells and its rivers all
 * have to join up across the antimeridian. Anything narrower is a region with
 * real edges.
 */
export function spansGlobe(e: WorldExtent): boolean {
	return extentWidth(e) >= 360 - 1e-9;
}

/**
 * How much a degree of longitude shrinks at a given latitude.
 *
 * World coordinates are geographic: x is longitude and y is latitude. A degree
 * of latitude is the same distance everywhere, but a degree of longitude is
 * only that distance at the equator and shrinks to nothing at the poles.
 * Distances, areas and flow routing all have to account for that, otherwise
 * high latitudes come out stretched and their hydrology is wrong.
 *
 * Clamped away from zero so polar rows stay usable rather than collapsing.
 */
export function lonScale(latitude: number): number {
	return Math.max(Math.cos((latitude * Math.PI) / 180), 1e-3);
}

/** Great-circle distance in degrees of arc, for geographic world coordinates. */
export function arcDistance(ax: number, ay: number, bx: number, by: number): number {
	const toRad = Math.PI / 180;
	const lat1 = ay * toRad;
	const lat2 = by * toRad;
	const dLat = (by - ay) * toRad;
	const dLon = (bx - ax) * toRad;
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
	return (2 * Math.asin(Math.min(1, Math.sqrt(h))) * 180) / Math.PI;
}

/** Shortest signed longitude difference, taking the wrap into account. */
export function lonDelta(from: number, to: number): number {
	let delta = to - from;
	while (delta > 180) delta -= 360;
	while (delta < -180) delta += 360;
	return delta;
}

/** Brings a longitude back into [minX, minX + 360). */
export function wrapLongitude(x: number, e: WorldExtent): number {
	const span = extentWidth(e);
	if (span <= 0) return x;
	return ((((x - e.minX) % span) + span) % span) + e.minX;
}

export function clampToExtent(e: WorldExtent, x: number, y: number): [number, number] {
	return [Math.min(Math.max(x, e.minX), e.maxX), Math.min(Math.max(y, e.minY), e.maxY)];
}

/**
 * Clamps a position strictly inside the extent.
 *
 * A control point dropped exactly on the world border generates a degenerate
 * Voronoi cell: the clip box cuts the cell along the border, so the generator
 * ends up lying on its own cell boundary rather than inside it. Manual edits
 * are therefore clamped a hair short of the edge, which keeps "every control
 * point is inside its own region" a true invariant. The inset is 0.5% of the
 * smaller world dimension - visually indistinguishable from the border.
 */
export function clampInsideExtent(e: WorldExtent, x: number, y: number): [number, number] {
	const inset = 0.005 * Math.min(extentWidth(e), extentHeight(e));
	return [
		Math.min(Math.max(x, e.minX + inset), e.maxX - inset),
		Math.min(Math.max(y, e.minY + inset), e.maxY - inset)
	];
}

export interface WorldMetadata {
	id: string;
	name: string;
	seed: string;
	extent: WorldExtent;
	createdAt: string;
	counters: IdCounters;
}

/** Lifecycle of a pipeline artifact, surfaced directly in the editor UI. */
export type ArtifactState = 'missing' | 'valid' | 'dirty' | 'computing' | 'error' | 'overridden';

export interface StepProvenance {
	generatedAt: string;
	durationMs: number;
	parametersHash: string;
	inputHashes: Record<ArtifactId, string>;
	outputHashes: Record<ArtifactId, string>;
	counts: Record<string, number>;
	notes: string[];
}

export interface ArtifactRecord {
	id: ArtifactId;
	state: ArtifactState;
	producedBy: StepId | null;
	error?: string;
}

export interface PipelineState {
	artifacts: Record<ArtifactId, ArtifactRecord>;
	/** Parameters are world data, not UI state: they are serialized. */
	stepParams: Record<StepId, Record<string, unknown>>;
	provenance: Record<StepId, StepProvenance>;
}

export interface World {
	metadata: WorldMetadata;
	graphs: GraphStore;
	geometries: GeometryStore;
	fields: FieldStore;
	pipeline: PipelineState;
	edits: WorldEdit[];
}

/**
 * Generation steps receive the world read-only. They must return a WorldPatch
 * instead of mutating anything.
 */
export type ReadonlyWorld = Readonly<World>;

export const GRAPH_CONTROL_POINTS: GraphId = 'controlPoints';
export const GRAPH_REGIONS: GraphId = 'regions';
export const GRAPH_RIVERS: GraphId = 'rivers';
export const GRAPH_COASTLINE: GraphId = 'coastline';
export const GRAPH_RELIEF: GraphId = 'relief';
export const GRAPH_BIOME_MAP: GraphId = 'biomeMap';
export const GRAPH_PLATES: GraphId = 'plates';
export const GRAPH_PLATE_BOUNDARIES: GraphId = 'plateBoundaries';
export const GRAPH_HOTSPOTS: GraphId = 'hotspots';
/** Per-hotspot results of the intra-plate stage, keyed by hotspot id: plate, track, volcanoes. */
export const GRAPH_HOTSPOT_TRACKS: GraphId = 'hotspotTracks';
export const GRAPH_LAKES: GraphId = 'lakes';
/** The relief skeleton's valley tree: anchors, each edge leading downstream. */
export const GRAPH_SKELETON_VALLEYS: GraphId = 'skeletonValleys';
/** The relief skeleton's ridges: crest anchors and the links between them. */
export const GRAPH_SKELETON_RIDGES: GraphId = 'skeletonRidges';

export const ARTIFACT_CONTROL_POINTS: ArtifactId = 'controlPoints';
export const ARTIFACT_REGIONS: ArtifactId = 'regions';
export const ARTIFACT_LAND_MASK: ArtifactId = 'landMask';
export const ARTIFACT_PLATES: ArtifactId = 'plates';
export const ARTIFACT_TECTONICS: ArtifactId = 'tectonics';
export const ARTIFACT_HOTSPOTS: ArtifactId = 'hotspots';
export const ARTIFACT_INTRAPLATE: ArtifactId = 'intraplate';
export const ARTIFACT_SKELETON: ArtifactId = 'skeleton';
export const ARTIFACT_HEIGHT: ArtifactId = 'height';
export const ARTIFACT_FLOW_DIRECTION: ArtifactId = 'flowDirection';
export const ARTIFACT_FLOW_ACCUMULATION: ArtifactId = 'flowAccumulation';
export const ARTIFACT_WATER: ArtifactId = 'water';
export const ARTIFACT_RIVERS: ArtifactId = 'rivers';
export const ARTIFACT_COASTLINE: ArtifactId = 'coastline';
export const ARTIFACT_RELIEF: ArtifactId = 'relief';
export const ARTIFACT_BIOME_MAP: ArtifactId = 'biomeMap';
export const ARTIFACT_TEMPERATURE: ArtifactId = 'temperature';
export const ARTIFACT_MOISTURE: ArtifactId = 'moisture';
export const ARTIFACT_BIOMES: ArtifactId = 'biomes';

/** Field ids. A field artifact and its field share an id by convention. */
export const FIELD_LAND_MASK = 'landMask';
/**
 * The continuous field the land mask thresholds: positive on land, negative at
 * sea, zero at the coast. Produced alongside the mask so the coast can be
 * traced where it actually is rather than round blocks of the mask.
 */
export const FIELD_LAND_POTENTIAL = 'landPotential';
/**
 * Which region each land mask cell belongs to, as an index into the regions
 * sorted by id, or -1. The regions as the coast was drawn from them - borders
 * bent the same way - so later stages can follow the same outlines.
 */
export const FIELD_REGION_CELLS = 'regionCells';
/**
 * Tectonic uplift and subsidence, roughly -1 to 1: positive in mountain belts
 * and mid-ocean ridges, negative in trenches and rifts, zero away from plate
 * boundaries.
 */
export const FIELD_TECTONICS = 'tectonics';
/**
 * Relief that hotspots raise, 0 to 1: highest at each hotspot, a broad swell
 * around it, and older, lower volcanoes along the track its plate carried
 * away. Zero away from hotspots and tracks.
 */
export const FIELD_HOTSPOT_RELIEF = 'hotspotRelief';
/**
 * Relief of arc volcanoes, 0 to 1, at the uplift field's resolution: separate
 * cones behind ocean-ocean trenches, on the plate that does not sink, taller
 * the faster the plates close. Zero everywhere else.
 */
export const FIELD_ARC_RELIEF = 'arcRelief';
/**
 * Relief of old ranges along sutures, 0 to 1: highest on a suture between
 * plates of an earlier cycle, on land only, fading out in active belts.
 */
export const FIELD_SUTURE_RELIEF = 'sutureRelief';
export const FIELD_HEIGHT = 'height';
/**
 * Islands, at the height resolution: sea cells of the land mask that rose
 * above the sea, each marked with its origin (`ISLAND_HOTSPOT`, `ISLAND_ARC`
 * or `ISLAND_COASTAL`), 0 elsewhere. Every stage after the height treats
 * these cells as land, whatever their origin: test them with `>= 0.5`.
 */
export const FIELD_ISLANDS = 'islands';
/** Thickness of the sediment laid on the land, m, which the elevation includes. */
export const FIELD_SEDIMENT = 'sediment';
/** 1 where a delta lobe raised the sea floor into land. */
export const FIELD_DELTA_LAND = 'deltaLand';
/** A hotspot volcano that rose above the sea. */
export const ISLAND_HOTSPOT = 1;
/** An arc volcano that rose above the sea. */
export const ISLAND_ARC = 2;
/** A peak of the drowned relief near a coast that rose above the sea. */
export const ISLAND_COASTAL = 3;
export type IslandOrigin = typeof ISLAND_HOTSPOT | typeof ISLAND_ARC | typeof ISLAND_COASTAL;
/**
 * What the relief skeleton shaped each height cell from, at the height
 * resolution: the elevation the ranges rise to (target), the uplands below
 * them (base), and the share of the skeleton's elevation in the cell, 0 off
 * its domain. Close-zoom detail rebuilds the skeleton's elevation from them.
 * Stored only where the world has a skeleton.
 */
export const FIELD_SKELETON_TARGET = 'skeletonTarget';
export const FIELD_SKELETON_BASE = 'skeletonBase';
export const FIELD_SKELETON_SHARE = 'skeletonShare';
export const FIELD_FLOW_DIRECTION = 'flowDirection';
export const FIELD_FLOW_ACCUMULATION = 'flowAccumulation';
/** Share of its water each cell spreads over its lower neighbours; 0 for a channel, -1 where it is not one yet. Absent with no diffuse flow. */
export const FIELD_FLOW_DIFFUSE = 'flowDiffuse';
export const FIELD_FILLED_HEIGHT = 'filledHeight';
/**
 * Water passing through each cell once the climate has had its say, in cells
 * of reference runoff: flow accumulation, but with wet ground shedding more,
 * dry ground less, and channels losing water across dry country.
 */
export const FIELD_DISCHARGE = 'discharge';
/** Which lake covers each cell, as its index plus one, or 0 for none. */
export const FIELD_LAKES = 'lakes';
export const FIELD_TEMPERATURE = 'temperature';
export const FIELD_TEMPERATURE_SUMMER = 'temperatureSummer';
export const FIELD_TEMPERATURE_WINTER = 'temperatureWinter';
export const FIELD_GROWING_SEASON = 'growingSeason';
export const FIELD_MOISTURE = 'moisture';
/** Potential evaporation, mm a year: what the air would take from ground that never runs dry. */
export const FIELD_EVAPORATION = 'evaporation';
/** Runoff of the climate before the relief, mm a year, on the preliminary climate's coarse grid. */
export const FIELD_PRECLIMATE_RUNOFF = 'preclimateRunoff';
export const FIELD_BIOME = 'biomes';
