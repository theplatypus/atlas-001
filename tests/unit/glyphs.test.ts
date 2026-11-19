import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PbfReader } from 'pbf';

interface Glyph {
	id: number;
	bitmap: Uint8Array;
	width: number;
	height: number;
	left: number;
	top: number;
	advance: number;
}

/** Decodes a MapLibre glyph file: one font stack, its name, range and glyphs. */
function decode(data: Uint8Array) {
	const stacks: { name: string; range: string; glyphs: Glyph[] }[] = [];
	new PbfReader(data).readFields((tag, _, pbf) => {
		if (tag !== 1) return;
		const stack = { name: '', range: '', glyphs: [] as Glyph[] };
		pbf.readMessage((t, s, p) => {
			if (t === 1) s.name = p.readString();
			else if (t === 2) s.range = p.readString();
			else if (t === 3) {
				const g = { bitmap: new Uint8Array(0) } as Glyph;
				p.readMessage((f, glyph, q) => {
					if (f === 1) glyph.id = q.readVarint();
					else if (f === 2) glyph.bitmap = q.readBytes();
					else if (f === 3) glyph.width = q.readVarint();
					else if (f === 4) glyph.height = q.readVarint();
					else if (f === 5) glyph.left = q.readSVarint();
					else if (f === 6) glyph.top = q.readSVarint();
					else if (f === 7) glyph.advance = q.readVarint();
				}, g);
				s.glyphs.push(g);
			}
		}, stack);
		stacks.push(stack);
	}, null);
	return stacks;
}

describe('bundled glyphs', () => {
	const stacks = decode(new Uint8Array(readFileSync('static/glyphs/Noto Sans Regular/0-255.pbf')));

	it('hold one font stack, Noto Sans Regular, for codepoints 0 to 255', () => {
		expect(stacks).toHaveLength(1);
		expect(stacks[0]!.name).toBe('Noto Sans Regular');
		expect(stacks[0]!.range).toBe('0-255');
		for (const g of stacks[0]!.glyphs) {
			expect(g.id).toBeGreaterThanOrEqual(0);
			expect(g.id).toBeLessThanOrEqual(255);
			// The SDF bitmap has a 3-pixel border all round, as MapLibre reads it.
			expect(g.bitmap.length).toBe((g.width + 6) * (g.height + 6));
		}
	});

	it('draw every digit, the only characters contour labels use', () => {
		const byId = new Map(stacks[0]!.glyphs.map((g) => [g.id, g]));
		for (let id = 48; id <= 57; id++) {
			const g = byId.get(id);
			expect(g, String.fromCharCode(id)).toBeDefined();
			expect(g!.width).toBeGreaterThan(0);
			expect(g!.height).toBeGreaterThan(10);
			expect(g!.advance).toBeGreaterThan(0);
			expect(g!.bitmap.length).toBe((g!.width + 6) * (g!.height + 6));
			// Ink: the inside of the shape is coded above the edge value.
			expect(Math.max(...g!.bitmap)).toBeGreaterThan(192);
		}
		// Digits share one advance, as tabular figures, so heights line up.
		expect(new Set([...Array(10).keys()].map((k) => byId.get(48 + k)!.advance)).size).toBe(1);
	});
});
