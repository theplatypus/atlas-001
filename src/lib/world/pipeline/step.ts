import type { ArtifactId, StepId } from '../model/ids.js';
import type { ReadonlyWorld } from '../model/types.js';
import type { WorldPatch } from './patch.js';
import type { RngSource } from '../generation/rng.js';

/**
 * UI-facing description of a step parameter, used to build controls generically.
 *
 * Keyed by `keyof P` so a renamed parameter cannot leave a control behind that
 * writes a key the kernel never reads: the panel builds its inputs from this
 * list, so a stale entry is an invisible control, not an error.
 */
export type ParamSpec<P extends Record<string, unknown> = Record<string, unknown>> =
	| {
			key: ParamKey<P>;
			label: string;
			kind: 'number';
			min: number;
			max: number;
			step: number;
			help?: string;
	  }
	| { key: ParamKey<P>; label: string; kind: 'boolean'; help?: string }
	| { key: ParamKey<P>; label: string; kind: 'string'; help?: string };

type ParamKey<P> = keyof P & string;

export interface GenerationContext {
	rng: RngSource;
	/** RNG namespace label for this step, exposed in the pipeline UI. */
	seedNamespace: string;
	signal?: AbortSignal;
}

export interface GenerationStep<P extends Record<string, unknown> = Record<string, unknown>> {
	id: StepId;
	label: string;
	description: string;

	inputs: ArtifactId[];
	outputs: ArtifactId[];

	defaultParams: P;
	/** One control per parameter: every key of P, and nothing else. */
	paramSpecs: ParamSpec<P>[];

	run(
		world: ReadonlyWorld,
		params: P,
		context: GenerationContext
	): Promise<WorldPatch> | WorldPatch;
}

/** Loose alias used by the registry and the runner. */
export type AnyGenerationStep = GenerationStep<Record<string, unknown>>;
