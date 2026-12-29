import type { ArtifactId } from './ids.js';
import type { World } from './types.js';
import type { WorldEdit, WorldEditDraft } from './edits.js';
import { applyEditToWorld } from './applyEdit.js';
import { invalidateAfter, recordEdit } from './world.js';
import { artifactState, hashArtifact, orderedSteps, runStep } from '../pipeline/pipeline.js';
import { STEPS } from '../pipeline/registry.js';

/** An edit made in this session, with what undoing it takes besides the edit log. */
export interface UndoableEdit {
	edit: WorldEdit;
	/** The value a parameter had before; absent if it had none. */
	replaced?: { value: unknown };
	/**
	 * For an edit nothing follows from: the hash of what it edits from before
	 * it, by which undoing it tells that nothing after has to run again.
	 */
	before?: string;
}

/**
 * The artifacts that edits were taken out of and that must be made again,
 * each with the hash at which what follows it still holds, if there is one.
 */
export type ToRerun = Map<ArtifactId, string | undefined>;

/** Makes an edit: records it, applies it in place, and marks what follows stale. */
export function makeEdit(world: World, draft: WorldEditDraft): UndoableEdit {
	const before: Omit<UndoableEdit, 'edit'> = {};
	if (draft.kind === 'setStepParameter') {
		const params = world.pipeline.stepParams[draft.stepId] ?? {};
		if (Object.hasOwn(params, draft.key)) before.replaced = { value: params[draft.key] };
	} else if (draft.kind === 'setControlPointLock') {
		before.before = hashArtifact(world, draft.target);
	}
	const edit = recordEdit(world, draft);
	invalidateAfter(world, edit);
	return { edit, ...before };
}

/**
 * Takes edits back out of a world, latest first; they must be the last of its
 * log. Parameters get back what they had. No edit is reversed in place: an
 * artifact that was up to date is stale from now on, and is added to `rerun`
 * for `rerunEdited`, which makes it again with the edits left.
 */
export function undoEdits(world: World, edits: readonly UndoableEdit[], rerun: ToRerun): void {
	for (const { edit, replaced, before } of [...edits].reverse()) {
		world.edits = world.edits.filter((e) => e.id !== edit.id);
		if (edit.kind === 'setStepParameter') {
			const params = world.pipeline.stepParams[edit.stepId]!;
			if (replaced) params[edit.key] = replaced.value;
			else delete params[edit.key];
		} else {
			const artifact = world.pipeline.artifacts[edit.target];
			if (artifact?.state === 'valid') {
				artifact.state = 'dirty';
				rerun.set(edit.target, before);
			} else if (rerun.get(edit.target) !== undefined) {
				rerun.set(edit.target, before);
			}
		}
		invalidateAfter(world, edit);
	}
}

/** Puts back edits that were undone, as they were: their ids are the same. */
export function redoEdits(world: World, edits: readonly UndoableEdit[]): void {
	for (const { edit } of edits) {
		world.edits = [...world.edits, edit];
		applyEditToWorld(world, edit);
		invalidateAfter(world, edit);
	}
}

/**
 * Runs the stages that make what edits were taken out of. One that waits for
 * a stale stage before it is left to run with the others.
 */
export async function rerunEdited(world: World, rerun: ToRerun): Promise<void> {
	for (const step of orderedSteps()) {
		const edited = step.outputs.find((output) => rerun.has(output));
		if (edited === undefined) continue;
		if (step.inputs.some((input) => artifactState(world, input) !== 'valid')) continue;
		await runStep(world, step.id, STEPS, rerun.get(edited));
	}
}
