import type { World } from '$world/model/types.js';
import { GRAPH_LAKES } from '$world/model/types.js';
import { hashArtifact } from '$world/pipeline/pipeline.js';

/** Stages whose output decides what close-zoom tiles hold. */
const TILE_INPUTS = ['regions', 'landMask', 'plates', 'height', 'rivers', 'biomes'];

/**
 * What a world's tiles are made of, as a string: equal for two worlds whose
 * tiles would be the same, judged by the content hashes the pipeline records
 * for the stages tiles read, the lakes (which flatten the 3D relief) and the
 * edit count.
 *
 * The lakes are hashed here rather than read from the water stage's record:
 * that stage's output is no graph or field, so its recorded hash says nothing.
 */
export function tileSignature(
	world: World,
	regionProps: Record<string, Record<string, unknown>>
): string {
	const provenance = world.pipeline.provenance;
	return JSON.stringify([
		world.metadata.seed,
		world.edits.length,
		TILE_INPUTS.map((step) => provenance[step]?.outputHashes ?? null),
		hashArtifact(world, GRAPH_LAKES),
		regionProps
	]);
}
