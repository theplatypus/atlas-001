import type { Catalogue } from '$i18n/en.js';
import { footprintOf, presetMatching } from '$world/model/world.js';
import type { SavedWorld } from './savedWorlds.js';

/** A saved world's size and when it last changed, as in "Region (60 x 40) · Dec 28, 2026, 6:45 PM". */
export function describeSaved(text: Catalogue, { extent, changedAt }: SavedWorld): string {
	const { numbers, savedWorlds, world } = text;
	const preset = presetMatching(extent);
	const { width, height } = footprintOf(extent);
	const size =
		(preset && world.sizes[preset]) ??
		savedWorlds.customSize(numbers.plain(width, 1), numbers.plain(height, 1));
	return `${size} · ${numbers.moment(new Date(changedAt))}`;
}
