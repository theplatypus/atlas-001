import type { Catalogue } from '$i18n/en.js';

/** Any attribute the world stores, for the inspector's raw lists. */
export function writeAttribute(text: Catalogue, value: unknown): string {
	if (typeof value === 'number') return text.numbers.plain(value, 4);
	if (Array.isArray(value)) {
		return text.numbers.series(value.map((v) => writeAttribute(text, v)));
	}
	if (value && typeof value === 'object') {
		return Object.entries(value as Record<string, unknown>)
			.map(([key, v]) => `${text.attribute(key)} ${writeAttribute(text, v)}`)
			.join(' · ');
	}
	return text.word(String(value));
}
