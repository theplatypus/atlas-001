import { GraphStore } from '../graph/graphStore.js';
import { GeometryStore } from '../geometry/geometryStore.js';
import { FieldStore } from '../fields/fieldStore.js';
import { createPipelineState } from '../pipeline/pipeline.js';
import {
	invalidateArtifact,
	invalidateDownstream,
	stepsReadingParamsOf
} from '../pipeline/pipeline.js';
import { createIdCounters, nextEditId } from './ids.js';
import type { StepId } from './ids.js';
import type { World, WorldExtent } from './types.js';
import type { WorldEdit, WorldEditDraft } from './edits.js';
import { applyEditToWorld } from './applyEdit.js';
import { GLOBE_EXTENT, PLANET_AREA } from './planetGrid.js';
import { digestString } from '../generation/rng.js';
import { extentArea, extentHeight, extentWidth } from './types.js';

/**
 * Default region: 60 by 40 degrees, centred on 30 degrees north.
 *
 * Centred away from the equator on purpose. Climate follows latitude, so a
 * world sitting on the equator can only ever be tropical - it would never show
 * a temperate forest or a taiga whatever the parameters said. This band runs
 * from the subtropics into the cool temperate zone.
 */
export const DEFAULT_EXTENT: WorldExtent = { minX: -30, minY: 10, maxX: 30, maxY: 50 };

export { GLOBE_EXTENT };

/** Ready-made world sizes offered in the editor. */
export const WORLD_PRESETS: { id: string; label: string; extent: WorldExtent }[] = [
	{ id: 'region', label: 'Region (60 x 40)', extent: DEFAULT_EXTENT },
	{
		id: 'continent',
		label: 'Continent (120 x 80)',
		extent: { minX: -60, minY: -10, maxX: 60, maxY: 70 }
	},
	{
		id: 'planet',
		label: 'Planet (whole globe)',
		extent: GLOBE_EXTENT
	}
];

/** A world's footprint as a person describes it: its size and where it sits. */
export interface WorldFootprint {
	/** Degrees of longitude, and of latitude. */
	width: number;
	height: number;
	centerLon: number;
	centerLat: number;
}

/** Limits of a custom footprint. Below 360 degrees wide, so it never becomes a planet. */
export const CUSTOM_LIMITS = {
	minWidth: 5,
	maxWidth: 359,
	minHeight: 5,
	maxHeight: 170,
	maxLon: 180,
	maxLat: 85
} as const;

/**
 * The extent of a custom footprint, made valid rather than refused.
 *
 * A custom world is always a bounded region: its width stops short of the
 * whole globe, since a world spanning 360 degrees wraps and would silently
 * become a planet with an arbitrary band of latitude. Width and height are
 * clamped to their ranges; a centre that would push the footprint past ±180
 * degrees of longitude or ±85 of latitude is moved just far enough to bring
 * it back, keeping the size asked for.
 */
export function customExtent(footprint: WorldFootprint): WorldExtent {
	const clamp = (v: number, lo: number, hi: number) =>
		Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
	const width = clamp(footprint.width, CUSTOM_LIMITS.minWidth, CUSTOM_LIMITS.maxWidth);
	const height = clamp(footprint.height, CUSTOM_LIMITS.minHeight, CUSTOM_LIMITS.maxHeight);
	const halfLon = CUSTOM_LIMITS.maxLon - width / 2;
	const halfLat = CUSTOM_LIMITS.maxLat - height / 2;
	const centerLon = clamp(
		Number.isFinite(footprint.centerLon) ? footprint.centerLon : 0,
		-halfLon,
		halfLon
	);
	const centerLat = clamp(
		Number.isFinite(footprint.centerLat) ? footprint.centerLat : 0,
		-halfLat,
		halfLat
	);
	return {
		minX: centerLon - width / 2,
		maxX: centerLon + width / 2,
		minY: centerLat - height / 2,
		maxY: centerLat + height / 2
	};
}

/** The footprint of an extent: the inverse of `customExtent` for one it made. */
export function footprintOf(extent: WorldExtent): WorldFootprint {
	return {
		width: extentWidth(extent),
		height: extentHeight(extent),
		centerLon: (extent.minX + extent.maxX) / 2,
		centerLat: (extent.minY + extent.maxY) / 2
	};
}

/** The id of the preset an extent is, if any - to within a hundredth of a degree. */
export function presetMatching(extent: WorldExtent): string | undefined {
	const close = (a: number, b: number) => Math.abs(a - b) < 0.01;
	return WORLD_PRESETS.find(
		({ extent: p }) =>
			close(p.minX, extent.minX) &&
			close(p.maxX, extent.maxX) &&
			close(p.minY, extent.minY) &&
			close(p.maxY, extent.maxY)
	)?.id;
}

/** Target of parameter edits: no step outputs it, so it is never replayed. */
export const PARAMS_ARTIFACT = '@params';

/**
 * Detail density, expressed per unit of world.
 *
 * Everything that describes how much detail a world has used to be an absolute
 * number - 256 cells, 180 control points - so a world covering twenty-five
 * times the area got the same budget spread twenty-five times thinner. These
 * are the region defaults restated as densities, and the defaults for any world
 * size are derived from them.
 */
const DEGREES_PER_CELL = 60 / 256;
const CONTROL_POINTS_PER_SQUARE_DEGREE = 180 / 2400;

/** Kept finite so a planet does not silently ask for a gigapixel field. */
const MAX_RESOLUTION = 1536;
const MAX_CONTROL_POINTS = 4000;

/** Grid resolution that gives this world the same cell size as a region. */
export function defaultResolutionFor(extent: WorldExtent): number {
	const longest = Math.max(extentWidth(extent), extentHeight(extent));
	const cells = Math.round(longest / DEGREES_PER_CELL / 32) * 32;
	return Math.max(64, Math.min(MAX_RESOLUTION, cells));
}

