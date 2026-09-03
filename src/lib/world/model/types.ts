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

export const ARTIFACT_CONTROL_POINTS: ArtifactId = 'controlPoints';
export const ARTIFACT_REGIONS: ArtifactId = 'regions';
export const ARTIFACT_LAND_MASK: ArtifactId = 'landMask';
export const ARTIFACT_HEIGHT: ArtifactId = 'height';
export const ARTIFACT_FLOW_DIRECTION: ArtifactId = 'flowDirection';
export const ARTIFACT_FLOW_ACCUMULATION: ArtifactId = 'flowAccumulation';
export const ARTIFACT_RIVERS: ArtifactId = 'rivers';

/** Field ids. A field artifact and its field share an id by convention. */
export const FIELD_LAND_MASK = 'landMask';
export const FIELD_HEIGHT = 'height';
export const FIELD_FLOW_DIRECTION = 'flowDirection';
export const FIELD_FLOW_ACCUMULATION = 'flowAccumulation';
export const FIELD_FILLED_HEIGHT = 'filledHeight';
