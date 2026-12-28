import { damaged, newer, notWorld } from './worldFileError.js';

/**
 * The binary world file: a header and compressed chunks.
 *
 *   8 bytes   89 57 42 57 0D 0A 1A 0A   ("\x89WBW\r\n\x1a\n")
 *   u32 LE    format version
 *   u32 LE    header length in bytes
 *   header    gzip(JSON), with the table of the chunks
 *   chunks    gzip(bytes), one after another
 *
 * The magic number works as PNG's does: its first byte is not text, and its
 * line endings show a file that went through a text conversion. Everything
 * after the preamble is gzip, whose checksum tells a damaged chunk from a
 * whole one, through the streams built into browsers and Node.
 *
 * This module knows nothing of worlds: what the header says and what the
 * chunks hold is the serializer's business.
 */
export const MAGIC = Uint8Array.of(0x89, 0x57, 0x42, 0x57, 0x0d, 0x0a, 0x1a, 0x0a);

/** Version 1 is the JSON document. */
export const CONTAINER_VERSION = 2;

const PREAMBLE_BYTES = MAGIC.length + 8;

/** How a chunk's bytes were rearranged before they were compressed. */
export type ChunkFilter = 'none' | 'shuffle4';

/** What the header's table says of one chunk. */
export interface ChunkEntry {
	name: string;
	/** Bytes from the end of the header to the chunk. */
	offset: number;
	/** Compressed length in bytes. */
	length: number;
	filter: ChunkFilter;
	/** Whatever the serializer needs to read the chunk back. */
	info?: Record<string, unknown>;
}

/** A chunk to write. Its bytes are already filtered. */
export interface ChunkInput {
	name: string;
	filter: ChunkFilter;
	bytes: Uint8Array;
	info?: Record<string, unknown>;
}

export interface Container {
	header: Record<string, unknown>;
	chunks: ChunkEntry[];
	/** A chunk's bytes, decompressed and with its filter undone. */
	read(entry: ChunkEntry): Promise<Uint8Array<ArrayBuffer>>;
}

/** Whether a file starts as a binary world file does. */
export function hasMagic(bytes: Uint8Array): boolean {
	return bytes.length >= MAGIC.length && MAGIC.every((b, i) => bytes[i] === b);
}

/**
 * Writes a container. The chunks are compressed one at a time, and `chunks`
 * is emptied along the way, so their raw bytes can be freed as it goes.
 */
export async function packContainer(
	header: Record<string, unknown>,
	chunks: ChunkInput[]
): Promise<Uint8Array<ArrayBuffer>> {
	const table: ChunkEntry[] = [];
	const bodies: Uint8Array[] = [];
	let offset = 0;
	for (let chunk = chunks.shift(); chunk; chunk = chunks.shift()) {
		const { name, filter, bytes, info } = chunk;
		const body = await gzip(bytes);
		table.push({ name, offset, length: body.length, filter, ...(info ? { info } : {}) });
		bodies.push(body);
		offset += body.length;
	}
	const head = await gzip(encodeText(stringifyExact({ ...header, chunks: table })));

	const file = new Uint8Array(PREAMBLE_BYTES + head.length + offset);
	file.set(MAGIC);
	const view = new DataView(file.buffer);
	view.setUint32(MAGIC.length, CONTAINER_VERSION, true);
	view.setUint32(MAGIC.length + 4, head.length, true);
	file.set(head, PREAMBLE_BYTES);
	let at = PREAMBLE_BYTES + head.length;
	for (const body of bodies) {
		file.set(body, at);
		at += body.length;
	}
	return file;
}

/** Reads a container's header; its chunks are read when asked for. */
export async function openContainer(bytes: Uint8Array): Promise<Container> {
	if (!hasMagic(bytes)) throw notWorld();
	if (bytes.length < PREAMBLE_BYTES) throw unreadable('header');
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const version = view.getUint32(MAGIC.length, true);
	if (version > CONTAINER_VERSION) throw newer(version, CONTAINER_VERSION);
	// Version 1 never had this header.
	if (version !== CONTAINER_VERSION) throw unreadable('header');
	const start = PREAMBLE_BYTES + view.getUint32(MAGIC.length + 4, true);
	const { chunks, ...header } = await intact('header', async () => {
		const text = decodeText(await gunzip(slice(bytes, PREAMBLE_BYTES, start)));
		return parseExact(text) as Record<string, unknown> & { chunks: ChunkEntry[] };
	});
	if (!Array.isArray(chunks)) throw unreadable('header');
	return {
		header,
		chunks,
		read: (entry) =>
			intact(`chunk "${entry.name}"`, async () => {
				const from = start + entry.offset;
				const raw = await gunzip(slice(bytes, from, from + entry.length));
				return entry.filter === 'shuffle4' ? unshuffle4(raw) : raw;
			})
	};
}

