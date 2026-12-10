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
	const a = lerp(hash3(i, j, k, seed), hash3(i + 1, j, k, seed), u);
	const b = lerp(hash3(i, j + 1, k, seed), hash3(i + 1, j + 1, k, seed), u);
	const c = lerp(hash3(i, j, k + 1, seed), hash3(i + 1, j, k + 1, seed), u);
	const d = lerp(hash3(i, j + 1, k + 1, seed), hash3(i + 1, j + 1, k + 1, seed), u);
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
	const a = lerp(hash3(i, j, 0, seed), hash3(i + 1, j, 0, seed), u);
	const b = lerp(hash3(i, j + 1, 0, seed), hash3(i + 1, j + 1, 0, seed), u);
	return lerp(a, b, v);
}

function lerp(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

function hash3(i: number, j: number, k: number, seed: number): number {
	let h = seed ^ Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}
