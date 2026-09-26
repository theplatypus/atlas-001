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

export const DEFAULT_EXTENT: WorldExtent = { minX: -30, minY: -20, maxX: 30, maxY: 20 };

/** A whole planet: the full sphere, minus the last few degrees Mercator cannot show. */
export const GLOBE_EXTENT: WorldExtent = { minX: -180, minY: -85, maxX: 180, maxY: 85 };

/** Ready-made world sizes offered in the editor. */
export const WORLD_PRESETS: { id: string; label: string; extent: WorldExtent }[] = [
	{ id: 'region', label: 'Region (60 x 40)', extent: DEFAULT_EXTENT },
	{
		id: 'continent',
		label: 'Continent (120 x 80)',
		extent: { minX: -60, minY: -40, maxX: 60, maxY: 40 }
	},
	{ id: 'planet', label: 'Planet (whole globe)', extent: GLOBE_EXTENT }
];

/** Target of parameter edits: no step outputs it, so it is never replayed. */
export const PARAMS_ARTIFACT = '@params';

export interface CreateWorldOptions {
	seed: string;
	name?: string;
	extent?: WorldExtent;
	createdAt?: string;
}

export function createWorld(options: CreateWorldOptions): World {
	const extent = options.extent ?? DEFAULT_EXTENT;
	const createdAt = options.createdAt ?? new Date().toISOString();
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
		pipeline: createPipelineState(),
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
