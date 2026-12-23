import { describe, expect, it } from 'vitest';
import { gaussianBlur } from '../../src/lib/world/generation/vector/smooth.js';
import { chamferNearest } from '../../src/lib/world/generation/distanceField.js';
import type { DistanceOptions } from '../../src/lib/world/generation/distanceField.js';
import { hypot } from '../../src/lib/world/geometry/hypot.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';

/**
 * The kernels rewritten for speed in relief-skeleton 10.2 must give the same
 * results to the last bit as before: each is checked here against the code
 * it replaced, kept below as it was.
 */

const INF = 1e20;

/** A field mostly zero, with `density` of its cells set: a boundary or a coast. */
function field(seed: string, width: number, height: number, density: number): Float32Array {
	const rng = rngFromString(seed);
	const values = new Float32Array(width * height);
	for (let i = 0; i < values.length; i++) if (rng.next() < density) values[i] = rng.next() * 2 - 1;
	return values;
}

function sameBits(a: Float32Array | Int32Array, b: Float32Array | Int32Array): void {
	expect(a.length).toBe(b.length);
	const ua = new Uint32Array(a.buffer, a.byteOffset, a.length);
	const ub = new Uint32Array(b.buffer, b.byteOffset, b.length);
	let differ = 0;
	for (let i = 0; i < ua.length; i++) if (ua[i] !== ub[i]) differ++;
	expect(differ).toBe(0);
}

describe('the Gaussian blur', () => {
	const cases = [
		{ width: 97, height: 61, sigma: 8.7, density: 0.05 },
		{ width: 97, height: 61, sigma: 1.5, density: 0.6 },
		{ width: 64, height: 40, sigma: 3, density: 1 },
		{ width: 64, height: 40, sigma: 2, density: 0 },
		// Narrower than the kernel: every column reads an edge.
		{ width: 9, height: 12, sigma: 4, density: 0.3 }
	];
	for (const { width, height, sigma, density } of cases)
		for (const wrapX of [false, true])
			it(`matches the old blur on ${width} x ${height}, sigma ${sigma}, ${density * 100}% set, ${wrapX ? 'wrapped' : 'clamped'}`, () => {
				const values = field(`blur-${width}-${sigma}-${density}`, width, height, density);
				const expected = referenceBlur(values, width, height, sigma, wrapX);
				sameBits(gaussianBlur(values, width, height, sigma, wrapX), expected);
				// Read at a few cells only, those cells are the same too.
				const at = [0, width - 1, (height >> 1) * width + 3, values.length - 1];
				const sparse = gaussianBlur(values, width, height, sigma, wrapX, at);
				for (const i of at) expect(sparse[i]).toBe(expected[i]);
			});
});

describe('the nearest seed', () => {
	for (const wrapX of [false, true])
		for (const perRow of [false, true])
			it(`matches the old chamfer, ${wrapX ? 'wrapped' : 'bounded'}, ${perRow ? 'cells narrowing by row' : 'square cells'}`, () => {
				const width = 83;
				const height = 47;
				const rng = rngFromString(`nearest-${wrapX}-${perRow}`);
				const seeds = new Uint8Array(width * height);
				for (let i = 0; i < seeds.length; i++) seeds[i] = rng.next() < 0.01 ? 1 : 0;
				const cellWidth = perRow
					? Float64Array.from(
							{ length: height },
							(_, r) => 0.2 + Math.cos(((r - height / 2) / height) * 2.8)
						)
					: 0.7;
				const options: DistanceOptions = { width, height, cellWidth, cellHeight: 0.9, wrapX };
				const expected = referenceNearest((i) => seeds[i] === 1, options);
				const actual = chamferNearest((i) => seeds[i] === 1, options);
				sameBits(actual.distance, expected.distance);
				sameBits(actual.source, expected.source);
			});
});

// --- the code these replaced, as it was -------------------------------------

