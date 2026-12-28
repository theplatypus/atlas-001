import type { Position } from '../../geometry/geometry.js';
import { flatGround } from './ground.js';
import { hypot } from '../../geometry/hypot.js';

const { lengthBetween, pointAt } = flatGround(0);

/** How fast a branch leaves its channel: sideways, per unit of length down it. */
export const BRANCH_SPREADS = [0.5, 0.35, 0.7, 0.25];
/** The same on a delta lobe, which is short and has the sea on three sides. */
export const LOBE_SPREADS = [...BRANCH_SPREADS, 1, 1.4, 2];
/** A branch finds the sea within this many times the length of its channel, or not at all. */
export const BRANCH_REACH = 1.4;
/** The same on a lobe, wider than the short channel across it is long. */
export const LOBE_BRANCH_REACH = 3;
/** Over this many cells from the apex, a branch still runs nearly along the channel. */
const PEEL_CELLS = 1.5;

/**
 * A delta's side branch: the channel as drawn, pushed sideways, more and
 * more with distance from the apex, until it reaches the sea. It follows the
 * channel's bends, so it never cuts across it. None if it finds no sea within
 * `reach` times the channel's length. Worked out on a flat map: of the world,
 * or of the ground round the delta.
 *
 * @param channel the river's own line, from the apex to its mouth
 * @param spread how fast it leaves the channel, positive to its left
 */
export function deltaBranch(
	channel: Position[],
	spread: number,
	cell: number,
	land: (p: Position) => number,
	reach = BRANCH_REACH
): Position[] | undefined {
	const total = lengthBetween(channel, 0, channel.length - 1);
	if (!(total > 0)) return undefined;
	const along = [0];
	for (let i = 1; i < channel.length; i++) {
		along.push(along[i - 1]! + lengthBetween(channel, i - 1, i));
	}
	/** The channel `s` from the apex; past its mouth, straight on the way it was heading. */
	const at = (s: number): Position => {
		if (s > total) {
			const back = Math.min(total, 0.75 * cell);
			const [x, y] = channel[channel.length - 1]!;
			const [px, py] = at(total - back);
			return [x + ((x - px) / back) * (s - total), y + ((y - py) / back) * (s - total)];
		}
		let i = 1;
		while (i < along.length - 1 && along[i]! < s) i++;
		const length = along[i]! - along[i - 1]!;
		return pointAt(channel, i - 1 + (length > 0 ? Math.min(1, (s - along[i - 1]!) / length) : 0));
	};
	const line: Position[] = [channel[0]!];
	const step = cell / 4;
	for (let s = step; s <= reach * total; s += step) {
		// Sideways from the way the channel runs over a couple of cells, not
		// from each of its bends, which would fold the branch over itself.
		const [ax, ay] = at(Math.max(0, s - cell));
		const [bx, by] = at(s + cell);
		const length = hypot(bx - ax, by - ay) || 1;
		const push = spread * s * Math.min(1, s / (PEEL_CELLS * cell));
		const [x, y] = at(s);
		const p: Position = [x - ((by - ay) / length) * push, y + ((bx - ax) / length) * push];
		line.push(p);
		if (s > 0.4 * total && land(p) < 0.5) return line;
	}
	return undefined;
}