/**
 * Continent size for a world of this extent, in degrees.
 *
 * Unlike resolution and point count this is not a density: a continent is a
 * continent whatever window you view it through. But the region default of 22
 * degrees makes a planet into a sponge of sixteen small landmasses, so the
 * default grows with the world - sub-linearly, so a planet gets a handful of
 * large continents rather than a scaled-up copy of a region.
 */
export function defaultContinentScaleFor(extent: WorldExtent): number {
	const longest = Math.max(extentWidth(extent), extentHeight(extent));
	return Math.round(22 * Math.pow(Math.max(longest, 1) / 60, 0.6));
}

/**
 * Plate count for a world of this extent.
 *
 * Like continent size, not a density: a whole planet has about fifteen plates
 * that matter, and a 60 by 40 degree window onto one sees five or six of them.
 * Grows sub-linearly with area between the two.
 */
export function defaultPlateCountFor(extent: WorldExtent): number {
	const share = extentArea(extent) / PLANET_AREA;
	return Math.max(3, Math.min(20, Math.round(15 * Math.pow(Math.min(share, 1), 0.3))));
}

/**
 * Hotspots for a world of this size: about 3 for a region, 6 for a continent
 * and 18 for a planet. Fewer than in proportion to the area, as with plates,
 * so a small world still has one or two.
 */
export function defaultHotspotCountFor(extent: WorldExtent): number {
	const share = extentArea(extent) / PLANET_AREA;
	return Math.max(1, Math.min(24, Math.round(18 * Math.pow(Math.min(share, 1), 0.6))));
}

/** Control point count that gives this world the same region density. */
export function defaultControlPointsFor(extent: WorldExtent): number {
	const points = Math.round(extentArea(extent) * CONTROL_POINTS_PER_SQUARE_DEGREE);
	return Math.max(20, Math.min(MAX_CONTROL_POINTS, points));
}

export interface CreateWorldOptions {
	seed: string;
	name?: string;
	extent?: WorldExtent;
	createdAt?: string;
}

export function createWorld(options: CreateWorldOptions): World {
	const extent = options.extent ?? DEFAULT_EXTENT;
	const createdAt = options.createdAt ?? new Date().toISOString();
	const pipeline = createPipelineState();

	// Detail parameters are sized to the world rather than left at the region
	// defaults, so a bigger world gets more of everything instead of the same
	// amount stretched thinner. They stay ordinary parameters: the pipeline
	// panel can override any of them.
	const resolution = defaultResolutionFor(extent);
	pipeline.stepParams.controlPoints = {
		...pipeline.stepParams.controlPoints,
		count: defaultControlPointsFor(extent)
	};
	pipeline.stepParams.landMask = {
		...pipeline.stepParams.landMask,
		noiseScale: defaultContinentScaleFor(extent)
	};
	pipeline.stepParams.height = { ...pipeline.stepParams.height, resolution };
	pipeline.stepParams.plates = {
		...pipeline.stepParams.plates,
		plateCount: defaultPlateCountFor(extent)
	};
	pipeline.stepParams.hotspots = {
		...pipeline.stepParams.hotspots,
		count: defaultHotspotCountFor(extent)
	};
	pipeline.stepParams.intraplate = {
		...pipeline.stepParams.intraplate,
		olderPlateCount: defaultPlateCountFor(extent)
	};

	return {
		metadata: {
			// Derived from the seed so the same seed yields the same world identity.
			id: `world_${digestString(options.seed).slice(0, 12)}`,
			name: options.name ?? `World ${options.seed}`,
			seed: options.seed,
			extent,
			createdAt,
			counters: createIdCounters()
		},
		graphs: new GraphStore(),
		geometries: new GeometryStore(),
		fields: new FieldStore(),
		pipeline,
		edits: []
	};
}

/** Records an edit in the world log and applies it immediately. */
export function recordEdit(world: World, edit: WorldEditDraft): WorldEdit {
	const full = {
		...edit,
		id: nextEditId(world.metadata.counters),
		createdAt: edit.createdAt ?? new Date().toISOString()
	} as WorldEdit;
	world.edits.push(full);
	applyEditToWorld(world, full);
	return full;
}

/** The edit that sets a stage parameter. */
export function parameterEdit(stepId: StepId, key: string, value: unknown): WorldEditDraft {
	return { kind: 'setStepParameter', target: PARAMS_ARTIFACT, stepId, key, value };
}

export function setStepParameter(world: World, stepId: StepId, key: string, value: unknown): void {
	invalidateAfter(world, recordEdit(world, parameterEdit(stepId, key, value)));
}

/**
 * Marks stale what follows from an edit that was just made, undone or redone.
 * What it edits is left as it is.
 */
export function invalidateAfter(world: World, edit: WorldEdit): void {
	// Nothing is generated from a lock.
	if (edit.kind === 'setControlPointLock') return;
	if (edit.kind !== 'setStepParameter') {
		invalidateDownstream(world, edit.target);
		return;
	}
	// A parameter change invalidates the step that owns it, the steps that
	// read its parameters, and everything below.
	const readers = new Set([edit.stepId, ...stepsReadingParamsOf(edit.stepId, edit.key)]);
	for (const artifact of Object.values(world.pipeline.artifacts)) {
		if (artifact.producedBy !== null && readers.has(artifact.producedBy)) {
			invalidateArtifact(world, artifact.id);
		}
	}
}

/** Drops the edits that target an artifact (used by "reset manual edits"). */
export function clearEditsFor(world: World, target: string): number {
	const before = world.edits.length;
	world.edits = world.edits.filter((e) => e.target !== target);
	return before - world.edits.length;
}
