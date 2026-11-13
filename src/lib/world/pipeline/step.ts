import type { ArtifactId, StepId } from '../model/ids.js';
import type { ReadonlyWorld } from '../model/types.js';
import type { WorldPatch } from './patch.js';
import type { RngSource } from '../generation/rng.js';

/**
 * UI-facing description of a step parameter, used to build controls generically.
 *
 * Keyed by the parameters a step actually declares, so a renamed parameter
 * cannot leave a control behind that writes a key the kernel never reads: the
 * panel builds its inputs from this list, so a stale entry is an invisible
 * control, not an error.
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
	| {
			key: ParamKey<P>;
			label: string;
			kind: 'choice';
			options: readonly { value: string; label: string }[];
			help?: string;
	  }
	| { key: ParamKey<P>; label: string; kind: 'string'; help?: string };

/**
 * The keys a parameter type declares, without its index signature.
 *
 * Every params interface extends `Record<string, unknown>` so that steps fit
 * the loose `AnyGenerationStep` the registry holds, and that index signature
 * makes plain `keyof P` collapse to `string` - which accepts any key at all,
 * and silently let the climate stage ship six controls bound to parameters
 * that no longer existed. Stripping it leaves only the names written down.
 */
type DeclaredKeys<P> = keyof {
	[K in keyof P as string extends K ? never : number extends K ? never : K]: P[K];
};

/**
 * Declared keys where there are any; `string` for the loose type, which has
 * none, so the registry and the panel can still handle steps generically.
 */
type ParamKey<P> = [DeclaredKeys<P>] extends [never] ? string : DeclaredKeys<P> & string;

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
