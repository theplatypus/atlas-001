import type { WorldExtent } from '../../model/types.js';
import { latitudeSnowline } from '../snowline.js';
import { wrapColumn } from '../flow/computeFlow.js';
import { createRouter } from './routing.js';

/**
 * A cell's ice balance per unit area reaches its full gain this far above
 * the snowline, and its full melt this far below it: `MELT` times faster
 * than the gain, so glaciers end within a few cells below the snowline.
 */
const BALANCE_SCALE = 1000;
const MELT = 1;
/**
 * Depth a glacier carves over the whole run at strength 1, for ice of one
 * cell's area fully above the snowline; more ice carves as its square root.
 */
const GLACIAL_DEPTH = 320;
/** How far ice may dig below the cell its valley leaves by: deeper, and it would be a pit. */
const MAX_OVERDEEPEN = 500;
/** Half-width of a trough, in cells, for ice of one cell's area; it grows as the square root. */
const WIDTH_CELLS = 1.2;
/** No trough is wider than this many cells either side: the stored grid's scale. */
const MAX_WIDTH_CELLS = 3;
/** The share of a trough's half-width that is flat floor, before its walls rise. */
const FLOOR_SHARE = 0.6;
/** Lowlands are left alone, as for the rivers: carving fades in between these heights. */
const CUT_FROM = 200;
const CUT_TO = 700;
/** Steps the run is split into, each routing the ice over the carved ground. */
export const GLACIATION_STEPS = 4;

export interface GlaciationOptions {
	/** How much glaciers carve, 0 for none. */
	strength: number;
	/** Seeds the routing jitter: the flow stage's own. */
	seed: number;
	steps?: number;
}

const smooth = (t: number) => {
	const c = Math.min(1, Math.max(0, t));
	return c * c * (3 - 2 * c);
};

/**
 * Lets glaciers carve the ranges above the snowline, in place.
 *
 * Each step routes water over the ground as the rivers' erosion does, and
 * sends ice down the same ways: every land cell gains ice in proportion to
 * how far it stands above the snowline at its latitude, and loses it below,
 * and what is left flows on to its receiver. A glacier is where ice flows; it
 * ends where its ice runs out.
 *
 * A glacier lowers its floor by the square root of the ice passing, whatever
 * the slope - ice slides and grinds where a river would only cut downhill -
 * so where most ice flows it digs below the cell its valley leaves by, up to
 * `MAX_OVERDEEPEN`, and the lip where it ended is left standing: a basin,
 * which the water stage fills like any other. Each glacier cell then widens
 * its valley: the ground within its half-width is lowered as much, flat out
 * to `FLOOR_SHARE` of it, then less and less up the walls, never below the
 * floor that widened it. Broad floors and steep sides: a U, not a V.
 *
 * As for the rivers, nothing rises, the sea is never touched, land stays
 * above it, and ground below a few hundred metres is left alone.
 */
export function glaciateHeight(
	data: Float32Array,
	landMask: Float32Array,
	width: number,
	height: number,
	extent: WorldExtent,
	options: GlaciationOptions
): void {
	const strength = Math.max(0, options.strength);
	if (strength === 0) return;
	const steps = Math.max(1, Math.round(options.steps ?? GLACIATION_STEPS));
	const router = createRouter(extent, width, height, landMask, options.seed);
	const { area, grid } = router;
	const cells = width * height;
	const wrapX = grid.wrapX;

	const snowline = new Float64Array(height);
	for (let row = 0; row < height; row++) {
		snowline[row] = latitudeSnowline(
			extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY)
		);
	}
	const floor = new Float32Array(cells);
	const carvable = new Float32Array(cells);
	for (let i = 0; i < cells; i++) {
		floor[i] = Math.min(data[i]!, 1);
		carvable[i] = landMask[i]! >= 0.5 ? smooth((data[i]! - CUT_FROM) / (CUT_TO - CUT_FROM)) : 0;
	}

	const depthPerStep = (GLACIAL_DEPTH * strength) / steps;
	const balance = new Float64Array(cells);
	const ice = new Float64Array(cells);
	const lowering = new Float32Array(cells);
	const lowest = new Float32Array(cells);
	const lip = new Uint8Array(cells);
	const reach = Math.ceil(MAX_WIDTH_CELLS);

	for (let step = 0; step < steps; step++) {
		const routing = router.route(data);
		const { order, reached, receiver } = routing;
		for (let i = 0; i < cells; i++) {
			const row = (i / width) | 0;
			const gain = Math.min(1, Math.max(-MELT, (data[i]! - snowline[row]!) / BALANCE_SCALE));
			balance[i] = area[i]! * gain;
		}
		router.accumulate(balance, ice, true);

		// Where each glacier ends: the cell it hands its last ice to.
		lip.fill(0);
		for (let k = 0; k < reached; k++) {
			const i = order[k]!;
			const r = receiver[i]!;
			if (ice[i]! > 0 && r >= 0 && !(ice[r]! > 0)) lip[r] = 1;
		}

		// Floors, receivers first, so each is bounded by its receiver's new height.
		lowering.fill(0);
		lowest.fill(Infinity);
		for (let k = 0; k < reached; k++) {
			const i = order[k]!;
			if (!(ice[i]! > 0) || carvable[i] === 0 || lip[i]) continue;
			const r = receiver[i]!;
			const flux = Math.sqrt(ice[i]! / area[i]!);
			const depth = depthPerStep * flux * carvable[i]!;
			let carved = data[i]! - depth;
			if (r >= 0) carved = Math.max(carved, data[r]! - MAX_OVERDEEPEN);
			carved = Math.max(floor[i]!, Math.min(data[i]!, carved));
			const lowered = data[i]! - carved;
			data[i] = carved;
			if (lowered <= 0) continue;
			// The valley around it, out to its half-width.
			const half = Math.min(MAX_WIDTH_CELLS, WIDTH_CELLS * flux);
			const row = (i / width) | 0;
			const col = i % width;
			for (let dr = -reach; dr <= reach; dr++) {
				const nr = row + dr;
				if (nr < 0 || nr >= height) continue;
				for (let dc = -reach; dc <= reach; dc++) {
					if (dr === 0 && dc === 0) continue;
					const distance = Math.hypot(dr, dc);
					if (distance >= half) continue;
					const nc = wrapColumn(col + dc, width, wrapX);
					if (nc < 0) continue;
					const j = nr * width + nc;
					const share =
						distance <= FLOOR_SHARE * half
							? 1
							: 1 - smooth((distance - FLOOR_SHARE * half) / ((1 - FLOOR_SHARE) * half));
					const amount = lowered * share;
					if (amount > lowering[j]!) lowering[j] = amount;
					if (carved < lowest[j]!) lowest[j] = carved;
				}
			}
		}

		// Valley sides, never below the floor that widened them, nor the lips.
		for (let j = 0; j < cells; j++) {
			const amount = lowering[j]!;
			if (amount <= 0 || carvable[j] === 0 || lip[j] || ice[j]! > 0) continue;
			const widened = Math.max(lowest[j]!, data[j]! - amount * carvable[j]!);
			data[j] = Math.max(floor[j]!, Math.min(data[j]!, widened));
		}
	}
}
