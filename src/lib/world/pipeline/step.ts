import type { ArtifactId, StepId } from '../model/ids.js';
import type { ReadonlyWorld } from '../model/types.js';
import type { WorldPatch } from './patch.js';
import type { RngSource } from '../generation/rng.js';

/** UI-facing description of a step parameter, used to build controls generically. */
export type ParamSpec =
	| {
			key: string;
			label: string;
			kind: 'number';
			min: number;
			max: number;
			step: number;
			help?: string;
	  }
	| { key: string; label: string; kind: 'boolean'; help?: string }
	| { key: string; label: string; kind: 'string'; help?: string };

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
	paramSpecs: ParamSpec[];

	run(
		world: ReadonlyWorld,
		params: P,
		context: GenerationContext
	): Promise<WorldPatch> | WorldPatch;
}

/** Loose alias used by the registry and the runner. */
export type AnyGenerationStep = GenerationStep<Record<string, unknown>>;
