import { getStep } from '$world/pipeline/registry.js';
import { PLACEMENTS } from './paramLayout.js';
import type { PlacedParam } from './paramLayout.js';

/** A query needs this many characters before it filters anything. */
export const MIN_QUERY = 2;

/** Lower case, accents stripped: "Énergie" and "energie" match. */
export function normalise(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}

/** Everything a parameter can be found by, normalised once. */
const HAYSTACKS: ReadonlyMap<PlacedParam, string> = new Map(
	PLACEMENTS.map((placed) => {
		const spec = getStep(placed.step).paramSpecs.find((s) => s.key === placed.key);
		const words = [
			spec?.label,
			spec?.summary,
			placed.key,
			...(placed.aliases ?? []),
			placed.group.label,
			placed.topic.label
		];
		return [placed, normalise(words.filter(Boolean).join(' \u0000 '))];
	})
);

/**
 * The parameters matching a query, in panel order: a substring of the label,
 * summary, key, aliases, group or topic, ignoring case and accents. Empty for
 * a query shorter than `MIN_QUERY`.
 */
export function searchParams(query: string): PlacedParam[] {
	const needle = normalise(query.trim());
	if (needle.length < MIN_QUERY) return [];
	return PLACEMENTS.filter((placed) => HAYSTACKS.get(placed)!.includes(needle));
}
