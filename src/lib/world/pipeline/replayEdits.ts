import type { ArtifactId } from '../model/ids.js';
import type { World } from '../model/types.js';
import { applyEditToWorld } from '../model/applyEdit.js';

/**
 * Replays the recorded manual edits that target a given artifact.
 *
 * Generation steps know nothing about edits: the pipeline re-applies them after
 * a step produced fresh output, which is what makes hand-authored changes
 * survive regeneration.
 */
export function replayEditsFor(world: World, artifactId: ArtifactId): number {
	let applied = 0;
	for (const edit of world.edits) {
		if (edit.target !== artifactId) continue;
		if (applyEditToWorld(world, edit)) applied += 1;
	}
	return applied;
}
