import type { WorldExtent } from '../../model/types.js';
import type { SkeletonCurves } from '../../skeleton/curves.js';

/**
 * The height generation boundary.
 *
 * Everything crossing it is a plain number, a plain struct or a TypedArray:
 * no Graphology instances, no stores, no framework objects. That is what makes
 * it safe to move behind a Web Worker today and behind Rust/WASM later without
 * touching the calling code.
 */
export interface HeightParams extends Record<string, unknown> {
	/** Cells along the longer axis; the other follows the world aspect ratio. */
	resolution: number;
	/**
	 * Height of the highest peaks, in metres: reached only where plates
	 * collide hardest, and never exceeded.
	 */
	maxElevation: number;
	/**
	 * Height of hills and plateaus away from plate boundaries, in metres: the
	 * relief noise makes on its own. Optional so worlds saved before it
	 * existed still load.
	 */
	baseRelief?: number;
	/** Depth of the deepest ocean basin, in metres; trenches go deeper than it. */
	maxDepth: number;
	noiseScale: number;
	octaves: number;
	persistence: number;
	lacunarity: number;
	ridgeWeight: number;
	coastFalloff: number;
	shelfWidth: number;
	/** Contrast between calm and mountainous provinces; 0 makes terrain uniform. */
	reliefVariation: number;
	/** Size of those provinces, in world units. */
	reliefScale: number;
	/** Exponent on normalised land height; above 1 broadens lowlands. */
	redistribution: number;
	/** How strongly calm provinces are quantised into plateaus. */
	terraceStrength: number;
	terraceSteps: number;
	/** Domain warping, which stops ranges from looking like isotropic noise. */
	warpStrength: number;
	warpScale: number;
	/**
	 * How strongly the plates shape the land, from 0 to 1: how high their
	 * ranges rise, and how much they rather than noise decide where ground is
	 * rough. At 0 there are no mountains, only the base relief.
	 */
	tectonicInfluence: number;
	/** Depth a full-strength trench adds, in metres. */
	trenchDepth: number;
	/**
	 * Height of the low rises and hollows that break up plains, in metres.
	 * Optional so worlds saved before it existed still load; absent is none.
	 */
	microRelief?: number;
	/** Their size, in world units. */
	microScale?: number;
	/**
	 * Height of a hotspot's volcano above the ground around it, in metres: a
	 * broad swell, then older and lower volcanoes along its track, and
	 * seamounts at sea. Optional so worlds saved before it existed still load;
	 * absent is none.
	 */
	hotspotRelief?: number;
	/**
	 * Whether a hotspot volcano at sea may rise above the sea, into an island,
	 * where its cone is taller than the water is deep. Optional so worlds saved
	 * before it existed still load; absent is off, where seamounts are held
	 * just below the surface.
	 */
	hotspotIslands?: boolean;
	/**
	 * Height of the arc volcanoes behind ocean-ocean trenches, in metres, set
	 * on the sea floor: those taller than the water is deep rise into islands
	 * with "Volcanic islands" on. Absent is none.
	 */
	arcVolcanoes?: number;
	/**
	 * How much of the drowned relief near a coast rises into coastal islands,
	 * 0 to 1: the peaks of the terrain's own relief, more of them on rough
	 * coasts. Absent is none.
	 */
	coastalIslands?: number;
	/**
	 * Whether land sinks near the closed edges of a bounded world, so that the
	 * frame cuts none: the islands raised here, and the headlands of the land
	 * mask, which reads this too. Optional so worlds saved before it existed
	 * still load; absent is off, where both may be cut.
	 */
	islandsOffEdges?: boolean;
	/**
	 * Height of the worn-down old ranges along sutures, in metres. Optional
	 * so worlds saved before it existed still load; absent is none.
	 */
	ancientRelief?: number;
	/**
	 * How much of the rock eroded from the mountains is laid down again, as
	 * fans, basin floors and delta lobes: 1 is an Earth-like share, 0 none.
	 * Optional so worlds saved before it existed still load; absent is none.
	 */
	deposition?: number;
}

export interface HeightInput {
	seed: string;
	extent: WorldExtent;
	/** Land mask grid, 1 for land and 0 for ocean. */
	landMask: Float32Array;
	landMaskWidth: number;
	landMaskHeight: number;
	params: HeightParams;
	/**
	 * The land mask's "Closed edges": with `islandsOffEdges`, no island of a
	 * bounded world reaches the frame. Absent is off; no effect on a planet.
	 */
	closedEdges?: boolean;
	/**
	 * Region generating sites as x,y pairs. Every grid cell is attributed to the
	 * nearest site, so the per-region statistics are computed here rather than
	 * in a second pass over the grid on the calling thread.
	 */
	sites: Float64Array;
	/** Whether the regions are cells of the sphere: "nearest" is then along the surface. */
	regionsOnSphere?: boolean;
	/**
	 * Tectonic uplift, roughly -1 to 1, on its own grid: positive in mountain
	 * belts and ridges, negative in trenches and rifts. Absent before plates
	 * exist, in which case the terrain is noise alone.
	 */
	tectonics?: Float32Array;
	tectonicsWidth?: number;
	tectonicsHeight?: number;
	/**
	 * Arc volcanoes, 0 to 1, on the tectonics grid: where they stand behind
	 * ocean-ocean trenches. Absent before the tectonics stage outputs them.
	 */
	arcRelief?: Float32Array;
	/**
	 * Hotspot and suture relief, 0 to 1, on their own grid (both on the same
	 * one): where volcanoes, seamounts and old ranges stand. Absent before the
	 * intra-plate stage has run, in which case there are none.
	 */
	hotspotRelief?: Float32Array;
	sutureRelief?: Float32Array;
	intraplateWidth?: number;
	intraplateHeight?: number;
	/**
	 * The relief skeleton, which shapes the mountains inside its domain: its
	 * curves, with the seed and variation the elevation function uses.
	 */
	skeleton?: HeightSkeleton;
	/** Runoff of the climate before the relief, mm a year: how much water carries the sediment. */
	runoff?: { data: Float32Array; width: number; height: number };
}

export interface HeightSkeleton {
	curves: SkeletonCurves;
	seed: string;
	variation: number;
}

export interface HeightOutput {
	data: Float32Array;
	width: number;
	height: number;
	min: number;
	max: number;
	computeMs: number;
	/** Octaves actually used, after clamping to what the grid can represent. */
	octaves: number;
	/** Per-site elevation aggregates, indexed as the input sites. */
	regionMin: Float32Array;
	regionMean: Float32Array;
	regionMax: Float32Array;
	/**
	 * Islands: sea cells of the land mask that rose above the sea, each marked
	 * with its origin (`ISLAND_HOTSPOT`, `ISLAND_ARC` or `ISLAND_COASTAL`), 0
	 * elsewhere.
	 */
	islands: Uint8Array;
	/**
	 * What the skeleton shaped each cell from, where the input has one: the
	 * elevation the ranges rise to, the uplands below them, and the share of
	 * the skeleton's elevation in the cell (0 off its domain).
	 */
	skeleton?: { target: Float32Array; base: Float32Array; share: Float32Array };
	/** Thickness of the sediment laid on each cell, m, which `data` includes. */
	sediment: Float32Array;
	/** 1 on the sea cells a delta lobe raised into land; absent with deposition off. */
	deltaLand?: Uint8Array;
}

export interface HeightGenerator {
	generate(input: HeightInput): Promise<HeightOutput>;
	/** Human-readable label for the pipeline panel: "web worker" or "main thread". */
	readonly label: string;
	dispose?(): void;
}
