/**
 * 3D value noise in [-1, 1), the lab's 2D noise lifted to three dimensions so
 * that it can be read on the sphere: no seam at the antimeridian, no pinch at
 * the poles. The same on every thread.
 */
export function valueNoise3(x: number, y: number, z: number, seed: number): number {
	const i = Math.floor(x);
	const j = Math.floor(y);
	const k = Math.floor(z);
	let u = x - i;
	let v = y - j;
	let w = z - k;
	u = u * u * (3 - 2 * u);
	v = v * v * (3 - 2 * v);
	w = w * w * (3 - 2 * w);
	// Each corner's hash mixes one term per axis: computed once each.
	const i0 = Math.imul(i, HASH_I);
	const i1 = Math.imul(i + 1, HASH_I);
	const j0 = Math.imul(j, HASH_J);
	const j1 = Math.imul(j + 1, HASH_J);
	const k0 = seed ^ Math.imul(k, HASH_K);
	const k1 = seed ^ Math.imul(k + 1, HASH_K);
	const a = lerp(mix(k0 ^ i0 ^ j0), mix(k0 ^ i1 ^ j0), u);
	const b = lerp(mix(k0 ^ i0 ^ j1), mix(k0 ^ i1 ^ j1), u);
	const c = lerp(mix(k1 ^ i0 ^ j0), mix(k1 ^ i1 ^ j0), u);
	const d = lerp(mix(k1 ^ i0 ^ j1), mix(k1 ^ i1 ^ j1), u);
	return lerp(lerp(a, b, v), lerp(c, d, v), w);
}

/** The lab's 2D value noise, for coordinates along a curve. */
export function valueNoise2(x: number, y: number, seed: number): number {
	const i = Math.floor(x);
	const j = Math.floor(y);
	let u = x - i;
	let v = y - j;
	u = u * u * (3 - 2 * u);
	v = v * v * (3 - 2 * v);
	const i0 = Math.imul(i, HASH_I);
	const i1 = Math.imul(i + 1, HASH_I);
	const j0 = seed ^ Math.imul(j, HASH_J);
	const j1 = seed ^ Math.imul(j + 1, HASH_J);
	const a = lerp(mix(j0 ^ i0), mix(j0 ^ i1), u);
	const b = lerp(mix(j1 ^ i0), mix(j1 ^ i1), u);
	return lerp(a, b, v);
}

function lerp(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

const HASH_I = 374761393;
const HASH_J = 668265263;
const HASH_K = 1440662683;

/** A corner's hash, from `seed ^ i·HASH_I ^ j·HASH_J ^ k·HASH_K`, to [-1, 1). */
function mix(h: number): number {
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}
