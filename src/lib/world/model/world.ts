import { GraphStore } from '../graph/graphStore.js';
import { GeometryStore } from '../geometry/geometryStore.js';
import { FieldStore } from '../fields/fieldStore.js';
import { createPipelineState } from '../pipeline/pipeline.js';
import { invalidateArtifact } from '../pipeline/pipeline.js';
import { createIdCounters, nextEditId } from './ids.js';
import type { StepId } from './ids.js';
import type { World, WorldExtent } from './types.js';
import type { WorldEdit, WorldEditDraft } from './edits.js';
import { applyEditToWorld } from './applyEdit.js';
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

/** A whole planet: the full sphere, minus the last few degrees Mercator cannot show. */
export const GLOBE_EXTENT: WorldExtent = { minX: -180, minY: -85, maxX: 180, maxY: 85 };

/** Ready-made world sizes offered in the editor. */
export const WORLD_PRESETS: { id: string; label: string; extent: WorldExtent }[] = [
	{ id: 'region', label: 'Region (60 x 40)', extent: DEFAULT_EXTENT },
	{
		id: 'continent',
		label: 'Continent (120 x 80)',
		extent: { minX: -60, minY: -10, maxX: 60, maxY: 70 }
	},
	{ id: 'planet', label: 'Planet (whole globe)', extent: GLOBE_EXTENT }
];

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
	const share = extentArea(extent) / extentArea(GLOBE_EXTENT);
	return Math.max(3, Math.min(20, Math.round(15 * Math.pow(Math.min(share, 1), 0.3))));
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
		resolution,
		noiseScale: defaultContinentScaleFor(extent)
	};
	pipeline.stepParams.height = { ...pipeline.stepParams.height, resolution };
	pipeline.stepParams.plates = {
		...pipeline.stepParams.plates,
		plateCount: defaultPlateCountFor(extent)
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

export function setStepParameter(world: World, stepId: StepId, key: string, value: unknown): void {
	recordEdit(world, { kind: 'setStepParameter', target: PARAMS_ARTIFACT, stepId, key, value });
	// A parameter change invalidates the step that owns it and everything below.
	for (const artifact of Object.values(world.pipeline.artifacts)) {
		if (artifact.producedBy === stepId) invalidateArtifact(world, artifact.id);
	}
}

/** Drops the edits that target an artifact (used by "reset manual edits"). */
export function clearEditsFor(world: World, target: string): number {
	const before = world.edits.length;
	world.edits = world.edits.filter((e) => e.target !== target);
	return before - world.edits.length;
}
