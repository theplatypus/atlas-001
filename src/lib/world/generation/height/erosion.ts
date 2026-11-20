import type { WorldExtent } from '../../model/types.js';
import { createRouter } from './routing.js';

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
	const router = createRouter(extent, width, height, landMask, options.seed);
	const { area } = router;
	const cells = width * height;

	// The lowest each cell may be worn to, and how readily it wears.
	const floor = new Float32Array(cells);
	const erodibility = new Float32Array(cells);
	for (let i = 0; i < cells; i++) {
		floor[i] = Math.min(data[i]!, 1);
		const t = Math.min(1, Math.max(0, (data[i]! - CUT_FROM) / (CUT_TO - CUT_FROM)));
		erodibility[i] = t * t * (3 - 2 * t);
	}

	const work = (ERODIBILITY * strength) / steps;
	const drained = new Float64Array(cells);
	// Each eroding cell's `F / (K · Δt)` on the current routing, and the
	// cells to solve, receivers first.
	const factor = new Float64Array(cells);
	const solve = new Int32Array(cells);
	let solving = 0;
	let receiver: Int32Array = new Int32Array(0);
	for (let step = 0; step < steps; step++) {
		if (step % ROUTE_EVERY === 0) {
			const routing = router.route(data);
			receiver = routing.receiver;
			router.accumulate(area, drained);
			solving = 0;
			for (let k = 0; k < routing.reached; k++) {
				const i = routing.order[k]!;
				if (receiver[i]! < 0 || erodibility[i] === 0) continue;
				// √A / L for a cell draining only itself, raised to m by how many
				// cells' worth of ground drains through it.
				const own = area[i]!;
				factor[i] =
					(erodibility[i]! * Math.pow(drained[i]! / own, AREA_EXPONENT) * Math.sqrt(own)) /
					router.distance(i);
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
