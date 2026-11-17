/**
 * A fresh seed for a world nobody has asked for by name.
 *
 * Words rather than a number, so a seed is easy to read back, share and type
 * again: the same seed always makes the same world. Picking it is the one
 * random choice outside the generator, and it is made once - everything after
 * follows from the seed.
 */
// prettier-ignore
const FIRST = [
	'amber', 'ashen', 'azure', 'boreal', 'cobalt', 'coral', 'crimson', 'dusky', 'emerald',
	'frosted', 'gilded', 'hollow', 'iron', 'jade', 'misty', 'molten', 'northern', 'ochre',
	'pale', 'quiet', 'russet', 'salt', 'silver', 'stone', 'sunken', 'tidal', 'umber',
	'verdant', 'wild', 'windy'
];
// prettier-ignore
const SECOND = [
	'archipelago', 'basin', 'bay', 'cape', 'cliffs', 'coast', 'delta', 'dunes', 'fen',
	'fjord', 'glacier', 'gulf', 'harbour', 'heath', 'highlands', 'isles', 'lagoon', 'marches',
	'mesa', 'moor', 'peaks', 'plains', 'reach', 'ridge', 'shoals', 'steppe', 'strait',
	'tundra', 'vale', 'wastes'
];

export function randomSeed(random: () => number = Math.random): string {
	const pick = (words: string[]) => words[Math.floor(random() * words.length)]!;
	return `${pick(FIRST)}-${pick(SECOND)}-${Math.floor(random() * 100)}`;
}