function referenceBlur(
	values: Float32Array,
	width: number,
	height: number,
	sigma: number,
	wrapX: boolean
): Float32Array {
	if (!(sigma > 0)) return values.slice();
	const radius = Math.max(1, Math.ceil(sigma * 2.5));
	const kernel = new Float64Array(radius * 2 + 1);
	let total = 0;
	for (let k = -radius; k <= radius; k++) {
		kernel[k + radius] = Math.exp(-(k * k) / (2 * sigma * sigma));
		total += kernel[k + radius]!;
	}
	for (let k = 0; k < kernel.length; k++) kernel[k] = kernel[k]! / total;

	const across = new Float32Array(values.length);
	// Only the columns within reach of an edge need wrapping or clamping; the
	// rest read straight across, which is most of the grid and most of the time.
	const edge = (col: number): number =>
		wrapX ? ((col % width) + width) % width : Math.min(Math.max(col, 0), width - 1);
	for (let row = 0; row < height; row++) {
		const base = row * width;
		for (let col = 0; col < width; col++) {
			let sum = 0;
			if (col >= radius && col < width - radius) {
				for (let k = -radius; k <= radius; k++)
					sum += values[base + col + k]! * kernel[k + radius]!;
			} else {
				for (let k = -radius; k <= radius; k++)
					sum += values[base + edge(col + k)]! * kernel[k + radius]!;
			}
			across[base + col] = sum;
		}
	}
	const out = new Float32Array(values.length);
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			let sum = 0;
			for (let k = -radius; k <= radius; k++) {
				const r = Math.min(Math.max(row + k, 0), height - 1);
				sum += across[r * width + col]! * kernel[k + radius]!;
			}
			out[row * width + col] = sum;
		}
	}
	return out;
}

function referenceNearest(
	isSeed: (index: number) => boolean,
	options: DistanceOptions
): { distance: Float32Array; source: Int32Array } {
	const { width, height, cellHeight, wrapX = false } = options;
	const widthAt = (row: number): number =>
		typeof options.cellWidth === 'number' ? options.cellWidth : options.cellWidth[row]!;
	const dy = cellHeight;
	const dist = new Float32Array(width * height);
	const source = new Int32Array(width * height).fill(-1);
	for (let i = 0; i < dist.length; i++) {
		if (isSeed(i)) {
			dist[i] = 0;
			source[i] = i;
		} else {
			dist[i] = INF;
		}
	}
	const shift = (col: number, by: number): number => {
		const next = col + by;
		if (next >= 0 && next < width) return next;
		if (!wrapX) return -1;
		return (next + width) % width;
	};
	const relax = (row: number, col: number, forward: boolean): void => {
		const i = row * width + col;
		if (dist[i] === 0) return;
		let best = dist[i]!;
		let from = source[i]!;
		const consider = (j: number, step: number): void => {
			const candidate = dist[j]! + step;
			if (candidate < best) {
				best = candidate;
				from = source[j]!;
			}
		};
		const dx = widthAt(row);
		const near = shift(col, forward ? -1 : 1);
		if (near >= 0) consider(row * width + near, dx);
		const otherRow = forward ? row - 1 : row + 1;
		if (otherRow >= 0 && otherRow < height) {
			const dd = Math.hypot((dx + widthAt(otherRow)) / 2, dy);
			const base = otherRow * width;
			consider(base + col, dy);
			const left = shift(col, -1);
			const right = shift(col, 1);
			if (left >= 0) consider(base + left, dd);
			if (right >= 0) consider(base + right, dd);
		}
		dist[i] = best;
		source[i] = from;
	};
	const rounds = wrapX ? 2 : 1;
	for (let round = 0; round < rounds; round++) {
		for (let row = 0; row < height; row++) {
			for (let col = 0; col < width; col++) relax(row, col, true);
		}
		for (let row = height - 1; row >= 0; row--) {
			for (let col = width - 1; col >= 0; col--) relax(row, col, false);
		}
	}
	return { distance: dist, source };
}

describe('the two-argument hypotenuse', () => {
	it('is Math.hypot to the last bit', () => {
		const rng = rngFromString('hypot');
		let differ = 0;
		for (let i = 0; i < 1_000_000; i++) {
			// Sizes from far below a cell to far beyond a world, of either sign.
			const a = (rng.next() * 2 - 1) * 10 ** (rng.next() * 24 - 12);
			const b = (rng.next() * 2 - 1) * 10 ** (rng.next() * 24 - 12);
			if (!Object.is(hypot(a, b), Math.hypot(a, b))) differ++;
		}
		expect(differ).toBe(0);
	});

	it('agrees at the ends of the range', () => {
		const ends = [0, -0, 1, -1, 5e-324, 1e-200, 1e200, Infinity, -Infinity];
		for (const a of ends)
			for (const b of ends) expect(Object.is(hypot(a, b), Math.hypot(a, b))).toBe(true);
		expect(hypot(NaN, 1)).toBeNaN();
		expect(hypot(0, NaN)).toBeNaN();
	});
});
