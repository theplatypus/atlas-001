import type { GridSpec } from '../fields/grid.js';
import type { WorldExtent } from '../model/types.js';
import type { HeightParams } from '../generation/height/types.js';
import type { ClimateParams } from '../generation/climate/types.js';

/** The skeleton stage's parameters. */
export interface SkeletonParams extends Record<string, unknown> {
	/** How deeply valleys are cut below the crests; 0 carves nothing. */
	erosion: number;
	/** How much ice carves; 0 leaves every valley as water made it. */
	glaciation: number;
	/**
	 * How strongly the belt's direction steers the valleys, 0 to 1. At 0.2 a
	 * straight belt's outlets lie about half its half-width apart, as
	 * Hovius found; from about 0.35 its valleys all drain along it.
	 */
	strikeAlignment: number;
	/** How far curves bend between their anchors, 0 to 1. */
	variation: number;
	/** Most points the skeleton is computed on. */
	pointBudget: number;
	/**
	 * What decides where ice gathers: `climate` weighs the snowfall against
	 * the melt, `latitude` reads a snowline from latitude alone. Absent is
	 * `latitude`.
	 */
	snowline?: 'climate' | 'latitude';
	/**
	 * How far the rain that runs off, rather than the area drained, sets a
	 * river's power to erode, 0 to 1. Absent is 0: area alone.
	 */
	rainErosion?: number;
}

export const DEFAULT_SKELETON_PARAMS: SkeletonParams = {
	erosion: 1,
	glaciation: 1,
	strikeAlignment: 0.2,
	variation: 0.75,
	pointBudget: 120_000,
	snowline: 'climate',
	rainErosion: 1
};

/** Everything the kernel reads: plain data, so it can cross to a worker. */
export interface SkeletonInput {
	/** The world's seed. */
	seed: string;
	/** The height stage's seed namespace, so the terrain is the height stage's. */
	heightSeed: string;
	extent: WorldExtent;
	landMask: Float32Array;
	landMaskWidth: number;
	landMaskHeight: number;
	/** The height stage's parameters: the mountains' targets come from them. */
	heightParams: HeightParams;
	params: SkeletonParams;
	/**
	 * The climate stage's seed namespace and parameters, for the preliminary
	 * climate. Without them the relief takes nothing from the climate.
	 */
	climateSeed?: string;
	climateParams?: ClimateParams;
	tectonics?: Float32Array;
	tectonicsWidth?: number;
	tectonicsHeight?: number;
	hotspotRelief?: Float32Array;
	sutureRelief?: Float32Array;
	intraplateWidth?: number;
	intraplateHeight?: number;
}

/**
 * The stored valley tree, one entry per anchor.
 *
 * An anchor's lattice cell `(level, i, j)` names it. `down` is the anchor
 * downstream, -1 at an outlet; `stem` is the anchor that names the valley the
 * edge from this anchor to `down` belongs to.
 */
export interface SkeletonValleys {
	count: number;
	x: Float64Array;
	y: Float64Array;
	/** Bed elevation, metres. */
	z: Float32Array;
	/** Area drained, km². */
	area: Float32Array;
	/** How much ice ran here, 0 to 1. */
	glacial: Float32Array;
	outlet: Uint8Array;
	down: Int32Array;
	/** Strahler order of the valley the edge downstream belongs to. */
	order: Uint8Array;
	stem: Int32Array;
	/** Lattice cell: level, i, j per anchor. */
	cell: Int32Array;
}

/**
 * The stored ridges: anchors at the middle of the point-graph edges their
 * divide crosses, named by the cells of those two points, and the links
 * between anchors, each with the anchor naming its ridge.
 */
export interface SkeletonRidges {
	count: number;
	x: Float64Array;
	y: Float64Array;
	/** Crest elevation, metres. */
	z: Float32Array;
	/** Cells of the two points, sorted: six integers per anchor. */
	cells: Int32Array;
	/** Pairs of anchor indices. */
	links: Int32Array;
	/** The anchor naming each link's ridge. */
	linkRidge: Int32Array;
}

export interface SkeletonOutput {
	valleys: SkeletonValleys;
	ridges: SkeletonRidges;
	/** Finest point spacing, km. */
	spacingKm: number;
	/** Points the skeleton was computed on. */
	pointCount: number;
	/** Smallest area a stored valley drains, km². */
	storeArea: number;
	/** The preliminary climate's runoff, mm a year, on its own grid; absent when the relief does not read it. */
	runoff?: { data: Float32Array; grid: GridSpec };
	computeMs: number;
}

export interface SkeletonGenerator {
	generate(input: SkeletonInput): Promise<SkeletonOutput>;
	readonly label: string;
	dispose?(): void;
}
