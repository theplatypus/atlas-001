import { crc32, inflateSync } from 'node:zlib';

export interface ReadPng {
	width: number;
	height: number;
	greys: Uint16Array;
	text: Record<string, string>;
}

/**
 * Reads a 16-bit greyscale PNG as its specification says, with none of the
 * code that writes ours: any filter, any number of data chunks, and every
 * checksum.
 */
export function readPng16(file: Uint8Array): ReadPng {
	const bytes = Buffer.from(file);
	if (bytes.subarray(0, 8).toString('latin1') !== '\x89PNG\r\n\x1a\n') throw new Error('Not a PNG');
	const text: Record<string, string> = {};
	const data: Buffer[] = [];
	let width = 0;
	let height = 0;
	let type = '';
	for (let at = 8; type !== 'IEND';) {
		const length = bytes.readUInt32BE(at);
		type = bytes.toString('latin1', at + 4, at + 8);
		const body = bytes.subarray(at + 8, at + 8 + length);
		if (crc32(bytes.subarray(at + 4, at + 8 + length)) !== bytes.readUInt32BE(at + 8 + length)) {
			throw new Error(`Wrong checksum of ${type}`);
		}
		if (type === 'IHDR') {
			width = body.readUInt32BE(0);
			height = body.readUInt32BE(4);
			if (body.subarray(8).toString('hex') !== '1000000000') throw new Error('Not 16-bit grey');
		} else if (type === 'tEXt') {
			const [key, value] = body.toString('latin1').split('\0');
			text[key!] = value!;
		} else if (type === 'IDAT') data.push(body);
		at += 12 + length;
	}
	const raw = inflateSync(Buffer.concat(data));
	const stride = 2 * width;
	if (raw.length !== height * (stride + 1)) throw new Error('Wrong amount of data');
	const out = Buffer.alloc(height * stride);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)]!;
		for (let i = 0; i < stride; i++) {
			const at = y * stride + i;
			const a = i >= 2 ? out[at - 2]! : 0;
			const b = y > 0 ? out[at - stride]! : 0;
			const c = i >= 2 && y > 0 ? out[at - stride - 2]! : 0;
			const p = a + b - c;
			const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
			const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
			const guess = [0, a, b, (a + b) >> 1, paeth][filter];
			if (guess === undefined) throw new Error(`Unknown filter ${filter}`);
			out[at] = raw[y * (stride + 1) + 1 + i]! + guess;
		}
	}
	const greys = new Uint16Array(width * height);
	for (let i = 0; i < greys.length; i++) greys[i] = out.readUInt16BE(2 * i);
	return { width, height, greys, text };
}
