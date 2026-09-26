import type { Rng } from './rng.js';

/**
 * Gradient noise primitives.
 *
 * Implemented here rather than pulled from a package so the permutation table
 * is seeded from the world's own deterministic RNG: the same world seed must
 * produce the same terrain on every machine and every run. These functions are
 * pure numeric code over plain numbers, which is exactly the shape a Rust/WASM
 * replacement would take.
 */

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

/** 12 gradient directions, the standard simplex set projected to 2D. */
const GRAD2 = new Float64Array([
	1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0, -1
]);

export type Noise2D = (x: number, y: number) => number;

/**
 * 2D simplex noise seeded from a deterministic stream.
 *
 * Output is in roughly [-1, 1].
 */
export function createNoise2D(rng: Rng): Noise2D {
	const p = new Uint8Array(256);
	for (let i = 0; i < 256; i++) p[i] = i;
	// Fisher-Yates driven by the world RNG, so the table is reproducible.
	for (let i = 255; i > 0; i--) {
		const j = rng.int(i + 1);
		const tmp = p[i]!;
		p[i] = p[j]!;
		p[j] = tmp;
	}
	const perm = new Uint8Array(512);
	const permMod12 = new Uint8Array(512);
	for (let i = 0; i < 512; i++) {
		perm[i] = p[i & 255]!;
		permMod12[i] = perm[i]! % 12;
	}

	return (x: number, y: number): number => {
		const s = (x + y) * F2;
		const i = Math.floor(x + s);
		const j = Math.floor(y + s);
		const t = (i + j) * G2;
		const x0 = x - (i - t);
		const y0 = y - (j - t);

		const i1 = x0 > y0 ? 1 : 0;
		const j1 = x0 > y0 ? 0 : 1;

		const x1 = x0 - i1 + G2;
		const y1 = y0 - j1 + G2;
		const x2 = x0 - 1 + 2 * G2;
		const y2 = y0 - 1 + 2 * G2;

		const ii = i & 255;
		const jj = j & 255;

		let n = 0;
		let t0 = 0.5 - x0 * x0 - y0 * y0;
		if (t0 > 0) {
			const g = permMod12[ii + perm[jj]!]! * 2;
			t0 *= t0;
			n += t0 * t0 * (GRAD2[g]! * x0 + GRAD2[g + 1]! * y0);
		}
		let t1 = 0.5 - x1 * x1 - y1 * y1;
		if (t1 > 0) {
			const g = permMod12[ii + i1 + perm[jj + j1]!]! * 2;
			t1 *= t1;
			n += t1 * t1 * (GRAD2[g]! * x1 + GRAD2[g + 1]! * y1);
		}
		let t2 = 0.5 - x2 * x2 - y2 * y2;
		if (t2 > 0) {
			const g = permMod12[ii + 1 + perm[jj + 1]!]! * 2;
			t2 *= t2;
			n += t2 * t2 * (GRAD2[g]! * x2 + GRAD2[g + 1]! * y2);
		}
		return 70 * n;
	};
}

const F3 = 1 / 3;
const G3 = 1 / 6;

/** 12 gradient directions on the edges of a cube, the standard simplex set. */
const GRAD3 = new Float64Array([
	1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1,
	0, 1, -1, 0, -1, -1
]);

export type Noise3D = (x: number, y: number, z: number) => number;

/**
 * 3D simplex noise seeded from a deterministic stream.
 *
 * Needed for planets: sampling a sphere embedded in 3D is what makes the field
 * continuous across the antimeridian and free of the longitudinal smearing a
 * lat/lon grid produces at the poles.
 */
