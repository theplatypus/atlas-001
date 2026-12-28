import { SIDES } from '../../../src/lib/world/fields/directions.js';
import { gridOf } from '../../../src/lib/world/fields/grid.js';
import type { GridSpec } from '../../../src/lib/world/fields/grid.js';
import { FIELD_LAKES } from '../../../src/lib/world/model/types.js';
import type { World } from '../../../src/lib/world/model/types.js';

/**
 * How many pieces each lake lies in, by the number the lake field gives it:
 * cells that share a side are one piece, across the antimeridian too. Cells
 * that only touch at a corner are drawn apart, so they count apart.
 */
export function lakePieces(lakes: ArrayLike<number>, spec: GridSpec): Map<number, number> {
	const grid = gridOf(spec);
	const seen = new Uint8Array(lakes.length);
	const pieces = new Map<number, number>();
	for (let start = 0; start < lakes.length; start++) {
		const lake = lakes[start]!;
		if (seen[start] || lake === 0) continue;
		pieces.set(lake, (pieces.get(lake) ?? 0) + 1);
		seen[start] = 1;
		const stack = [start];
		while (stack.length > 0) {
			const i = stack.pop()!;
			for (const d of SIDES) {
				const j = grid.neighbour(i, d);
				if (j < 0 || seen[j] || lakes[j] !== lake) continue;
				seen[j] = 1;
				stack.push(j);
			}
		}
	}
	return pieces;
}

/** The lakes of a world that lie in more than one piece, by their number in the lake field. */
export function lakesInPieces(world: World): [number, number][] {
	const field = world.fields.require(FIELD_LAKES);
	return [...lakePieces(field.data, field.grid.spec)].filter(([, pieces]) => pieces > 1);
}
