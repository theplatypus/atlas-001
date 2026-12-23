/**
 * Integer hashing for the skeleton: a value in [0, 1) from a seed word and a
 * few integers, the same on every thread. It is what keeps a point where it
 * is when the points around it change, so it must depend on nothing else.
 */
export function hashInts(seed: number, a: number, b = 0, c = 0, d = 0): number {
	return hashFrom(hashPrefix(seed, a, b, c), d);
}

/** All of `hashInts` but its last integer: for several values at one place. */
export function hashPrefix(seed: number, a: number, b: number, c: number): number {
	let h = seed ^ 0x9e3779b9;
	h = mixWord(h ^ Math.imul(a | 0, 0x85ebca6b));
	h = mixWord(h ^ Math.imul(b | 0, 0xc2b2ae35));
	return mixWord(h ^ Math.imul(c | 0, 0x27d4eb2f));
}

/** `hashInts` from its prefix and its last integer. */
export function hashFrom(prefix: number, d: number): number {
	return (mixWord(prefix ^ Math.imul(d | 0, 0x165667b1)) >>> 0) / 4294967296;
}

function mixWord(value: number): number {
	let h = value | 0;
	h ^= h >>> 16;
	h = Math.imul(h, 0x7feb352d);
	h ^= h >>> 15;
	h = Math.imul(h, 0x846ca68b);
	h ^= h >>> 16;
	return h;
}
