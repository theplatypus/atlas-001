/**
 * `Math.hypot(a, b)` to the last bit, in a third of the time.
 *
 * V8 calls out to a routine that takes any number of arguments, on every
 * call. This is the same arithmetic for two: both divided by the larger, the
 * root of their squares, scaled back. `Math.sqrt(a * a + b * b)` is not: it
 * differs in the last bit in about a third of calls, which would change
 * worlds saved before. `tests/unit/exactKernels.test.ts` compares the two.
 */
export function hypot(a: number, b: number): number {
	const x = Math.abs(a);
	const y = Math.abs(b);
	const most = x > y ? x : y;
	// Adding keeps a NaN.
	if (most === 0) return x + y;
	if (x === Infinity || y === Infinity) return Infinity;
	const p = x / most;
	const q = y / most;
	return Math.sqrt(p * p + q * q) * most;
}
