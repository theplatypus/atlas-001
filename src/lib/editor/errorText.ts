import type { Catalogue } from '$i18n/en.js';
import { StageError } from '$world/pipeline/pipeline.js';
import { WorldFileError } from '$world/serialization/worldFileError.js';

/** An error's own message, which is technical and in English. */
export function causeOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Why a world file did not open, in the language of `text`. */
export function importError(text: Catalogue, error: unknown): string {
	if (!(error instanceof WorldFileError)) return causeOf(error);
	const { problem } = error;
	switch (problem.kind) {
		case 'notWorld':
			return text.errors.notWorld;
		case 'damaged':
			return text.errors.damaged(problem.detail);
		case 'newer':
			return text.errors.newer(problem.version);
	}
}

/** What went wrong while the pipeline ran, in the language of `text`. */
export function runError(text: Catalogue, error: unknown): string {
	return error instanceof StageError
		? text.errors.stageFailed(text.world.stages[error.stepId]!.label, causeOf(error))
		: text.errors.other(causeOf(error));
}
