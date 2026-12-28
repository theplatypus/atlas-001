import type { ArtifactId } from '../model/ids.js';
import type { World } from '../model/types.js';
import type { WorldEdit } from '../model/edits.js';
import { applyEditToWorld } from '../model/applyEdit.js';

/**
 * Replays the recorded manual edits that target a given artifact.
 *
 * Generation steps know nothing about edits: the pipeline re-applies them after
 * a step produced fresh output, which is what makes hand-authored changes
 * survive regeneration.
 *
 * Returns how many applied, and those that no longer find what they name.
 */
export function replayEditsFor(
	world: World,
	artifactId: ArtifactId
): { applied: number; lost: WorldEdit[] } {
	let applied = 0;
	const lost: WorldEdit[] = [];
	for (const edit of world.edits) {
		if (edit.target !== artifactId) continue;
		if (applyEditToWorld(world, edit)) applied += 1;
		else lost.push(edit);
	}
	return { applied, lost };
}
