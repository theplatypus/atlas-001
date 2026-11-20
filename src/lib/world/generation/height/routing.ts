import type { WorldExtent } from '../../model/types.js';
import { gridGeometry } from '../gridGeometry.js';
import type { GridGeometry } from '../gridGeometry.js';
import { priorityFlood, receiverOf, steepestDescent, stepLength } from '../flow/computeFlow.js';
import type { RoutingGrid } from '../flow/computeFlow.js';

/** Metres along a degree of arc (radius 6371 km), as the rest of the world measures. */
export const METRES_PER_DEGREE = 111_195;
/** The flow stage's defaults, so the height kernel routes water exactly as the rivers will run. */
const FILL_EPSILON = 0.01;
const DRAIN_AT_BORDER = true;
const WANDER = 1;

/** Water routed over the ground once: who drains where, and in what order. */
export interface Routing {
	/** Cells receivers first: non-decreasing filled height. */
	order: Int32Array;
	/** How many cells of `order` the flood reached. */
	reached: number;
	/** The land cell each land cell drains to, or -1: sea, an outlet, or not reached. */
	receiver: Int32Array;
	/** D8 code of each cell's way down, 0 for none. */
	direction: Float32Array;
}

/**
 * Routes water over a height field the way the flow stage does - filling
 * depressions from the coast, then steepest descent with the flow stage's
 * jitter - for the height kernel's erosion passes, which route many times.
 * Its buffers are reused from one routing to the next.
 */
export interface Router {
	readonly grid: RoutingGrid;
	readonly geometry: GridGeometry;
	/** Each cell's area in square metres. */
	readonly area: Float64Array;
	route(data: Float32Array): Routing;
	/** Metres from a cell to its receiver, along its way down. */
	distance(i: number): number;
	/**
	 * Totals along the routing: each reached land cell's own amount plus
	 * everything handed on to it. With `clamp`, a total below zero hands on
	 * nothing: what melts or soaks away does not take from what comes after.
	 */
	accumulate(own: ArrayLike<number>, out: Float64Array, clamp?: boolean): Float64Array;
}

export function createRouter(
	extent: WorldExtent,
	width: number,
	height: number,
	landMask: Float32Array,
	seed: number
): Router {
	const geometry = gridGeometry(extent, width, height);
	const grid: RoutingGrid = { ...geometry, width, height, landMask };
	const cells = width * height;
	const area = new Float64Array(cells);
	for (let row = 0; row < height; row++) {
		const cellArea =
			geometry.cellWidth[row]! * geometry.cellHeight * METRES_PER_DEGREE * METRES_PER_DEGREE;
		area.fill(cellArea, row * width, (row + 1) * width);
	}
	const direction = new Float32Array(cells);
	const receiver = new Int32Array(cells);
	let routing: Routing = { order: new Int32Array(0), reached: 0, receiver, direction };

	return {
		grid,
		geometry,
		area,
		route(data) {
			const { filled, order, reached } = priorityFlood(
				grid,
				data,
				FILL_EPSILON,
				DRAIN_AT_BORDER,
				true
			);
			steepestDescent(grid, filled, WANDER, seed, direction);
			receiver.fill(-1);
			for (let k = 0; k < reached; k++) {
				const i = order[k]!;
				if (landMask[i]! >= 0.5) receiver[i] = receiverOf(grid, i, direction[i]!);
			}
			routing = { order, reached, receiver, direction };
			return routing;
		},
		distance(i) {
			return stepLength(geometry, (i / width) | 0, direction[i]!) * METRES_PER_DEGREE;
		},
		accumulate(own, out, clamp = false) {
			const { order, reached } = routing;
			for (let k = 0; k < reached; k++) {
				const i = order[k]!;
				out[i] = landMask[i]! >= 0.5 ? own[i]! : 0;
			}
			// The flood's order is non-decreasing filled height: replayed
			// backwards, every cell hands its total on before its receiver does.
			for (let k = reached - 1; k >= 0; k--) {
				const i = order[k]!;
				if (clamp && out[i]! < 0) out[i] = 0;
				const r = receiver[i]!;
				if (r >= 0) out[r] = out[r]! + out[i]!;
			}
			return out;
		}
	};
}