export function createNoise3D(rng: Rng): Noise3D {
	const p = new Uint8Array(256);
	for (let i = 0; i < 256; i++) p[i] = i;
	for (let i = 255; i > 0; i--) {
		const j = rng.int(i + 1);
		const tmp = p[i]!;
		p[i] = p[j]!;
		p[j] = tmp;
	}
	const perm = new Uint8Array(512);
	const permMod12 = new Uint8Array(512);
	for (let i = 0; i < 512; i++) {
		perm[i] = p[i & 255]!;
		permMod12[i] = perm[i]! % 12;
	}

	return (x: number, y: number, z: number): number => {
		const s = (x + y + z) * F3;
		const i = Math.floor(x + s);
		const j = Math.floor(y + s);
		const k = Math.floor(z + s);
		const t = (i + j + k) * G3;
		const x0 = x - (i - t);
		const y0 = y - (j - t);
		const z0 = z - (k - t);

		let i1: number, j1: number, k1: number;
		let i2: number, j2: number, k2: number;
		if (x0 >= y0) {
			if (y0 >= z0) {
				i1 = 1;
				j1 = 0;
				k1 = 0;
				i2 = 1;
				j2 = 1;
				k2 = 0;
			} else if (x0 >= z0) {
				i1 = 1;
				j1 = 0;
				k1 = 0;
				i2 = 1;
				j2 = 0;
				k2 = 1;
			} else {
				i1 = 0;
				j1 = 0;
				k1 = 1;
				i2 = 1;
				j2 = 0;
				k2 = 1;
			}
		} else {
			if (y0 < z0) {
				i1 = 0;
				j1 = 0;
				k1 = 1;
				i2 = 0;
				j2 = 1;
				k2 = 1;
			} else if (x0 < z0) {
				i1 = 0;
				j1 = 1;
				k1 = 0;
				i2 = 0;
				j2 = 1;
				k2 = 1;
			} else {
				i1 = 0;
				j1 = 1;
				k1 = 0;
				i2 = 1;
				j2 = 1;
				k2 = 0;
			}
		}

		const x1 = x0 - i1 + G3;
		const y1 = y0 - j1 + G3;
		const z1 = z0 - k1 + G3;
		const x2 = x0 - i2 + 2 * G3;
		const y2 = y0 - j2 + 2 * G3;
		const z2 = z0 - k2 + 2 * G3;
		const x3 = x0 - 1 + 3 * G3;
		const y3 = y0 - 1 + 3 * G3;
		const z3 = z0 - 1 + 3 * G3;

		const ii = i & 255;
		const jj = j & 255;
		const kk = k & 255;
		let n = 0;

		let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
		if (t0 > 0) {
			const g = permMod12[ii + perm[jj + perm[kk]!]!]! * 3;
			t0 *= t0;
			n += t0 * t0 * (GRAD3[g]! * x0 + GRAD3[g + 1]! * y0 + GRAD3[g + 2]! * z0);
		}
		let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
		if (t1 > 0) {
			const g = permMod12[ii + i1 + perm[jj + j1 + perm[kk + k1]!]!]! * 3;
			t1 *= t1;
			n += t1 * t1 * (GRAD3[g]! * x1 + GRAD3[g + 1]! * y1 + GRAD3[g + 2]! * z1);
		}
		let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
		if (t2 > 0) {
			const g = permMod12[ii + i2 + perm[jj + j2 + perm[kk + k2]!]!]! * 3;
			t2 *= t2;
			n += t2 * t2 * (GRAD3[g]! * x2 + GRAD3[g + 1]! * y2 + GRAD3[g + 2]! * z2);
		}
		let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
		if (t3 > 0) {
			const g = permMod12[ii + 1 + perm[jj + 1 + perm[kk + 1]!]!]! * 3;
			t3 *= t3;
			n += t3 * t3 * (GRAD3[g]! * x3 + GRAD3[g + 1]! * y3 + GRAD3[g + 2]! * z3);
		}
		return 32 * n;
	};
}

export interface FbmParams {
	octaves: number;
	/** Base frequency, in cycles per world unit. */
	frequency: number;
	persistence: number;
	lacunarity: number;
}

/** Fractal Brownian motion, normalized to roughly [-1, 1]. */
export function fbm2D(noise: Noise2D, x: number, y: number, params: FbmParams): number {
	let amplitude = 1;
	let frequency = params.frequency;
	let sum = 0;
	let norm = 0;
	const octaves = Math.max(1, Math.floor(params.octaves));
	for (let octave = 0; octave < octaves; octave++) {
		sum += amplitude * noise(x * frequency, y * frequency);
		norm += amplitude;
		amplitude *= params.persistence;
		frequency *= params.lacunarity;
	}
	return norm > 0 ? sum / norm : 0;
}

/**
 * Ridged multifractal, normalized to roughly [0, 1].
 *
 * Folding the noise around zero turns smooth hills into sharp crests, which is
 * what makes mountain ranges read as ranges.
 */
export function ridged2D(noise: Noise2D, x: number, y: number, params: FbmParams): number {
	let amplitude = 1;
	let frequency = params.frequency;
	let sum = 0;
	let norm = 0;
	const octaves = Math.max(1, Math.floor(params.octaves));
	for (let octave = 0; octave < octaves; octave++) {
		const ridge = 1 - Math.abs(noise(x * frequency, y * frequency));
		sum += amplitude * ridge * ridge;
		norm += amplitude;
		amplitude *= params.persistence;
		frequency *= params.lacunarity;
	}
	return norm > 0 ? sum / norm : 0;
}

export function clamp(value: number, min: number, max: number): number {
	return value < min ? min : value > max ? max : value;
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
	if (edge1 === edge0) return value < edge0 ? 0 : 1;
	const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
	return t * t * (3 - 2 * t);
}

export function mix(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

/**
 * Quantises a value into flat treads joined by steep risers.
 *
 * This is what produces plateaus: without it every point of the terrain sits on
 * some slope, because noise is continuous everywhere.
 */
export function terrace(value: number, steps: number, strength: number): number {
	if (strength <= 0 || steps < 2) return value;
	const scaled = value * steps;
	const index = Math.floor(scaled);
	const fraction = scaled - index;
	const stepped = (index + smoothstep(0.4, 0.75, fraction)) / steps;
	return clamp(mix(value, stepped, strength), 0, 1);
}

/** Map roughly-[-1,1] noise into [0,1]. */
export function toUnit(value: number): number {
	return clamp((value + 1) * 0.5, 0, 1);
}
