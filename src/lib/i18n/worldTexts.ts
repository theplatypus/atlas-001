import { STEPS } from '$world/pipeline/registry.js';
import { BIOMES } from '$world/biome/biomes.js';
import type { BiomeId } from '$world/biome/biomes.js';
import { WORLD_PRESETS } from '$world/model/world.js';
import { PLACEMENTS } from '$editor/paramLayout.js';

/** A parameter's texts. The keys of `options` are the values of a choice. */
export interface ParamTexts {
	label: string;
	summary: string;
	options?: Readonly<Record<string, string>>;
	/** Words people search for that the label and summary lack. */
	aliases?: readonly string[];
}

/**
 * The texts of what `src/lib/world` declares: stages, parameters, biomes and
 * sizes. The world keeps the English ones where they are declared; another
 * language gives its own by the same ids, and `tests/unit/languages.test.ts`
 * fails on one left out.
 */
export interface WorldTexts {
	stages: Readonly<Record<string, { label: string; description: string }>>;
	/** By `stage.key`. */
	params: Readonly<Record<string, ParamTexts>>;
	biomes: Readonly<Record<BiomeId, string>>;
	sizes: Readonly<Record<string, string>>;
}

const aliases = new Map(PLACEMENTS.map((p) => [`${p.step}.${p.key}`, p.aliases]));

export const englishWorld: WorldTexts = {
	stages: Object.fromEntries(
		STEPS.map(({ id, label, description }) => [id, { label, description }])
	),
	params: Object.fromEntries(
		STEPS.flatMap((step) =>
			step.paramSpecs.map((spec) => [
				`${step.id}.${spec.key}`,
				{
					label: spec.label,
					summary: spec.summary,
					aliases: aliases.get(`${step.id}.${spec.key}`) ?? [],
					...(spec.kind === 'choice'
						? { options: Object.fromEntries(spec.options.map((o) => [o.value, o.label])) }
						: {})
				}
			])
		)
	),
	biomes: Object.fromEntries(BIOMES.map((b) => [b.id, b.label])) as Record<BiomeId, string>,
	sizes: Object.fromEntries(WORLD_PRESETS.map((p) => [p.id, p.label]))
};

/** A parameter's texts, or its id for one the language does not know. */
export function paramTexts(text: { world: WorldTexts }, step: string, key: string): ParamTexts {
	return text.world.params[`${step}.${key}`] ?? { label: `${step}.${key}`, summary: '' };
}
