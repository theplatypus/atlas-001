import { language } from '$i18n/language.svelte.js';

/** The language of the last visit is back before the first text is drawn. */
export const load = (): Promise<void> => language.restore();
