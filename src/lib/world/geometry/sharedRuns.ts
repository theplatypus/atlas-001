import type { Position } from './geometry.js';
import { positionKey, samePosition } from './simplify.js';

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
	if (turn > 0 && (reachesPole(ringA) || reachesPole(ringB)))
		return runsRoundPole(ringA, ringB, turn);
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

/** Whether a ring is that of the region holding a pole: closed by way of the pole itself. */
const reachesPole = (ring: Position[]): boolean => ring.some(([, y]) => Math.abs(y) === 90);

/**
 * The same where a region holds a pole. Its ring is cut open along a meridian,
 * from a vertex that some neighbour has too: their border is on both sides of
 * the cut, a turn apart, and is put together again.
 */
function runsRoundPole(ringA: Position[], ringB: Position[], turn: number): Position[][] {
	const onB = new Set<string>();
	for (const [x, y] of ringB)
		if (Math.abs(y) !== 90)
			for (const shift of [0, turn, -turn]) onB.add(positionKey(x + shift, y));
	const open = ringA.slice(0, -1);
	const start = open.findIndex(([x, y]) => !onB.has(positionKey(x, y)));
	if (start < 0) return [ringA.slice()];
	const runs: Position[][] = [];
	let run: Position[] = [];
	for (let k = 1; k <= open.length; k++) {
		const [x, y] = open[(start + k) % open.length]!;
		// The way to the pole and back is no border, and does not end one.
		if (Math.abs(y) === 90) continue;
		if (!onB.has(positionKey(x, y))) {
			if (run.length > 1) runs.push(run);
			run = [];
			continue;
		}
		const last = run.at(-1);
		const near = last ? x - turn * Math.round((x - last[0]) / turn) : x;
		// The vertex the ring is cut at is there twice.
		if (last && positionKey(near, y) === positionKey(...last)) continue;
		run.push([near, y]);
	}
	if (run.length > 1) runs.push(run);
	return runs;
}

/**
 * Runs broken where a ring holding a pole is cut open, for whoever places them
 * back in that ring: each piece lies on one side of the cut. As they were when
 * neither ring holds a pole.
 */
export function brokenAtCut(runs: Position[][], rings: Position[][], turn: number): Position[][] {
	const cuts = rings.filter(reachesPole).map((ring) => ring[0]!);
	if (cuts.length === 0) return runs;
	const atCut = ([x, y]: Position): boolean =>
		cuts.some((cut) =>
			samePosition([cut[0] + turn * Math.round((x - cut[0]) / turn), cut[1]], [x, y])
		);
	return runs.flatMap((run) => {
		const pieces: Position[][] = [];
		let from = 0;
		for (let i = 1; i < run.length; i++) {
			if (i < run.length - 1 && !atCut(run[i]!)) continue;
			pieces.push(run.slice(from, i + 1));
			from = i;
		}
		return pieces;
	});
}
