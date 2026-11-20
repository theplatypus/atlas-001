import type { WorldExtent } from '../../model/types.js';
import { gridGeometry } from '../gridGeometry.js';
import { priorityFlood, receiverOf, steepestDescent, stepLength } from '../flow/computeFlow.js';
import type { RoutingGrid } from '../flow/computeFlow.js';

/** Metres along a degree of arc (radius 6371 km), as the rest of the world measures. */
const METRES_PER_DEGREE = 111_195;
/** The flow stage's defaults, so erosion routes water exactly as the rivers will run. */
const FILL_EPSILON = 0.01;
const DRAIN_AT_BORDER = true;
const WANDER = 1;
/**
 * Erosion's work at strength 1, `K · Δt` over the whole run: how far a cell
 * draining only itself, one cell above its receiver, moves towards it. The
 * stream-power exponents are m = 0.5 and n = 1.
 */
const ERODIBILITY = 0.5;
/**
 * Lowlands are not cut: a river there lays down what it carries rather than
 * cutting, which this does not model, so erodibility fades in between these
 * heights of the ground as built.
 */
const CUT_FROM = 200;
const CUT_TO = 700;
/** The stream-power law's area exponent, m: how much more gathered water cuts. */
const AREA_EXPONENT = 0.6;
/**
 * Water is re-routed over the worn ground every this many steps. In between,
 * each cell keeps its receiver: the implicit solution never takes a cell
 * below its receiver, so the routing stays a valid way down.
 */
const ROUTE_EVERY = 3;
/** Implicit steps the run is split into: each re-routes the water over the worn ground. */
export const EROSION_STEPS = 12;

export interface ErosionOptions {
	/** How much the land is worn, 0 for none. */
	strength: number;
	/** Seeds the routing jitter: the flow stage's own. */
	seed: number;
	/** Implicit steps; `EROSION_STEPS` by default. */
	steps?: number;
}

/**
 * Wears the land down by the water that drains it, in place: the
 * stream-power law, `dh/dt = −K · A^m · S^n`, solved implicitly (Braun and
 * Willett, 2013).
 *
 * Each step routes the water over the current ground as the flow stage does
 * - filling depressions, then steepest descent with the same jitter - and
 * totals the area each cell drains, in square metres. Then, from the outlets
 * upwards, so a cell's receiver is always updated first, each land cell
 * standing above its receiver is lowered to
 *
 *     h = (h + F · h_r) / (1 + F),   F = K · Δt · √A / L
 *
 * where L is the distance to the receiver in metres. With n = 1 this is the
 * exact implicit solution, stable however large the step: a few steps do
 * the work of many.
 *
 * Where much water gathers, the ground wears quickly and valleys cut back
 * upstream; summits, which drain only themselves, and plains, which barely
 * fall, hardly change. Ground in a filled depression stands below its
 * receiver and is left alone. Nothing rises, sea cells are never touched,
 * and land stays above the sea: the coast does not move.
 */
export function erodeHeight(
	data: Float32Array,
	landMask: Float32Array,
	width: number,
	height: number,
	extent: WorldExtent,
	options: ErosionOptions
): void {
	const strength = Math.max(0, options.strength);
	if (strength === 0) return;
	const steps = Math.max(1, Math.round(options.steps ?? EROSION_STEPS));
	const geometry = gridGeometry(extent, width, height);
	const grid: RoutingGrid = { ...geometry, width, height, landMask };
	const cells = width * height;

	// Each land cell's area in square metres, and the lowest it may be worn to.
	const area = new Float64Array(cells);
	const floor = new Float32Array(cells);
	const erodibility = new Float32Array(cells);
	for (let row = 0; row < height; row++) {
		const cellArea =
			geometry.cellWidth[row]! * geometry.cellHeight * METRES_PER_DEGREE * METRES_PER_DEGREE;
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			area[i] = cellArea;
			floor[i] = Math.min(data[i]!, 1);
			const t = Math.min(1, Math.max(0, (data[i]! - CUT_FROM) / (CUT_TO - CUT_FROM)));
			erodibility[i] = t * t * (3 - 2 * t);
		}
	}

	const work = (ERODIBILITY * strength) / steps;
	const direction = new Float32Array(cells);
	const receiver = new Int32Array(cells);
	const drained = new Float64Array(cells);
	// Each eroding cell's `F / (K · Δt)` on the current routing, and the
	// cells to solve, receivers first.
	const factor = new Float64Array(cells);
	const solve = new Int32Array(cells);
	let solving = 0;
	for (let step = 0; step < steps; step++) {
		if (step % ROUTE_EVERY === 0) {
			const { filled, order, reached } = priorityFlood(
				grid,
				data,
				FILL_EPSILON,
				DRAIN_AT_BORDER,
				true
			);
			steepestDescent(grid, filled, WANDER, options.seed, direction);
			for (let k = 0; k < reached; k++) {
				const i = order[k]!;
				receiver[i] = landMask[i]! >= 0.5 ? receiverOf(grid, i, direction[i]!) : -1;
				drained[i] = landMask[i]! >= 0.5 ? area[i]! : 0;
			}
			// The flood's order is non-decreasing filled height: replayed
			// backwards, every cell hands its total on before its receiver does.
			for (let k = reached - 1; k >= 0; k--) {
				const i = order[k]!;
				const r = receiver[i]!;
				if (r >= 0) drained[r] = drained[r]! + drained[i]!;
			}
			solving = 0;
			for (let k = 0; k < reached; k++) {
				const i = order[k]!;
				const r = receiver[i]!;
				if (r < 0 || erodibility[i] === 0) continue;
				const distance = stepLength(geometry, (i / width) | 0, direction[i]!) * METRES_PER_DEGREE;
				// √A / L for a cell draining only itself, raised to m by how many
				// cells' worth of ground drains through it.
				const own = area[i]!;
				factor[i] =
					(erodibility[i]! * Math.pow(drained[i]! / own, AREA_EXPONENT) * Math.sqrt(own)) /
					distance;
				solve[solving++] = i;
			}
		}
		// Receivers first, so each cell is solved against its receiver's new height.
		for (let k = 0; k < solving; k++) {
			const i = solve[k]!;
			const below = data[receiver[i]!]!;
			const here = data[i]!;
			if (here <= below) continue;
			const f = work * factor[i]!;
			const worn = (here + f * below) / (1 + f);
			data[i] = Math.max(floor[i]!, Math.min(here, worn));
		}
	}
}
