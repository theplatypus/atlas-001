import { hashArtifact } from '../../src/lib/world/pipeline/pipeline.js';
import type { World } from '../../src/lib/world/model/types.js';

/** The hash of every artifact of a world, as it stands. */
export function hashesOf(world: World): Record<string, string> {
	return Object.fromEntries(
		Object.keys(world.pipeline.artifacts).map((id) => [id, hashArtifact(world, id)])
	);
}
