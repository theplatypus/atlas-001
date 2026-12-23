import type { PointGraph } from './graph.js';
import type { PointFields } from './fields.js';
import type { Drainage } from './solver.js';
import { latitudeSnowline } from '../generation/snowline.js';
import { smoothstep } from '../generation/noise.js';

/**
 * Share of the mountains' height a valley bed at the outlet end is cut down
 * by, at erosion 1: tuned so the relief within 5 km of a trunk valley is
 * 1,000–2,000 m, as in real ranges (it was 0.95).
 */
export const DEPTH_SHARE = 0.67;
/**
 * Share of that cut a valley's head, at the top of its local relief, is
 * spared: heads stand about a third of the way up, under the high ground
 * between the valleys, which is about half of it.
 */
const HEAD_SHARE = 0.3;
/** Graph steps the local crest height is looked for over. */
const CREST_REACH = 3;

/**
 * Bed elevations from the solver's heights.
 *
 * The solver gives structure, not metres: `r = h / h_crest`, with `h_crest`
 * the highest point within a few steps, is how far up its local relief a
 * point stands. Metres come from the height stage's targets:
 * `z = T − cut · (1 − 0.3 r) · (T − base)`, where the cut is D at erosion 1
 * and nears the whole relief as erosion grows. A trunk's mouth lies near the
 * uplands below the range and a head a third of the way up, under the high ground
 * the elevation function carves; at erosion 0 nothing is cut. Beds are then made never to rise downstream, by
 * lowering a receiver to the lowest point draining to it.
 */
export function bedElevations(
	graph: PointGraph,
	fields: PointFields,
	drainage: Drainage,
	erosion: number
): Float64Array {
	const n = graph.count;
	const { offsets, neighbors } = graph;
	const { h, receiver, order, outlet } = drainage;
	let crest = Float64Array.from(h);
	let next = new Float64Array(n);
	for (let step = 0; step < CREST_REACH; step++) {
		for (let i = 0; i < n; i++) {
			let best = crest[i]!;
			for (let s = offsets[i]!; s < offsets[i + 1]!; s++) {
				const v = crest[neighbors[s]!]!;
				if (v > best) best = v;
			}
			next[i] = best;
		}
		[crest, next] = [next, crest];
	}
	const cut = 1 - Math.pow(1 - DEPTH_SHARE, Math.max(0, erosion));
	// No erosion: every bed stands at its target, and nothing is cut.
	if (cut === 0) {
		const z = new Float64Array(n);
		for (let i = 0; i < n; i++)
			z[i] = outlet[i] ? Math.min(fields.target[i]!, fields.base[i]!) : fields.target[i]!;
		return z;
	}
	const z = new Float64Array(n);
	for (let i = 0; i < n; i++) {
		const target = fields.target[i]!;
		const base = fields.base[i]!;
		if (outlet[i]) {
			z[i] = Math.min(target, base);
			continue;
		}
		const r = crest[i]! > 0 ? Math.min(1, Math.max(0, h[i]! / crest[i]!)) : 1;
		z[i] = Math.max(0, target - cut * (1 - HEAD_SHARE * r) * (target - base));
	}
	// Upstream first: each receiver is no higher than what drains to it.
	for (let k = n - 1; k >= 0; k--) {
		const i = order[k]!;
		const r = receiver[i]!;
		if (r >= 0 && z[i]! < z[r]!) z[r] = z[i]!;
	}
	return z;
}

/** A cell's ice balance reaches its full gain this far above the latitude's snowline, its full melt below. */
const BALANCE_SCALE = 1000;
/** Depth ice of one point's area, fully above the snowline, carves at glaciation 1; more carves as its root. */
export const GLACIAL_DEPTH = 220;
/** How far ice may dig below the bed downstream of it. */
export const MAX_OVERDEEPEN = 500;
/** Beds below this are left to the rivers. */
export const ICE_FLOOR = 200;
/** Ice of this many points' area makes a full trough. */
const FULL_TROUGH = 6;

export interface Glaciers {
	/** How much ice ran at each point, 0 to 1. */
	glacial: Float32Array;
}

/**
 * Lets ice carve the valleys above the snowline, in place.
 *
 * Every point gains ice in proportion to how far the ground it drains,
 * halfway between its bed and the high ground `high` above it, stands above
 * the snowline, and loses it below: `gain`, from -1 to 1, or the snowline of
 * its latitude where it is not given. Ice flows down the drainage
 * and ends where it runs out. Where it ran, the bed is lowered by the square
 * root of the ice, never below `ICE_FLOOR` or more than `MAX_OVERDEEPEN`
 * under the bed downstream; the point where a glacier ended keeps its bed,
 * so a basin can open behind it. `glacial` records how much ice ran, for the
 * troughs' shape.
 */
export function glaciate(
	z: Float64Array,
	high: Float32Array | Float64Array,
	ys: Float64Array,
	drainage: Drainage,
	pointAreaKm2: Float64Array,
	cellAreaKm2: number,
	glaciation: number,
	gain: (i: number, ground: number) => number = (i, ground) =>
		Math.min(1, Math.max(-1, (ground - latitudeSnowline(ys[i]!)) / BALANCE_SCALE))
): Glaciers {
	const n = z.length;
	const glacial = new Float32Array(n);
	const strength = Math.max(0, glaciation);
	if (strength === 0) return { glacial };
	const { receiver, order } = drainage;
	const ice = new Float64Array(n);
	for (let i = 0; i < n; i++) {
		// Snow falls on the slopes as well as the floor: the ground a point
		// drains stands halfway between its bed and the high ground above it.
		const ground = (z[i]! + Math.max(z[i]!, high[i]!)) / 2;
		ice[i] = gain(i, ground) * pointAreaKm2[i]!;
	}
	// Upstream first, gathering what flows in; ice that melted is gone.
	for (let k = n - 1; k >= 0; k--) {
		const i = order[k]!;
		if (ice[i]! < 0) ice[i] = 0;
		const r = receiver[i]!;
		if (r >= 0 && ice[i]! > 0) ice[r] = ice[r]! + ice[i]!;
	}
	// The ice a point passes on is what it holds after its own balance.
	// Downstream first, so each bed is bounded by its receiver's new one.
	for (let k = 0; k < n; k++) {
		const i = order[k]!;
		if (!(ice[i]! > 0)) continue;
		const flux = Math.sqrt(ice[i]! / cellAreaKm2);
		glacial[i] = smoothstep(0, Math.sqrt(FULL_TROUGH), flux) * Math.min(1, strength);
		const r = receiver[i]!;
		if (r < 0 || !(ice[r]! > 0)) continue; // the glacier ends here: its lip stays
		if (z[i]! <= ICE_FLOOR) continue;
		let carved = z[i]! - GLACIAL_DEPTH * strength * flux;
		carved = Math.max(carved, z[r]! - MAX_OVERDEEPEN, ICE_FLOOR);
		if (carved < z[i]!) z[i] = carved;
	}
	return { glacial };
}
