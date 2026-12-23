import { KM_PER_DEGREE } from '../../skeleton/domain.js';
import { hypot } from '../../geometry/hypot.js';
import { receiverOf, stepLength, strandedCells, wrapColumn } from './computeFlow.js';
import type { RoutingGrid } from './computeFlow.js';
import { DIRECTION_COL, DIRECTION_ROW } from './types.js';
import type { FlowGeometry } from './types.js';

/**
 * Multiple flow directions: on open ground where no channel has formed yet,
 * a cell sends water to every lower neighbour, the steeper ones more, rather
 * than all of it to the steepest (Quinn et al. 1991, with the exponent that
 * follows the slope of Qin et al. 2007). Everywhere else water keeps to the
 * single direction, which is what rivers are drawn along.
 */

// What `flowDiffuse` holds: how each cell sends its water on. Above 0 it is the
// share of it spread over the lower neighbours, the rest going the single way.

/** A channel, or the sea: all of it goes the single way. */
export const FLOW_CHANNEL = 0;
/** All of it goes the single way, though too little land drains here to be a channel. */
export const FLOW_GATHERED = -1;

/** Slopes, metres per metre, between which water goes from spreading to keeping to one way. */
const GENTLE_SLOPE = 0.0005;
const STEEP_SLOPE = 0.01;
/** Exponents of the slope at either end: the higher, the more the steepest way takes. */
const SPREADING_EXPONENT = 1.1;
const SINGLE_EXPONENT = 10;

/** How many cells make the channel area, given in square degrees: by a cell's mean area, as rivers count theirs. */
export function channelCells(
	extent: { minX: number; maxX: number; minY: number; maxY: number },
	cells: number,
	channelArea: number
): number {
	return (channelArea * cells) / ((extent.maxX - extent.minX) * (extent.maxY - extent.minY));
}

/** Splits cells' water among their lower neighbours. */
export interface FlowSplitter {
	/** After `shares`, the part of the water sent each way, by direction code: together 1. */
	readonly share: Float64Array;
	/** After either call, the cell each direction code leads to, or -1 where it is not lower. */
	readonly to: Int32Array;
	/** Finds the neighbours cell `i` spreads its water to: its lower ones. */
	lower(i: number): void;
	/** Splits cell `i`'s water: `spread` of it over its lower neighbours, the rest by its `direction`. */
	shares(i: number, direction: number, spread: number): void;
}

/**
 * How a cell's water splits on the `filled` surface. The flow and water
 * stages both take it from here, so discharge splits exactly as the
 * accumulation did.
 */
