import type { ArtifactId, FieldId, GraphId, StepId } from '../model/ids.js';
import type { ReadonlyWorld } from '../model/types.js';
import type { WorldPatch } from './patch.js';
import type { RngSource } from '../generation/rng.js';

/**
 * The units a parameter may be declared in. A fixed list, so that one the
 * interface cannot write does not compile (see `src/lib/i18n/numbers.ts`).
 */
export type ParamUnit =
	| 'm'
	| 'mm'
	| 'mm/yr'
	| 'mm/km'
	| '/km'
	| '°'
	| '°C'
	| '°C/km'
	| 'deg²'
	| 'cells'
	| 'Myr'
	| 'W/m²/K';

/**
 * UI-facing description of a step parameter, used to build controls generically.
 *
 * Keyed by the parameters a step actually declares, so a renamed parameter
 * cannot leave a control behind that writes a key the kernel never reads: the
 * panel builds its inputs from this list, so a stale entry is an invisible
 * control, not an error.
 */
export type ParamSpec<P extends Record<string, unknown> = Record<string, unknown>> =
	| (ParamText<P> & {
			kind: 'number';
			min: number;
			max: number;
			step: number;
			/** Shown beside the value, never inside the label. */
			unit?: ParamUnit;
			/** For °C: a difference between temperatures, not a temperature. */
			difference?: true;
			/**
			 * How the slider moves over the range. A logarithmic range is laid
			 * out over `value + step`, so it may start at 0.
			 */
			scale?: 'linear' | 'log';
	  })
	| (ParamText<P> & { kind: 'boolean' })
	| (ParamText<P> & { kind: 'choice'; options: readonly { value: string; label: string }[] })
	| (ParamText<P> & { kind: 'string' });

/** What every parameter declares about itself, whatever its kind. */
interface ParamText<P> {
	key: ParamKey<P>;
	/** Unique across all stages: search lists parameters out of their topic. */
	label: string;
	/**
	 * One line, at most 90 characters, shown under the control. The longer
	 * explanation lives in the parameter wiki (`src/lib/wiki/pages/`).
	 */
	summary: string;
}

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

/**
 * What an artifact is made of in the world's stores: the graphs, fields and
 * geometries a step writes when it produces it.
 *
 * An artifact id is a name for a stage's result, not a key into any one store,
 * and the two drift apart: the water stage's result is a discharge field, a
 * lake field, a lakes graph and the lake outlines, none of them called
 * `water`. Its provenance hash is taken over exactly what is listed here.
 */
export interface ArtifactContents {
	graphs?: readonly GraphId[];
	fields?: readonly FieldId[];
	/** Every geometry whose id starts with one of these. */
	geometryPrefixes?: readonly string[];
}

export interface GenerationStep<P extends Record<string, unknown> = Record<string, unknown>> {
	id: StepId;
	label: string;
	description: string;

	inputs: ArtifactId[];
	outputs: ArtifactId[];
	/**
	 * What each output is made of: one entry per output, listing everything
	 * the step writes for it. Provenance hashes an output over these and
	 * nothing else, so anything written but not listed changes unseen.
	 */
	contents: Record<ArtifactId, ArtifactContents>;
	/**
	 * Other steps whose parameters this one reads, as the relief skeleton
	 * reads the height stage's: changing them regenerates this step too. A
	 * step id stands for all of that step's parameters; `{ step, keys }` for
	 * only those, as the land mask reads the height's resolution alone.
	 */
	paramInputs?: ParamInput[];

	defaultParams: P;
	/** One control per parameter: every key of P, and nothing else. */
	paramSpecs: ParamSpec<P>[];

	run(
		world: ReadonlyWorld,
		params: P,
		context: GenerationContext
	): Promise<WorldPatch> | WorldPatch;
}

/** Another step's parameters a step reads: all of them, or only some keys. */
export type ParamInput = StepId | { step: StepId; keys: readonly string[] };

/** Loose alias used by the registry and the runner. */
export type AnyGenerationStep = GenerationStep<Record<string, unknown>>;
