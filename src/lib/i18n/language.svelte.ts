import { en } from './en.js';
import type { Catalogue } from './en.js';
import type { LanguageId } from './numbers.js';

/** The languages on offer, each named in itself. */
export const LANGUAGES: readonly { id: LanguageId; name: string; flag: string }[] = [
	{ id: 'en', name: 'English', flag: '🇬🇧' },
	{ id: 'fr', name: 'Français', flag: '🇫🇷' }
];

const STORED_AS = 'atlas-001:language';

/** English comes with the app; the others are fetched when chosen. */
const LOADERS: Record<LanguageId, () => Promise<Catalogue>> = {
	en: () => Promise.resolve(en),
	fr: async () => (await import('./fr.js')).fr
};

/**
 * The language the interface is in, and its texts.
 *
 * Whatever reads `language.text` in a component or an effect follows the
 * choice. It is English until another is chosen, whatever the browser prefers,
 * and has nothing to do with the world: no file or edit knows of it.
 */
class Language {
	#text = $state.raw<Catalogue>(en);
	#asked: LanguageId = 'en';

	get text(): Catalogue {
		return this.#text;
	}

	get id(): LanguageId {
		return this.#text.id;
	}

	/** Changes the language and remembers it. Fails, changing nothing, if it cannot be fetched. */
	async choose(id: LanguageId): Promise<void> {
		this.#asked = id;
		const text = await LOADERS[id]();
		// Another choice was made while this one loaded.
		if (this.#asked !== id) return;
		this.#text = text;
		if (typeof document !== 'undefined') document.documentElement.lang = id;
		try {
			localStorage.setItem(STORED_AS, id);
		} catch {
			// Storage is refused in some private windows: the choice lasts as long as the page.
		}
	}

	/** Goes back to the language chosen on an earlier visit, before anything is drawn. */
	async restore(): Promise<void> {
		try {
			const stored = localStorage.getItem(STORED_AS);
			if (LANGUAGES.some((l) => l.id === stored)) await this.choose(stored as LanguageId);
		} catch {
			// Nothing stored, or its texts cannot be fetched: English.
		}
	}
}

export const language = new Language();
