import { convert } from '../../fields/adapters.js';
import { gridOf } from '../../fields/grid.js';
import { computeWater } from '../water/computeWater.js';
import type { ClimateDrainage, ClimateInput } from './types.js';

/**
 * Which cells stand under open water, given a first rainfall: 1 in a lake,
 * 0 elsewhere, on the climate's own grid.
 *
 * The climate runs before the water stage, which reads it, so it cannot be
 * told where the lakes are. It works them out by the water stage's own rule,
 * over the same drainage, from the rain there would be with no lake at all;
 * the water stage settles them again from the final climate. The two agree on
 * a region, less so on a continent: the rain a lake adds can make it overflow,
 * cut through its rim and drain. More rounds do not settle that. A lake can only be as large as the water reaching it allows, so the
 * whole balance runs, not the filling of basins alone. A salt flat is dry,
 * and gives the air nothing.
 */
export function estimateLakes(
	input: ClimateInput,
	drainage: ClimateDrainage,
	rainfall: Float32Array,
	evaporation: Float32Array
): Uint8Array {
	// The water runs on the ground's own grid, where the climate has another.
	const own = gridOf(input.grid);
	const { ground } = drainage;
	const { grid, height, landMask } = ground ?? input;
	const on = gridOf(grid);
	const read = (values: Float32Array) => (ground ? convert(values, own, on, 'smooth') : values);
	const { lake, lakes } = computeWater({
		grid,
		direction: drainage.direction,
		elevation: height,
		filled: drainage.filled,
		landMask,
		precipitation: read(rainfall),
		evaporation: read(evaporation),
		params: drainage.params
	});
	const wet = new Uint8Array(lake.length);
	for (let i = 0; i < lake.length; i++) {
		if (lake[i]! >= 0 && lakes[lake[i]!]!.kind !== 'playa') wet[i] = 1;
	}
	return ground ? Uint8Array.from(convert(wet, on, own, 'nearest')) : wet;
}
