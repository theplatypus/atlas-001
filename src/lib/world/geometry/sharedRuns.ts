import type { Position } from './geometry.js';
import { positionKey } from './simplify.js';

/**
 * The border two regions share, as drawn: the runs of one region's ring whose
 * vertices are also on the other's, in the first ring's order.
 *
 * Both rings carry the same curved border, built from the same pair of
 * regions and quantized the same way, so the shared stretch matches vertex for
 * vertex. On a planet the rings run continuously across the antimeridian, so
 * the other ring is also tried shifted a turn (`turn` degrees, 360 on a
 * planet, 0 otherwise) either way.
 *
 * A turn added to a longitude can miss the stored sum by the last bit, far
 * enough from the antimeridian: only a ring round a pole, or nearly, runs that
 * far. "stored" compares at the stored precision, and misses none; "exact"
 * is how planets built on the flat map were made, which it keeps as they were.
 */
export function sharedRuns(
	ringA: Position[],
	ringB: Position[],
	turn: number,
	compare: 'stored' | 'exact' = 'stored'
): Position[][] {
	const key = compare === 'stored' ? positionKey : (x: number, y: number) => `${x},${y}`;
	for (const shift of turn > 0 ? [0, turn, -turn] : [0]) {
		const onB = new Set(ringB.map(([x, y]) => key(x + shift, y)));
		const inside = ringA.slice(0, -1).map(([x, y]) => onB.has(key(x, y)));
		const n = inside.length;
		if (!inside.some(Boolean)) continue;
		// Start just after a vertex not on the border, so no run is split.
		const start = inside.indexOf(false);
		if (start < 0) return [ringA.slice()];
		const runs: Position[][] = [];
		let run: Position[] = [];
		for (let k = 1; k <= n; k++) {
			const i = (start + k) % n;
			if (inside[i]) run.push(ringA[i]!);
			else {
				if (run.length > 1) runs.push(run);
				run = [];
			}
		}
		if (run.length > 1) runs.push(run);
		if (runs.length > 0) return runs;
	}
	return [];
}
