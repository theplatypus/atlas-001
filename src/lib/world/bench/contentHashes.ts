import { artifactContents, STEPS } from '../pipeline/registry.js';
import { digestField, digestGeometries, digestGraph } from '../pipeline/digest.js';
import type { World } from '../model/types.js';

/**
 * The hash of every field, graph and set of geometries of a generated world,
 * one by one: `field:height`, `graph:rivers`, `geometry:lakes/`.
 *
 * Provenance hashes an artifact over everything in it, so an artifact given
 * a new field changes hash even where all it had before is the same. These
 * tell the two apart.
 */
export function contentHashes(world: World): Record<string, string> {
	const hashes: Record<string, string> = {};
	for (const step of STEPS) {
		for (const output of step.outputs) {
			const contents = artifactContents(output);
			for (const id of contents?.fields ?? []) {
				const field = world.fields.get(id);
				if (field) hashes[`field:${id}`] = digestField(field);
			}
			for (const id of contents?.graphs ?? []) {
				const graph = world.graphs.get(id);
				if (graph) hashes[`graph:${id}`] = digestGraph(graph);
			}
			for (const prefix of contents?.geometryPrefixes ?? []) {
				hashes[`geometry:${prefix}`] = digestGeometries(
					world.geometries
						.idsWithPrefix(prefix)
						.map((id) => [id, world.geometries.require(id)] as const)
				);
			}
		}
	}
	return hashes;
}
