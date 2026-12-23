import type { WorldExtent } from '../../model/types.js';

/**
 * The flow-routing boundary.
 *
 * Same contract as the height kernel: plain numbers, plain structs and
 * TypedArrays only, so it runs in a worker today and could be Rust tomorrow.
 */
export interface FlowParams extends Record<string, unknown> {
	/**
	 * Raise filled cells by this much per step so filled basins still drain.
	 * They always rise by at least the least a height can, so 0 drains too.
	 */
	fillEpsilon: number;
	/** Treat the world border as an outlet, so water can leave the map. */
	drainAtBorder: boolean;
	/**
	 * How much each cell's choice of downhill neighbour is jittered, 0 to 2:
	 * each slope is scaled by a random factor within half this either side of 1.
	 * At 0 water takes the steepest way, and on an even slope every cell
	 * takes the same one: parallel channels that never meet.
	 */
	wander?: number;
	/**
	 * How far water on open ground spreads over every lower neighbour rather
	 * than the steepest alone, 0 to 1, before it gathers into a channel.
	 * Absent is 0: one neighbour everywhere.
	 */
	diffuseFlow?: number;
	/** Area, in square degrees, whose water has gathered into a channel and no longer spreads. */
	channelArea?: number;
}

/** Geometry of the grid the flow is routed over. */
export interface FlowGeometry {
	/** Longitude wraps: the first and last columns are neighbours. */
	wrapX: boolean;
	/** Cell width per row, already corrected for latitude. */
	cellWidth: Float64Array;
	cellHeight: number;
}

export interface FlowInput {
	extent: WorldExtent;
	/** Elevation grid in metres. */
	height: Float32Array;
	width: number;
	height_: number;
	/** Land mask on the same grid, 1 for land and 0 for ocean. */
	landMask: Float32Array;
	params: FlowParams;
	geometry: FlowGeometry;
	/** Seeds the jitter, so the same world always routes the same way. */
	seed?: number;
	/**
	 * Valley beds burned into the surface water is routed over, per cell
	 * (+Infinity where no valley crosses): the routing takes the lower of the
	 * two. The elevation itself is not changed.
	 */
	burn?: Float32Array;
	/**
	 * Per cell, the neighbouring cell water should go to down the valley tree
	 * (-1 where none). Followed wherever that cell drains first, so water
	 * still always drains.
	 */
	route?: Int32Array;
}

export interface FlowOutput {
	/** D8 code per cell: 0 for no outflow, otherwise 1-8. See DIRECTION_ROW/COL. */
	direction: Float32Array;
	/** Upstream cell count, including the cell itself. */
	accumulation: Float32Array;
	/** How each cell sends its water on, as `mfd.ts` codes it; absent with no diffuse flow. */
	diffuse?: Float32Array;
	/**
	 * Depression-filled surface water was routed over; lakes are where this
	 * exceeds the input. Below the input only along burned valleys.
	 */
	filled: Float32Array;
	width: number;
	height: number;
	/** Cells whose elevation the fill had to raise. */
	filledCells: number;
	maxAccumulation: number;
	computeMs: number;
}

export interface FlowGenerator {
	generate(input: FlowInput): Promise<FlowOutput>;
	readonly label: string;
	dispose?(): void;
}

/**
 * D8 neighbour offsets, indexed by direction code.
 *
 * Index 0 means "no outflow" and is deliberately a zero offset so callers can
 * index without branching.
 */
export const DIRECTION_ROW = [0, -1, -1, -1, 0, 0, 1, 1, 1] as const;
export const DIRECTION_COL = [0, -1, 0, 1, -1, 1, -1, 0, 1] as const;
