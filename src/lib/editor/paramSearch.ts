import type { Catalogue } from '$i18n/en.js';
import { paramTexts } from '$i18n/worldTexts.js';
import { PLACEMENTS } from './paramLayout.js';
import type { PlacedParam } from './paramLayout.js';

/** A query needs this many characters before it filters anything. */
export const MIN_QUERY = 2;

/** Lower case, accents stripped, apostrophes alike: "Énergie" and "energie" match. */
export function normalise(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.replaceAll('’', "'")
		.toLowerCase();
}

/** Everything a parameter can be found by, normalised once per language. */
const HAYSTACKS = new WeakMap<Catalogue, ReadonlyMap<PlacedParam, string>>();

function haystacksOf(text: Catalogue): ReadonlyMap<PlacedParam, string> {
	let found = HAYSTACKS.get(text);
	if (!found) {
		found = new Map(
			PLACEMENTS.map((placed) => {
				const { label, summary, aliases } = paramTexts(text, placed.step, placed.key);
				const words = [
					label,
					summary,
					placed.key,
					...(aliases ?? []),
					placed.group.id ? text.groups[placed.group.id] : '',
					text.topics[placed.topic.id]
				];
				return [placed, normalise(words.filter(Boolean).join(' \u0000 '))];
			})
		);
		HAYSTACKS.set(text, found);
	}
	return found;
}

/**
 * The parameters matching a query, in panel order: a substring of the label,
 * summary, key, aliases, group or topic in the language given, ignoring case and accents. Empty for
 * a query shorter than `MIN_QUERY`.
 */
export function searchParams(query: string, text: Catalogue): PlacedParam[] {
	const needle = normalise(query.trim());
	if (needle.length < MIN_QUERY) return [];
	const haystacks = haystacksOf(text);
	return PLACEMENTS.filter((placed) => haystacks.get(placed)!.includes(needle));
}