export function flowSplitter(
	geometry: FlowGeometry,
	width: number,
	height: number,
	filled: Float32Array
): FlowSplitter {
	const { wrapX } = geometry;
	const share = new Float64Array(9);
	const to = new Int32Array(9);
	const slopes = new Float64Array(9);
	// Per row and direction code: metres to that neighbour, and the width of
	// the contour water crosses on its way there. Water is not handed on row by
	// row, so every row's are worked out once, up front.
	const steps = new Float64Array(9 * height);
	const contours = new Float64Array(9 * height);
	for (let row = 0; row < height; row++) {
		const high = geometry.cellHeight;
		const wide = geometry.cellWidth[row]!;
		for (let d = 1; d <= 8; d++) {
			steps[9 * row + d] = stepLength(geometry, row, d) * KM_PER_DEGREE * 1000;
			contours[9 * row + d] =
				DIRECTION_ROW[d] === 0
					? high / 2
					: DIRECTION_COL[d] === 0
						? wide / 2
						: hypot(wide, high) / 4;
		}
	}
	const lower = (i: number): void => {
		const row = (i / width) | 0;
		const col = i - row * width;
		const here = filled[i]!;
		for (let d = 1; d <= 8; d++) {
			const nr = row + DIRECTION_ROW[d]!;
			let nc = col + DIRECTION_COL[d]!;
			if (nc < 0 || nc >= width) nc = wrapColumn(nc, width, wrapX);
			const j = nr < 0 || nc < 0 || nr >= height ? -1 : nr * width + nc;
			to[d] = j >= 0 && filled[j]! < here ? j : -1;
		}
	};
	const shares = (i: number, direction: number, spread: number): void => {
		lower(i);
		const at = 9 * ((i / width) | 0);
		const here = filled[i]!;
		let steepest = 0;
		for (let d = 1; d <= 8; d++) {
			const j = to[d]!;
			const slope = j < 0 ? 0 : (here - filled[j]!) / steps[at + d]!;
			slopes[d] = slope;
			if (slope > steepest) steepest = slope;
		}
		const t = Math.min(1, Math.max(0, (steepest - GENTLE_SLOPE) / (STEEP_SLOPE - GENTLE_SLOPE)));
		const exponent =
			SPREADING_EXPONENT + (SINGLE_EXPONENT - SPREADING_EXPONENT) * t * t * (3 - 2 * t);
		let total = 0;
		for (let d = 1; d <= 8; d++) {
			const slope = slopes[d]!;
			// Over the steepest, so that no power runs out of range.
			const part =
				slope <= 0
					? 0
					: slope === steepest
						? contours[at + d]!
						: contours[at + d]! * Math.pow(slope / steepest, exponent);
			share[d] = part;
			total += part;
		}
		const scale = spread / total;
		for (let d = 1; d <= 8; d++) share[d] = share[d]! * scale;
		share[direction] = share[direction]! + 1 - spread;
	};
	return { share, to, lower, shares };
}

/**
 * Upstream cell counts with water spread over open ground, and how each cell
 * sends its own on. A cell spreads if it is land the fill did not raise, no
 * valley was burned into it, and fewer than `channel` cells drain through it.
 * Every lower neighbour on the filled surface left the flood earlier, so its
 * order read backwards still hands each total on whole.
 */
export function accumulateDiffuse(
	grid: RoutingGrid,
	direction: Float32Array,
	order: Int32Array,
	reached: number,
	filled: Float32Array,
	/** The ground before the fill and before valleys were burned into it. */
	elevation: Float32Array,
	burn: Float32Array | undefined,
	/** "Diffuse flow", above 0 to 1. */
	diffuseFlow: number,
	/** Cells whose water makes a channel. */
	channel: number
): { accumulation: Float32Array; diffuse: Float32Array } {
	const cells = grid.width * grid.height;
	const { landMask } = grid;
	// As stored, so that whoever reads it back splits by the same number.
	const spread = Math.fround(diffuseFlow);
	const accumulation = new Float32Array(cells);
	const diffuse = new Float32Array(cells);
	for (let i = 0; i < cells; i++) accumulation[i] = landMask[i]! >= 0.5 ? 1 : 0;
	const splitter = flowSplitter(grid, grid.width, grid.height, filled);
	const { share, to } = splitter;
	const handOn = (i: number, maySpread: boolean): void => {
		if (landMask[i]! < 0.5) return;
		const total = accumulation[i]!;
		if (total < channel) {
			const open =
				maySpread &&
				direction[i]! > 0 &&
				filled[i]! === elevation[i]! &&
				!(burn && burn[i]! < Infinity);
			diffuse[i] = open ? spread : FLOW_GATHERED;
			if (open) {
				splitter.shares(i, direction[i]!, spread);
				for (let d = 1; d <= 8; d++) {
					const j = to[d]!;
					if (j >= 0) accumulation[j] = accumulation[j]! + total * share[d]!;
				}
				return;
			}
		}
		const j = receiverOf(grid, i, direction[i]!);
		if (j >= 0) accumulation[j] = accumulation[j]! + total;
	};
	for (let k = reached - 1; k >= 0; k--) handOn(order[k]!, true);
	for (const i of strandedCells(order, reached, filled)) handOn(i, false);
	return { accumulation, diffuse };
}
