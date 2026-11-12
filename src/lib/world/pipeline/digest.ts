import type Graph from 'graphology';
import type { ScalarField } from '../fields/scalarField.js';

/**
 * Content digests for provenance. Not cryptographic.
 *
 * A digest has to identify content - the same graph built twice must agree,
 * any change must show - while running dozens of times per pipeline over
 * artifacts measured in megabytes. Both kinds of artifact are therefore read
 * value by value into a running hash rather than serialised to text first.
 */

/**
 * Four-lane running hash over 32-bit words, with the finaliser of the cyrb128
 * string hash the RNG already uses, so digests read like the rest.
 */
class Hasher {
	#h1 = 1779033703;
	#h2 = 3144134277;
	#h3 = 1013904242;
	#h4 = 2773480762;
	readonly #scratch = new DataView(new ArrayBuffer(8));

	word(k: number): void {
		this.#h1 = this.#h2 ^ Math.imul(this.#h1 ^ k, 597399067);
		this.#h2 = this.#h3 ^ Math.imul(this.#h2 ^ k, 2869860233);
		this.#h3 = this.#h4 ^ Math.imul(this.#h3 ^ k, 951274213);
		this.#h4 = this.#h1 ^ Math.imul(this.#h4 ^ k, 2716044179);
	}

	/** Every value carries a type tag, so 1, "1", [1] and {"0": 1} all differ. */
	value(v: unknown): void {
		if (v === null) return this.word(0x6e756c6c);
		switch (typeof v) {
			case 'undefined':
				return this.word(0x756e6466);
			case 'boolean':
				return this.word(v ? 0x74727565 : 0x66616c73);
			case 'number':
				// Exact bits, so values that print alike but differ still differ.
				this.word(0x6e756d62);
				this.#scratch.setFloat64(0, v);
				this.word(this.#scratch.getUint32(0));
				return this.word(this.#scratch.getUint32(4));
			case 'string':
				return this.string(v);
			case 'object': {
				if (Array.isArray(v)) {
					this.word(0x61727279);
					this.word(v.length);
					for (const item of v) this.value(item);
					return;
				}
				// Keys sorted, so the same attributes written in a different
				// order - as patches and edits do - give the same digest.
				const record = v as Record<string, unknown>;
				const keys = Object.keys(record).sort();
				this.word(0x6f626a65);
				this.word(keys.length);
				for (const key of keys) {
					this.string(key);
					this.value(record[key]);
				}
				return;
			}
			default:
				return this.string(String(v));
		}
	}

	string(s: string): void {
		this.word(0x73747269);
		this.word(s.length);
		for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
	}

	digest(): string {
		let h1 = this.#h1;
		let h2 = this.#h2;
		let h3 = this.#h3;
		let h4 = this.#h4;
		h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
		h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
		h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
		h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
		return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0]
			.map((n) => n.toString(16).padStart(8, '0'))
			.join('');
	}
}

/**
 * Digest of a graph's whole content: its kind, its own attributes, and every
 * node and edge with theirs, in the graph's own order.
 *
 * Read straight off the graph. The previous route - export to an object,
 * serialise that to sorted JSON, hash the text - built three megabytes of
 * string for the regions graph of a planet each time, and was a tenth of the
 * pipeline's running time.
 */
export function digestGraph(graph: Graph): string {
	const hash = new Hasher();
	hash.string(graph.type);
	hash.value(graph.multi);
	hash.value(graph.allowSelfLoops);
	hash.value(graph.getAttributes());
	hash.word(graph.order);
	graph.forEachNode((node, attributes) => {
		hash.string(node);
		hash.value(attributes);
	});
	hash.word(graph.size);
	graph.forEachEdge((edge, attributes, source, target, _s, _t, undirected) => {
		hash.string(edge);
		hash.string(source);
		hash.string(target);
		hash.value(undirected);
		hash.value(attributes);
	});
	return hash.digest();
}

/**
 * Digest of a field's dimensions and every value in it, read as raw words.
 *
 * Over the values rather than a summary: this used to hash only the width,
 * height, minimum and maximum, so two different terrains sharing a range were
 * recorded as the same input.
 */
export function digestField(field: ScalarField): string {
	// Inlined rather than fed through the hasher a word at a time: a planet's
	// field is over a million words, it is hashed a score of times per run,
	// and the per-word call was three quarters of the cost.
	const words = new Uint32Array(field.data.buffer, field.data.byteOffset, field.data.length);
	let h1 = 1779033703 ^ field.width;
	let h2 = 3144134277 ^ field.height;
	for (let i = 0; i < words.length; i++) {
		const k = words[i]!;
		h1 = Math.imul(h1 ^ k, 597399067);
		h2 = Math.imul(h2 ^ k ^ (h1 >>> 15), 2869860233);
	}
	const hash = new Hasher();
	hash.word(field.width);
	hash.word(field.height);
	hash.word(words.length);
	hash.word(h1);
	hash.word(h2);
	return hash.digest();
}