/** A part of the file, or an error when the file ends before it does. */
function slice(bytes: Uint8Array, from: number, to: number): Uint8Array {
	if (!(from >= 0 && to >= from && to <= bytes.length)) throw new Error('cut short');
	return bytes.subarray(from, to);
}

function unreadable(what: string, cause?: unknown): Error {
	return damaged(`its ${what} cannot be read`, cause);
}

/** Runs `read`, naming the part of the file it was reading if it fails. */
export async function intact<T>(what: string, read: () => T | Promise<T>): Promise<T> {
	try {
		return await read();
	} catch (cause) {
		throw unreadable(what, cause);
	}
}

// --- compression -----------------------------------------------------------

function gzip(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
	return through(bytes, new CompressionStream('gzip'));
}

function gunzip(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
	return through(bytes, new DecompressionStream('gzip'));
}

async function through(
	bytes: Uint8Array,
	stream: CompressionStream | DecompressionStream
): Promise<Uint8Array<ArrayBuffer>> {
	const source = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();
	return new Uint8Array(await new Response(source.pipeThrough(stream)).arrayBuffer());
}

/**
 * Splits 32-bit values into four planes, byte k of every value in plane k.
 * Neighbouring cells share their sign, exponent and leading digits, which
 * then lie side by side, and compress about a fifth smaller.
 */
export function shuffle4(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
	const count = wordsIn(bytes);
	const out = new Uint8Array(bytes.length);
	for (let plane = 0; plane < 4; plane++) {
		const at = plane * count;
		for (let i = 0; i < count; i++) out[at + i] = bytes[4 * i + plane]!;
	}
	return out;
}

/** The inverse of `shuffle4`. */
export function unshuffle4(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
	const count = wordsIn(bytes);
	const out = new Uint8Array(bytes.length);
	for (let plane = 0; plane < 4; plane++) {
		const at = plane * count;
		for (let i = 0; i < count; i++) out[4 * i + plane] = bytes[at + i]!;
	}
	return out;
}

function wordsIn(bytes: Uint8Array): number {
	if (bytes.length % 4 !== 0) throw new Error('not a whole number of 32-bit values');
	return bytes.length / 4;
}

// --- text ------------------------------------------------------------------

export function encodeText(text: string): Uint8Array<ArrayBuffer> {
	return new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
}

export function decodeText(bytes: Uint8Array): string {
	return new TextDecoder().decode(bytes);
}

/** Stands for a number JSON cannot write, as `{"$num": "-0"}`. */
const SPECIAL = '$num';

function isSpecial(v: unknown): v is number {
	return typeof v === 'number' && (Object.is(v, -0) || !Number.isFinite(v));
}

function hasSpecial(v: unknown): boolean {
	if (typeof v !== 'object' || v === null) return isSpecial(v);
	if (Array.isArray(v)) return v.some(hasSpecial);
	for (const key in v) if (hasSpecial((v as Record<string, unknown>)[key])) return true;
	return false;
}

/**
 * JSON that keeps every number: `-0`, `NaN` and the infinities are tagged,
 * where plain JSON writes 0 or null. Looking for them first is much cheaper
 * than running a replacer over a planet's graphs, which hold none.
 */
export function stringifyExact(value: unknown): string {
	if (!hasSpecial(value)) return JSON.stringify(value);
	return JSON.stringify(value, (_key, v: unknown) =>
		isSpecial(v) ? { [SPECIAL]: Object.is(v, -0) ? '-0' : String(v) } : v
	);
}

/** The inverse of `stringifyExact`. */
export function parseExact(text: string): unknown {
	// Inside a string the quotes would be escaped, so this finds only tags.
	if (!text.includes(`{"${SPECIAL}":`)) return JSON.parse(text);
	return JSON.parse(text, (_key, v: unknown) => {
		if (typeof v !== 'object' || v === null || !(SPECIAL in v)) return v;
		return Number(v[SPECIAL]);
	});
}
