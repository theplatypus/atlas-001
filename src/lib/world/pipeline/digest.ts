import type Graph from 'graphology';
import type { ScalarField } from '../fields/scalarField.js';
import type { Geometry, Position } from '../geometry/geometry.js';

/**
 * Content digests for provenance. Not cryptographic.
 *
 * A digest has to identify content - the same graph built twice must agree,
 * any change must show - while running dozens of times per pipeline over
 * artifacts measured in megabytes. Both kinds of artifact are therefore read
 * value by value into a running hash rather than serialised to text first.
 */

const numberBits = new DataView(new ArrayBuffer(8));

/** The keys of the last record hashed, as it listed them and sorted. */
let lastKeys: string[] = [];
let lastSorted: string[] = [];

/**
 * A record's keys, sorted, without those set to undefined. The nodes and
 * edges of a graph mostly share their keys: they are sorted once a run.
 */
function sortedKeys(record: Record<string, unknown>): string[] {
	const keys = Object.keys(record);
	let same = keys.length === lastKeys.length;
	for (let k = 0; k < keys.length; k++) {
		if (record[keys[k]!] === undefined)
			return keys.filter((key) => record[key] !== undefined).sort();
		if (same && keys[k] !== lastKeys[k]) same = false;
	}
	if (!same) {
		lastKeys = keys;
		lastSorted = [...keys].sort();
	}
	return lastSorted;
}

/**
 * Four-lane running hash over 32-bit words, with the finaliser of the cyrb128
 * string hash the RNG already uses, so digests read like the rest.
 */
class Hasher {
	#h1 = 1779033703;
	#h2 = 3144134277;
	#h3 = 1013904242;
	#h4 = 2773480762;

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
				numberBits.setFloat64(0, v);
				this.word(numberBits.getUint32(0));
				return this.word(numberBits.getUint32(4));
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
				// A key set to undefined is left out, as a saved world leaves it
				// out: stages clear an attribute that way, and it reads the same.
				const record = v as Record<string, unknown>;
				const keys = sortedKeys(record);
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
		// `word`, written out: ids and keys are most of what is hashed.
		let h1 = this.#h1;
		let h2 = this.#h2;
		let h3 = this.#h3;
		let h4 = this.#h4;
		for (let i = 0; i < s.length; i++) {
			const k = s.charCodeAt(i);
			h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
			h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
			h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
			h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
		}
		this.#h1 = h1;
		this.#h2 = h2;
		this.#h3 = h3;
		this.#h4 = h4;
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

/**
 * Digest of a set of geometries: each one's id, its type, and every
 * coordinate's exact bits, in the order given.
 *
 * Coordinates go the way of a field's values - copied into one flat buffer per
 * ring and read as raw words in a single loop - since a planet's region,
 * coast and contour outlines run to hundreds of thousands of positions and
 * the regions are an input to half the stages.
 */
export function digestGeometries(entries: Iterable<readonly [string, Geometry]>): string {
	const hash = new Hasher();
	let count = 0;
	for (const [id, geometry] of entries) {
		count += 1;
		hash.string(id);
		shape(hash, geometry);
	}
	hash.word(count);
	return hash.digest();
}

/**
 * Digest of map features: each one's id, shape and properties, in the order
 * given. Equal for two collections that a map would draw alike.
 */
export function digestFeatures(
	features: Iterable<{ id: string; geometry: Geometry; properties: Record<string, unknown> }>
): string {
	const hash = new Hasher();
	let count = 0;
	for (const { id, geometry, properties } of features) {
		count += 1;
		hash.string(id);
		shape(hash, geometry);
		hash.value(properties);
	}
	hash.word(count);
	return hash.digest();
}

function shape(hash: Hasher, geometry: Geometry): void {
	hash.string(geometry.type);
	switch (geometry.type) {
		case 'Point':
			positions(hash, [geometry.coordinates]);
			break;
		case 'LineString':
			positions(hash, geometry.coordinates);
			break;
		case 'MultiLineString':
		case 'Polygon':
			hash.word(geometry.coordinates.length);
			for (const ring of geometry.coordinates) positions(hash, ring);
			break;
		case 'MultiPolygon':
			hash.word(geometry.coordinates.length);
			for (const polygon of geometry.coordinates) {
				hash.word(polygon.length);
				for (const ring of polygon) positions(hash, ring);
			}
			break;
	}
}

/** Reused across rings and calls; grown, never shrunk. */
let coordinateBuffer = new Float64Array(1024);

function positions(hash: Hasher, list: readonly Position[]): void {
	const n = list.length * 2;
	if (coordinateBuffer.length < n) coordinateBuffer = new Float64Array(n * 2);
	const buffer = coordinateBuffer;
	for (let i = 0; i < list.length; i++) {
		const position = list[i]!;
		buffer[2 * i] = position[0];
		buffer[2 * i + 1] = position[1];
	}
	const words = new Uint32Array(buffer.buffer, 0, n * 2);
	let h1 = 1779033703 ^ n;
	let h2 = 3144134277;
	for (let i = 0; i < words.length; i++) {
		const k = words[i]!;
		h1 = Math.imul(h1 ^ k, 597399067);
		h2 = Math.imul(h2 ^ k ^ (h1 >>> 15), 2869860233);
	}
	hash.word(list.length);
	hash.word(h1);
	hash.word(h2);
}

/** One digest standing for several, in the order given. */
export function digestParts(parts: readonly string[]): string {
	const hash = new Hasher();
	hash.word(parts.length);
	for (const part of parts) hash.string(part);
	return hash.digest();
}
