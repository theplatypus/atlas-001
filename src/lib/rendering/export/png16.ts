/**
 * Writes 16-bit greyscale PNG files, which a browser's own encoder cannot:
 * it writes 8 bits a channel.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Rows are filtered and compressed so many at a time. */
const ROWS_AT_ONCE = 64;
/** The filter that keeps each byte as its difference from the pixel to the left. */
const FILTER_SUB = 1;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c;
});

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(data.length + 12);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8);
	let crc = 0xffffffff;
	const end = data.length + 8;
	for (let i = 4; i < end; i++) crc = CRC_TABLE[(crc ^ out[i]!) & 255]! ^ (crc >>> 8);
	view.setUint32(end, (crc ^ 0xffffffff) >>> 0);
	return out;
}

export interface Grey16 {
	width: number;
	height: number;
	/** Writes the greys of a row, 0 to 65535, into `out`; rows are asked for from the top. */
	row(y: number, out: Uint16Array): void;
	/** Texts kept inside the file: Latin-1, under keys of at most 79 characters. */
	text?: Record<string, string>;
}

/** The parts of the PNG file, in order. */
export async function encodeGrey16({
	width,
	height,
	row,
	text = {}
}: Grey16): Promise<Uint8Array<ArrayBuffer>[]> {
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	header[8] = 16; // Bits a sample; the zeros after it say grey, deflate, not interlaced.
	const parts = [Uint8Array.from(SIGNATURE), chunk('IHDR', header)];
	for (const [key, value] of Object.entries(text)) {
		parts.push(
			chunk(
				'tEXt',
				Uint8Array.from(`${key}\0${value}`, (c) => c.charCodeAt(0))
			)
		);
	}

	let y = 0;
	const greys = new Uint16Array(width);
	const rows = new ReadableStream<BufferSource>({
		pull(controller) {
			const count = Math.min(ROWS_AT_ONCE, height - y);
			const stride = 1 + 2 * width;
			const bytes = new Uint8Array(count * stride);
			for (let r = 0; r < count; r++) {
				row(y++, greys);
				let at = r * stride;
				bytes[at++] = FILTER_SUB;
				let left = 0;
				for (let x = 0; x < width; x++) {
					const grey = greys[x]!;
					bytes[at++] = (grey >> 8) - (left >> 8);
					bytes[at++] = (grey & 255) - (left & 255);
					left = grey;
				}
			}
			controller.enqueue(bytes);
			if (y === height) controller.close();
		}
	});
	const reader = rows.pipeThrough(new CompressionStream('deflate')).getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		parts.push(chunk('IDAT', value));
	}
	parts.push(chunk('IEND', new Uint8Array(0)));
	return parts;
}
