/**
 * The eight ways out of a cell, by direction code.
 *
 * The codes are stored ("flow direction" is a field of them), so their numbers
 * never change. Code 0 means "no outflow" and is deliberately a zero offset.
 * Only the grids read the offsets: everything else asks its grid for a
 * neighbour.
 */
export const DIRECTION_ROW = [0, -1, -1, -1, 0, 0, 1, 1, 1] as const;
export const DIRECTION_COL = [0, -1, 0, 1, -1, 1, -1, 0, 1] as const;

/** The codes of the four neighbours sharing a side: west, east, the row before, the row after. */
export const SIDES = [4, 5, 2, 7] as const;

/** Whether a direction code leads across a corner. */
export function isDiagonal(d: number): boolean {
	return d === 1 || d === 3 || d === 6 || d === 8;
}
