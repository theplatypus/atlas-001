/**
 * Deterministic named random streams.
 *
 * `Math.random()` must never appear in generation code. Every stream is derived
 * from `worldSeed + stepName (+ entityId)` so a stage can be recomputed on its
 * own and still produce byte-identical results.
 */

/** cyrb128: string -> four 32-bit seed words. */
export function hashString(str: string): [number, number, number, number] {
	let h1 = 1779033703;
	let h2 = 3144134277;
	let h3 = 1013904242;
	let h4 = 2773480762;
	for (let i = 0; i < str.length; i++) {
		const k = str.charCodeAt(i);
		h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
		h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
		h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
		h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
	}
	h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
	h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
	h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
	h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
	return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

/** Stable 32-bit hex digest of a string, used for provenance hashes. */
export function digestString(str: string): string {
	const [a, b, c, d] = hashString(str);
	return [a, b, c, d].map((n) => n.toString(16).padStart(8, '0')).join('');
}

/** Structure-independent digest of any JSON-compatible value. */
export function digestJson(value: unknown): string {
	return digestString(stableStringify(value));
}

export function stableStringify(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
	const obj = value as Record<string, unknown>;
	const keys = Object.keys(obj).sort();
	return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export interface Rng {
	/** Uniform float in [0, 1). */
	next(): number;
	/** Uniform integer in [0, maxExclusive). */
	int(maxExclusive: number): number;
	/** Uniform float in [min, max). */
	range(min: number, max: number): number;
	/** Standard normal deviate (Box-Muller). */
	normal(): number;
}

/** sfc32 — small, fast, good statistical quality, fully deterministic. */
export function createRng(seedWords: [number, number, number, number]): Rng {
	let [a, b, c, d] = seedWords;
	const next = (): number => {
		a >>>= 0;
		b >>>= 0;
		c >>>= 0;
		d >>>= 0;
		let t = (a + b) | 0;
		a = b ^ (b >>> 9);
		b = (c + (c << 3)) | 0;
		c = (c << 21) | (c >>> 11);
		d = (d + 1) | 0;
		t = (t + d) | 0;
		c = (c + t) | 0;
		return (t >>> 0) / 4294967296;
	};
	// Discard the first outputs so low-entropy seeds decorrelate.
	for (let i = 0; i < 12; i++) next();
	return {
		next,
		int: (maxExclusive) => Math.floor(next() * maxExclusive),
		range: (min, max) => min + next() * (max - min),
		normal: () => {
			const u = 1 - next();
			const v = next();
			return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
		}
	};
}

export function rngFromString(seed: string): Rng {
	return createRng(hashString(seed));
}

/** Namespaced RNG factory bound to a single world seed. */
export class RngSource {
	constructor(private readonly worldSeed: string) {}

	forStep(step: string): Rng {
		return rngFromString(`${this.worldSeed}::${step}`);
	}

	forEntity(step: string, entityId: string): Rng {
		return rngFromString(`${this.worldSeed}::${step}::${entityId}`);
	}

	/** Namespace label shown in the pipeline UI. */
	namespaceFor(step: string): string {
		return `${this.worldSeed}::${step}`;
	}
}
