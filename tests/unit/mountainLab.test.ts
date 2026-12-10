import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
	LAB_JOINS,
	LAB_N,
	generateLab,
	labDefaultCurves,
	labLine,
	labSpline
} from '../../src/lib/world/skeleton/lab/mountainLab.js';

/** The experiment's digest: each round(h × 1e6) as int32 LE, row-major. */
function digest(heights: Float64Array): string {
	const bytes = new DataView(new ArrayBuffer(heights.length * 4));
	heights.forEach((h, i) => bytes.setInt32(i * 4, Math.round(h * 1_000_000), true));
	return createHash('sha256').update(new Uint8Array(bytes.buffer)).digest('hex');
}

describe('mountain-lab reference', () => {
	it('reproduces the experiment bit for bit', () => {
		const h = generateLab(4317, labDefaultCurves(), 5, 0.75);
		expect(h.length).toBe(LAB_N * LAB_N);
		const at = (col: number, row: number) => h[row * LAB_N + col];
		expect(at(0, 0)).toBe(0.13239075719074556);
		expect(at(180, 180)).toBe(0.07212902044637733);
		expect(at(80, 226)).toBe(0.022634762993214288);
		expect(at(359, 359)).toBe(0.1697813061044994);
		expect(digest(h)).toBe('9a96394209aead614d68b985a30fd3d0faec4cdfd59804d33800191b962a9aeb');
	});

	it('keeps every anchor in place and every confluence shared', () => {
		const curves = labDefaultCurves();
		for (const seed of [4317, 1, 99_999]) {
			for (const variation of [0, 0.5, 1]) {
				curves.forEach((anchors, k) => {
					const line = labLine(anchors, k, seed, variation);
					anchors.forEach((anchor, a) => expect(line[64 * a]).toEqual(anchor));
				});
			}
		}
		LAB_JOINS.forEach((join, k) => {
			if (!join) return;
			expect(curves[k]![0]).toEqual(curves[join[0]]![join[1]]);
		});
	});

	it('bends the curves between anchors with the seed, and not at variation 0', () => {
		const anchors = labDefaultCurves()[0]!;
		const a = labLine(anchors, 0, 1, 0.75);
		const b = labLine(anchors, 0, 2, 0.75);
		expect(a[32]).not.toEqual(b[32]);
		expect(labLine(anchors, 0, 1, 0)).toEqual(labSpline(anchors));
	});
});
