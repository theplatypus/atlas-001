import type { WorldExtent } from '../model/types.js';
import { spansGlobe } from '../model/types.js';
import { asLonLat, gridOf } from '../fields/grid.js';
import { CubeSphereGrid } from '../fields/cubeSphere.js';
import type { LonLatGrid } from '../fields/lonLatGrid.js';
import { KM_PER_DEGREE } from '../fields/lonLatGrid.js';
import type { Position } from '../geometry/geometry.js';
import { pointInRing } from '../geometry/geometry.js';
import { brokenAtCut, sharedRuns } from '../geometry/sharedRuns.js';
import { positionKey, samePosition } from '../geometry/simplify.js';
import { createSurfaceNoise } from '../generation/surfaceNoise.js';
import type { SurfaceNoise } from '../generation/surfaceNoise.js';
import type { Point } from '../generation/rivers/lines.js';
import { createNoise2D } from '../generation/noise.js';
import { hashString, rngFromString } from '../generation/rng.js';
import { sampleBicubic, sampleBilinear, sampleBSplines } from './bicubic.js';
import { cellOn, directionAt, spotOn } from './onCube.js';
import { inSpace, length as lengthOf, onMap, segmentDistanceSq } from './surface.js';
import type { Surface } from './surface.js';
import { createValleys, valleyHalfWidth } from './valleys.js';
import { createRiverLines } from './rivers.js';
import type { RiverWater } from './rivers.js';
import { createLakes } from './lakes.js';
import { latitudeSnowline } from '../generation/snowline.js';
import type { Valleys, ValleySample } from './valleys.js';
import type { DetailField, DetailLake, DetailRiver, DetailSnapshot } from './snapshot.js';
import {
	CHANNEL_DEPTH,
	generationSpacings,
	MAX_GENERATIONS,
	prepareSkeleton,
	skeletonElevation
} from '../skeleton/evaluate.js';
import type { SkeletonFloor } from '../skeleton/evaluate.js';
import { EROSION_CELL_KM, finishingErosion } from '../skeleton/finishing.js';
import type { PreparedSkeleton } from '../skeleton/evaluate.js';
import { hypot } from '../geometry/hypot.js';

/** A stored cell is drawn as is until it spans this many screen pixels. */
export const DETAIL_THRESHOLD_PX = 8;
/** No detail is added past this zoom: the map only magnifies. */
export const MAX_DETAIL_ZOOM = 18;
/** Width of the whole world in pixels at zoom 0, as MapLibre draws it. */
const WORLD_PX = 512;

/**
 * The land mask's coast detail, which detail continues: three octaves at a
 * base wavelength of five mask cells, `coastRoughness * 0.3` in all,
 * normalised by the sum of their amplitudes (see `landMask.ts`).
 */
const COAST_WAVELENGTH_CELLS = 5;
const COAST_AMPLITUDE = 0.3;
const COAST_OCTAVES = 3;
const COAST_NORM = 1 + 0.5 + 0.25;

/**
 * Fine relief on plains: each octave weighs this much of the one before. Under
 * a half, so each adds less slope than the last (0.42 x 2 = 0.84) and the
 * shading converges as levels are added instead of being ruled by the finest
 * octave.
 */
const RELIEF_PERSISTENCE = 0.42;
/** Weight of the broadest octave on plains: the plain octaves sum to 0.86 of the amplitude. */
const PLAIN_FIRST_WEIGHT = 0.5;
/**
 * Fine relief in mountains: each octave down to `STEEP_DOWN_TO` metres weighs
 * this much of the one before. Over a half, so slopes steepen as one zooms in
 * (0.58 x 2 = 1.16), as on real ranges down to the hillslope; finer octaves
 * fall to `FINE_PERSISTENCE`, so slope converges - clearly, even at the level
 * where a steep octave is still fading in beside the first fine one.
 */
const MOUNTAIN_PERSISTENCE = 0.58;
const FINE_PERSISTENCE = 0.38;
const STEEP_DOWN_TO = 1000;
/**
 * Mountains: ground standing this far above the lowland around it (the lowest
 * stored height within `LOWLAND_REACH` cells) starts and finishes becoming a
 * mountain, and its relief is `MOUNTAIN_SHARE` of that height.
 */
const MOUNTAIN_FROM = 300;
const MOUNTAIN_TO = 1500;
const MOUNTAIN_SHARE = 0.55;
const LOWLAND_REACH = 4;
/**
 * Stored valleys are calm: in mountains, a place whose stored ground lies
 * below the mean of the stored ground within `VALLEY_REACH` cells by
 * `VALLEY_DEPTH` of how far that ground rises above the lowland (at least
 * `VALLEY_PROMINENCE` metres) keeps `VALLEY_CALM` of its fine relief; one
 * level with its surroundings or above them keeps all of it. Ground counts
 * as fully mountainous for this from a mountain share of `VALLEY_MOUNTAIN`.
 */
const VALLEY_REACH = 2;
const VALLEY_DEPTH = 0.15;
const VALLEY_PROMINENCE = 300;
const VALLEY_CALM = 0.35;
const VALLEY_MOUNTAIN = 0.3;
/** Relief amplitude from which ground leans towards ridges, and over how much it fully does. */
const RIDGE_FROM = 120;
const RIDGE_OVER = 400;
/**
 * How far the broadest octave leans towards ridges, and how fast finer ones
 * lean less: on rough plains, and in mountains, where finer octaves keep
 * their crests and every crest is sharper.
 */
const RIDGE_SHARE = 0.6;
const RIDGE_DECAY = 0.55;
const RIDGE_MOUNTAIN_SHARE = 1;
const RIDGE_MOUNTAIN_DECAY = 0.75;
/**
 * How round ridge crests are, larger being rounder: on rough plains and in
 * mountains. Sharper still and the noise's lattice shows as straight creases.
 */
const RIDGE_SOFTNESS = 0.1;
const RIDGE_MOUNTAIN_SOFTNESS = 0.05;
/**
 * In mountains, finer octaves are scaled down to this share in the hollows of
 * the coarser ones and kept whole on their heights: rough crests, calm floors.
 */
const HOLLOW_DETAIL = 0.2;
/** Share of its weight an octave has at the first level that adds it: detail fades in over two levels. */
const NEW_OCTAVE_SHARE = 0.5;
/** Metres along a degree of the sphere the surface noise uses (radius 6371 km). */
const METRES_PER_DEGREE = 111_195;
/**
 * Valleys are glacial troughs where their stored floor stands within
 * `GLACIAL_FULL` metres of the snowline or above it, and river valleys
 * further than `GLACIAL_REACH` below it.
 */
const GLACIAL_FULL = 700;
const GLACIAL_REACH = 1500;
/** Levels over which valleys deepen to their full depth. */
const VALLEY_FADE_LEVELS = 3;
/** Share of the ground's height a valley may cut away. */
const VALLEY_MAX_CUT = 0.7;
/** Share of the fine relief left on a valley floor. */
const VALLEY_FLOOR_RELIEF = 0.3;
/** Sediment calms the fine relief laid on it by up to this share, from this thickness in metres. */
const FILL_CALM = 0.9;
const FILL_CALM_FULL = 50;
/** Levels over which detail moves from the stored elevation to the relief skeleton's. */
const SKELETON_FADE_LEVELS = 3;
/**
 * Finer tributaries appear once the stored valleys lie this many screen
 * pixels apart, fading in over this many levels; the second generation one
 * level later.
 */
const TRIBUTARY_FROM_PX = 40;
const TRIBUTARY_FADE_LEVELS = 2;
/** Finishing erosion fades in over this many levels, half way at the first. */
const EROSION_FADE_LEVELS = 2;
/**
 * Erosion eases in from a valley floor's edge, full this share of the way
 * up its walls: it is read on a lattice coarser than the walls are steep.
 */
const EROSION_FLOOR_EASE = 0.2;

/** Skeleton share from which a cell's ground counts as the skeleton's, for the rivers in its valleys. */
const SKELETON_CELL_SHARE = 0.01;
/** Bicubic interpolation passes its samples' range by at most this share of it. */
const BICUBIC_OVERSHOOT = 0.29;
/** The sea ice is cut along this much of the coast's potential, so the cut wins at the shore. */
const ICE_COAST_CUT = 0.25;

/** The latitude furthest from the equator that a region is looked up at. */
const MOST_INSIDE = 90 - 1e-9;
/** How tall a border wiggle is against its wavelength. */
const BORDER_STEEPNESS = 0.06;
/** Share of a border's room - its distance to the rest of both outlines - a wiggle may use. */
const WIGGLE_ROOM = 0.3;
/** Samples per wavelength along a detailed border. */
const BORDER_SAMPLES_PER_WAVE = 6;

export interface Bounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export interface WorldDetail {
	/** The level of detail at an integer map zoom (MapLibre's 512-pixel tiles). */
	levelForZoom(zoom: number): number;
	/** Zoom from which the level of detail is above 0: where close-zoom drawing starts. */
	readonly thresholdZoom: number;
	/**
	 * Level from which the first generation of finer tributaries shows in
	 * mountains, at half its depth, fully a level later: the first of
	 * `tributaryLevels()`. Infinity without a relief skeleton.
	 */
	readonly tributaryLevel: number;
	/**
	 * Per generation of finer tributaries, the level from which it shows:
	 * where the valleys before it lie `TRIBUTARY_FROM_PX` screen pixels
	 * apart. Generations stop before their spacing would fall below
	 * `FINEST_SPACING_KM`. Empty without a relief skeleton. Measured on
	 * first use.
	 */
	tributaryLevels(): readonly number[];
	/**
	 * The valleys' spacing on the mountain ground, km, with each generation:
	 * see `generationSpacings`. Measures every generation.
	 */
	tributarySpacings(): readonly number[];
	/**
	 * Level from which finishing erosion shows in mountains, where a screen
	 * pixel covers its lattice's cell: at half its depth, fully a level
	 * later. Infinity without a relief skeleton.
	 */
	readonly erosionLevel: number;
	/** Land potential: positive on land, negative at sea. */
	potential(x: number, y: number, level: number): number;
	isLand(x: number, y: number, level: number): boolean;
	/**
	 * Elevation in metres, at least 1 m on land and below 0 at sea at the same
	 * level. The relief - fine octaves and river valleys - may be taken at a
	 * coarser `reliefLevel`, for generalised contours, while the coast stays at
	 * `level`.
	 */
	elevation(x: number, y: number, level: number, reliefLevel?: number): number;
	/** The rivers, in the order `riverLine` numbers them. */
	readonly rivers: readonly DetailRiver[];
	/**
	 * A river's line at a level: from level 1 smoothed, with finer meanders,
	 * and cut or lengthened at the sea and at lakes to their detailed shores.
	 * Only the stretches near `near` are detailed when it is given. Empty
	 * where the water covers all of it.
	 */
	riverLine(river: number, level: number, near?: Bounds): Position[];
	/** Indices of the rivers whose lines can reach into `bounds`. */
	riversIn(bounds: Bounds): number[];
	/** Lake potential: positive in a lake, negative outside every lake. */
	lakePotential(x: number, y: number, level: number): number;
	/** The lake whose stored cells lie nearest a place, when they lie next to it. */
	lakeNear(x: number, y: number): DetailLake | undefined;
	/** The lake at a place at a level; none at sea. */
	lakeAt(x: number, y: number, level: number): DetailLake | undefined;
	/** Whether a place can be in, or on the shore of, a lake at some level. */
	nearLake(x: number, y: number): boolean;
	/** Whether the world has any sea ice. */
	readonly icy: boolean;
	/** Sea ice: positive in it, negative on open water and on land. */
	seaIce(x: number, y: number, level: number): number;
	/**
	 * The warmest month's mean temperature, in degrees, on ground at
	 * `elevation` metres at a place: the stored summer temperature, corrected
	 * by the lapse rate for how far the ground stands above or below the
	 * stored surface. Without a climate, 0 at a snowline that falls from the
	 * equator to the poles.
	 */
	warmestMonth(x: number, y: number, elevation: number): number;
	/**
	 * A region's outline at a level, its shared borders detailed. Only the
	 * stretches near `near` are detailed when it is given; the rest keep their
	 * stored points, which is all that matters to anything clipped to it.
	 */
	regionRing(regionId: string, level: number, near?: Bounds): Position[] | undefined;
	/** The region containing a point at a level, judged by detailed outlines. */
	regionAt(x: number, y: number, level: number): string | undefined;
	/** Ids of regions whose stored outline reaches into `bounds`. */
	regionsIn(bounds: Bounds): string[];
	/**
	 * The same detail, faster for many points inside `bounds` - what a map
	 * tile samples: the rivers that can reach them are gathered once. Answers
	 * are identical everywhere.
	 */
	within(bounds: Bounds): WorldDetail;
	readonly extent: WorldExtent;
}

const cellOf = (field: DetailField) => gridOf(field.grid).cellSize;

/**
 * Detail for a world: pure functions of its stored data, a position and a
 * level of detail, computed whenever asked and never stored.
 *
 * Each continues what generation began but the stored grid could not hold:
 * the coast's own detail noise past its three stored octaves, the terrain's
 * relief past the grid's resolution, borders' wiggles at ever smaller scales.
 * Everything rebuilds from the seed, so the same world gives the same answer
 * on any thread and in any tile.
 */
export function createWorldDetail(snapshot: DetailSnapshot): WorldDetail {
	const { extent, seed } = snapshot;
	const planet = spansGlobe(extent);
	const turn = planet ? extent.maxX - extent.minX : 0;
	/** Whether the fields lie on a planet's own grid, and lines are detailed in space. */
	const space = (snapshot.height ?? snapshot.potential)?.grid.kind === 'cube';
	/** So many degrees of arc as degrees of longitude at a latitude: as they are on a map. */
	const degreesAcross = (arc: number, lat: number): number =>
		space ? arc / Math.max(1e-6, Math.cos((Math.min(90, Math.abs(lat)) * Math.PI) / 180)) : arc;
	const potentialField = snapshot.potential;
	const heightField = snapshot.height;
	const maskCell = potentialField ? cellOf(potentialField) : 1;
	const heightCell = heightField ? cellOf(heightField) : 1;
	const storedCell = Math.max(maskCell, heightCell);

	const levelForZoom = (zoom: number): number => {
		const z = Math.min(Math.floor(zoom), MAX_DETAIL_ZOOM);
		const cellPx = (storedCell * WORLD_PX * 2 ** z) / 360;
		if (cellPx <= DETAIL_THRESHOLD_PX) return 0;
		return Math.floor(Math.log2(cellPx / DETAIL_THRESHOLD_PX)) + 1;
	};
	let thresholdZoom = 0;
	while (thresholdZoom < MAX_DETAIL_ZOOM && levelForZoom(thresholdZoom) === 0) thresholdZoom++;

	// --- land and sea ---
	const coastNoise = noiseAt(rngFromString(`${seed}::landMask::coast`), extent, space);
	const coastBase = 1 / (COAST_WAVELENGTH_CELLS * maskCell);
	const coastScale = (snapshot.coastRoughness * COAST_AMPLITUDE) / COAST_NORM;
	// The coast octaves each level adds, as frequencies and weights.
	const coastOctaves = octavesByLevel((k) => {
		const octave = COAST_OCTAVES + k;
		return [coastBase * 2 ** octave, coastScale * 0.5 ** octave];
	});
	const potential = (x: number, y: number, level: number): number => {
		if (!potentialField) return -1;
		const value = sampleBicubic(potentialField, x, y);
		if (level <= 0) return value;
		const [frequencies, weights] = coastOctaves(level);
		return value + coastNoise.rawSum(x, y, frequencies, weights);
	};
	// Whether a place is land, as `potential` says, without the coast octaves
	// where they cannot change the answer: no single octave of the noise
	// exceeds 4 in size (each kernel corner adds under 1), so a place further
	// from the coast than 4 times their weights is decided by the stored field.
	const coastReach = (level: number) => 4 * coastOctaves(level)[1].reduce((a, w) => a + w, 0);
	const reachByLevel: number[] = [];
	const landAt = (x: number, y: number, level: number): boolean => {
		if (!potentialField) return false;
		const base = sampleBicubic(potentialField, x, y);
		if (level <= 0) return base > 0;
		const reach = (reachByLevel[level] ??= coastReach(level));
		if (base > reach) return true;
		if (base < -reach) return false;
		const [frequencies, weights] = coastOctaves(level);
		return base + coastNoise.rawSum(x, y, frequencies, weights) > 0;
	};

	// --- elevation ---
	// How much fine relief a place can take, and how mountainous it is, as
	// fields on the stored grid sampled as smooth splines, so no crease along
	// the stored cells shows in the shading.
	const relief = heightField ? reliefFields(heightField) : undefined;
	// Sampled together: amplitude, mountain share, the mean height around, its reach.
	const reliefLayers = relief
		? [relief.amplitude, relief.mountain, relief.around, relief.reach]
		: [];
	const reliefAt = new Float64Array(4);
	const reliefNoise = noiseAt(rngFromString(`${seed}::height::relief`), extent, space);
	// An octave's wavelength in metres, at the world's middle latitude.
	const cellMetres =
		heightCell * METRES_PER_DEGREE * Math.cos((((extent.minY + extent.maxY) / 2) * Math.PI) / 180);
	const reliefOctaves = reliefSpectrum(heightCell, cellMetres);
	const octaveValues = new Float64Array(64);
	/**
	 * The fine relief's noise, -1 to 1 in all. Plains sum plain octaves; rough
	 * ground leans towards round ridges, and mountains take the mountain
	 * spectrum, with finer octaves calmed in the hollows of coarser ones.
	 */
	const fineNoise = (
		x: number,
		y: number,
		level: number,
		amplitude: number,
		mountain: number
	): number => {
		const { frequencies, plain, steep } = reliefOctaves(level);
		const rough = Math.min(1, Math.max(0, (amplitude - RIDGE_FROM) / RIDGE_OVER));
		if (rough === 0 && mountain === 0) return reliefNoise.rawSum(x, y, frequencies, plain);
		reliefNoise.rawEach(x, y, frequencies, octaveValues);
		let sum = 0;
		let coarse = 0;
		let coarseWeight = 0;
		let lean = (RIDGE_SHARE + (RIDGE_MOUNTAIN_SHARE - RIDGE_SHARE) * mountain) * rough;
		const decay = RIDGE_DECAY + (RIDGE_MOUNTAIN_DECAY - RIDGE_DECAY) * mountain;
		const softness = RIDGE_SOFTNESS + (RIDGE_MOUNTAIN_SOFTNESS - RIDGE_SOFTNESS) * mountain;
		const root = Math.sqrt(softness);
		const span = Math.sqrt(1 + softness) - root;
		for (let k = 0; k < level; k++) {
			const n = octaveValues[k]!;
			// A ridge with a rounded crest where the noise crosses zero, 1 on the
			// crest to -1 where the noise peaks: blended, the octave stays within -1 to 1.
			const ridge = 1 - (2 * (Math.sqrt(n * n + softness) - root)) / span;
			const value = n + (ridge - n) * lean;
			const weight = plain[k]! + (steep[k]! - plain[k]!) * mountain;
			let scale = 1;
			if (k > 0 && mountain > 0) {
				// Where the coarser octaves so far stand, -1 (hollow) to 1 (height).
				const height = coarse / coarseWeight;
				const kept = HOLLOW_DETAIL + ((1 - HOLLOW_DETAIL) * (height + 1)) / 2;
				scale = 1 + (Math.min(1, Math.max(HOLLOW_DETAIL, kept)) - 1) * mountain;
			}
			sum += weight * scale * value;
			coarse += weight * value;
			coarseWeight += weight;
			lean *= decay;
		}
		return sum;
	};
	// Glaciers ran where the valley floor reaches near the snowline: there,
	// valleys are troughs.
	const glacial =
		heightField && (snapshot.glaciation ?? 0) > 0
			? (x: number, y: number) => {
					const snowline = latitudeSnowline(y);
					return smoothstep(
						snowline - GLACIAL_REACH,
						snowline - GLACIAL_FULL,
						sampleBicubic(heightField, x, y)
					);
				}
			: undefined;
	// --- lakes and sea ice ---
	const lakes = createLakes(snapshot.lakes, seed, extent);
	const lakeAt = (x: number, y: number, level: number): DetailLake | undefined => {
		const lake = lakes?.at(x, y, level);
		return lake && landAt(x, y, level) ? lake : undefined;
	};
	const iceField = snapshot.seaIce;
	let iceCut = 0;
	const seaIce = (x: number, y: number, level: number): number => {
		if (!iceField || !potentialField) return -1;
		if (iceCut === 0) {
			let most = 1e-9;
			for (const v of potentialField.data) most = Math.max(most, Math.abs(v));
			iceCut = ICE_COAST_CUT / most;
		}
		return Math.min(sampleBicubic(iceField, x, y), -iceCut * potential(x, y, level));
	};

	// --- rivers and their valleys ---
	const rivers = snapshot.rivers ?? [];
	const seaPossible = potentialField ? cellwiseLowest(potentialField) : undefined;
	const channelField = snapshot.skeleton ? aroundShare(snapshot.skeleton.share) : undefined;
	const lines = createRiverLines(rivers, {
		seed,
		extent,
		space,
		cell: heightCell,
		halfWidth: (order) => valleyHalfWidth(heightCell, order),
		...(snapshot.skeleton
			? {
					share: (x, y) => sampleBicubic(snapshot.skeleton!.share, x, y),
					channel: (x, y) => sampleBilinear(channelField!, x, y)
				}
			: {}),
		inWater: (water: RiverWater, x, y, level) =>
			water === 'sea' ? !landAt(x, y, level) : lakeAt(x, y, level)?.index === water,
		mayBeWater: (water, box, level) => {
			if (!potentialField) return false;
			const reach = (reachByLevel[level] ??= coastReach(level));
			const { columnDegrees: cellX, cellHeight: cellY } = asLonLat(gridOf(potentialField.grid));
			for (let y = box.minY; ; y = Math.min(box.maxY, y + cellY)) {
				for (let x = box.minX; ; x = Math.min(box.maxX, x + cellX)) {
					if (water === 'sea' ? seaPossible!(x, y) <= reach : lakes?.close(x, y)) return true;
					if (x >= box.maxX) break;
				}
				if (y >= box.maxY) break;
			}
			return false;
		},
		mayBeWaterNear: (water, x, y, level) => {
			if (!potentialField) return false;
			if (water !== 'sea') return lakes?.close(x, y) ?? false;
			return seaPossible!(x, y) <= (reachByLevel[level] ??= coastReach(level));
		}
	});
	const valleys = createValleys(rivers, extent, heightCell, glacial, lines, space);
	const valley: ValleySample = { carve: 0, near: 1, channel: 0 };
	const riverBounds: Bounds[] = [];
	const riversIn = (box: Bounds): number[] => {
		const out: number[] = [];
		rivers.forEach(({ points, order }, r) => {
			const b = (riverBounds[r] ??= boundsOf(points));
			// Past its stored line, a river strays a little, or a cell into water.
			const grow = heightCell + lines.stray(order);
			if (b.minY - grow > box.maxY || b.maxY + grow < box.minY) return;
			const wide = degreesAcross(
				grow,
				Math.min(largest(b.minY, b.maxY), largest(box.minY, box.maxY)) + grow
			);
			for (const dx of planet ? [0, turn, -turn] : [0]) {
				if (b.minX - wide + dx <= box.maxX && b.maxX + wide + dx >= box.minX) {
					out.push(r);
					break;
				}
			}
		});
		return out;
	};
	// The relief skeleton: inside its domain, the mountains are its own.
	// Prepared on first use, once per thread.
	const skeleton = snapshot.skeleton;
	let prepared: PreparedSkeleton | undefined;
	const prepareOnce = (): PreparedSkeleton =>
		(prepared ??= prepareSkeleton(skeleton!.curves, {
			extent,
			seed: skeleton!.seed,
			variation: skeleton!.variation,
			terrain: (x, y, out) => {
				const target = sampleBicubic(skeleton!.target, x, y);
				out[0] = target;
				out[1] = Math.max(0, Math.min(target, sampleBicubic(skeleton!.base, x, y)));
			}
		}));
	// The valleys' spacing with each generation of finer tributaries, and
	// the level each shows from: where the valleys before it span
	// TRIBUTARY_FROM_PX screen pixels. A stored cell spans
	// DETAIL_THRESHOLD_PX pixels at level 1, twice as many each level on.
	// Measured a generation at a time, as the levels reached need them.
	const levelFor = (spacing: number): number =>
		1 +
		Math.max(
			0,
			Math.ceil(
				Math.log2(
					(TRIBUTARY_FROM_PX * heightCell * KM_PER_DEGREE) / (DETAIL_THRESHOLD_PX * spacing)
				)
			)
		);
	const shareField = (x: number, y: number) => sampleBilinear(skeleton!.share, x, y);
	const spacingsUpTo = (generations: number): readonly number[] =>
		skeleton ? generationSpacings(prepareOnce(), shareField, generations) : [];
	const tributaryLevels: number[] = [];
	let levelsKnown = !skeleton;
	/** The generations that show at a level, each with the level it shows from. */
	const levelsUpTo = (reliefLevel: number): readonly number[] => {
		while (!levelsKnown) {
			const g = tributaryLevels.length + 1;
			const before = spacingsUpTo(g - 1);
			if (before.length < g) {
				levelsKnown = true;
				break;
			}
			const level = levelFor(before[g - 1]!);
			// Not yet showing: whether it exists can wait.
			if (reliefLevel <= level - 1) break;
			if (spacingsUpTo(g).length <= g) {
				levelsKnown = true;
				break;
			}
			tributaryLevels.push(level);
		}
		return tributaryLevels;
	};
	const shares = new Float64Array(MAX_GENERATIONS);
	/** Each generation's share at a level. */
	const tributaryShares = (reliefLevel: number): Float64Array => {
		const levels = levelsUpTo(reliefLevel);
		for (let g = 0; g < levels.length; g++) {
			shares[g] = ease((reliefLevel - (levels[g]! - 1)) / TRIBUTARY_FADE_LEVELS);
		}
		return shares;
	};
	// The level from which finishing erosion shows: where a pixel covers a
	// cell of its lattice.
	const erosionLevel = skeleton
		? 1 +
			Math.max(
				0,
				Math.ceil(Math.log2((heightCell * KM_PER_DEGREE) / (DETAIL_THRESHOLD_PX * EROSION_CELL_KM)))
			)
		: Infinity;
	const erosionShare = (reliefLevel: number): number =>
		skeleton?.finishingErosion === false
			? 0
			: ease((reliefLevel - (erosionLevel - 1)) / EROSION_FADE_LEVELS);
	const floor: SkeletonFloor = { blend: 1, bed: -Infinity, channel: 0 };
	// Sediment laid flat stays flat: the stored elevation, smoothly
	// interpolated, is the ground's floor there, which only water cuts into.
	const sediment = snapshot.sediment;
	const filled = sediment ? filledShare(sediment) : undefined;
	/**
	 * The plains' detail at a place: the fine relief, calmed in stored
	 * valleys and on sediment, and the valleys cut along the rivers.
	 */
	const plainsAt = (
		valleys: Valleys,
		x: number,
		y: number,
		stored: number,
		reliefLevel: number,
		fill: number
	): number => {
		let value = stored;
		sampleBSplines(reliefLayers, x, y, reliefAt);
		const amplitude = reliefAt[0]!;
		const mountain = reliefAt[1]!;
		let fine = amplitude * fineNoise(x, y, reliefLevel, amplitude, mountain);
		if (mountain > 0) {
			// Calm in the valleys the stored erosion cut.
			fine *= valleyCalm(storedValley(value, reliefAt[2]!, reliefAt[3]!), mountain);
		}
		if (fill > 0) {
			fine *= 1 - FILL_CALM * smoothstep(0, FILL_CALM_FULL, sampleBilinear(sediment!, x, y));
			// Never below the fill, before the rivers cut into it.
			if (fine < 0) fine *= 1 - fill;
		}
		valleys.along(reliefLevel).at(x, y, amplitude, valley);
		if (valley.near < 1) {
			// Valley floors are calm, and the valley cuts but never drowns the ground.
			value += fine * (VALLEY_FLOOR_RELIEF + (1 - VALLEY_FLOOR_RELIEF) * ease(valley.near));
			const carve =
				(valley.carve + valley.channel!) * Math.min(1, reliefLevel / VALLEY_FADE_LEVELS);
			value -= Math.min(carve, VALLEY_MAX_CUT * Math.max(0, value));
		} else {
			value += fine;
		}
		return value;
	};
	/**
	 * The skeleton's ground at a place, as the height stage blends it into
	 * the terrain: towards its elevation function by the stored share. With
	 * `fill`, `floor` tells how deep the valley's channel is there.
	 */
	const mountainsAt = (
		x: number,
		y: number,
		share: number,
		reliefLevel: number,
		fill: number
	): number => {
		const target = sampleBicubic(skeleton!.target, x, y);
		const base = Math.max(0, Math.min(target, sampleBicubic(skeleton!.base, x, y)));
		const prepared = prepareOnce();
		const worn = erosionShare(reliefLevel);
		let e = skeletonElevation(
			prepared,
			x,
			y,
			target,
			base,
			tributaryShares(reliefLevel),
			// The finer octaves of the high ground's texture, one a level from
			// where erosion shows: octave k half there at erosionLevel + k - 1.
			Math.max(0, reliefLevel - erosionLevel + 2),
			// Where the stored valleys' floors lie only matters to erosion and sediment.
			worn > 0 || fill > 0 ? floor : undefined
		);
		if (worn > 0 && floor.blend > 0) {
			// None on the floors, and never below the valley's bed.
			const wear = worn * Math.min(1, floor.blend / EROSION_FLOOR_EASE);
			e = Math.max(e + wear * finishingErosion(prepared, x, y), Math.min(e, floor.bed));
		}
		return Math.max(Math.min(1, target), target + share * (e - target));
	};
	const elevationWith =
		(valleys: Valleys) =>
		(x: number, y: number, level: number, reliefLevel = level): number => {
			if (!heightField) return 0;
			const stored = sampleBicubic(heightField, x, y);
			let value = stored;
			if (reliefLevel > 0 && relief) {
				const share = skeleton ? Math.min(1, Math.max(0, sampleBicubic(skeleton.share, x, y))) : 0;
				// The plains' detail where the skeleton leaves the ground its own;
				// the skeleton's, faded in over its first levels, where it shapes it.
				const fill = filled ? filled(x, y) : 0;
				if (share < 1) {
					value += (1 - share) * (plainsAt(valleys, x, y, stored, reliefLevel, fill) - stored);
				}
				if (share > 0) {
					const fade = ease(reliefLevel / SKELETON_FADE_LEVELS);
					// The mountains are shaped without the sediment laid on them since:
					// without it back, the ground would step down where they begin.
					const laid = sediment ? (1 - share) * sampleBicubic(sediment, x, y) : 0;
					let ground = mountainsAt(x, y, share, reliefLevel, fill) + laid;
					// Sediment fills the valleys to its own level, but for their channels.
					if (fill > 0) {
						// A river off the skeleton's own valleys cuts a channel as deep.
						sampleBSplines(reliefLayers, x, y, reliefAt);
						valleys.along(reliefLevel).at(x, y, reliefAt[0]!, valley);
						const channel = Math.max(floor.channel, Math.min(CHANNEL_DEPTH, valley.channel ?? 0));
						const level = stored - share * channel;
						// Where the ground stands above the sediment, only its channel cuts down to it.
						const cut = ground > level ? channel / CHANNEL_DEPTH : 1;
						ground += fill * cut * (level - ground);
					}
					value += fade * (ground - stored);
				}
			}
			// The coast decides; elevation never contradicts it. Lakes likewise.
			if (!landAt(x, y, level)) return Math.min(value, -1);
			if (level > 0 && lakes) value = lakes.hold(x, y, level, value);
			return Math.max(value, 1);
		};
	const elevation = elevationWith(valleys);

	// --- climate ---
	const summer = snapshot.summer;
	const lapse = snapshot.lapseRate;
	const warmestMonth = (x: number, y: number, e: number): number => {
		const ground = Math.max(0, e);
		if (summer && heightField) {
			// The climate is stored for the stored surface, sea level at sea.
			const stored = Math.max(0, sampleBicubic(heightField, x, y));
			return sampleBilinear(summer, x, y) - (lapse * (ground - stored)) / 1000;
		}
		const snowline = latitudeSnowline(y);
		return (lapse * (snowline - ground)) / 1000;
	};

	// --- borders ---
	const rings = new Map(snapshot.regions.map((r) => [r.id, r.ring]));
	const neighboursOf = new Map<string, string[]>();
	for (const [a, b] of snapshot.neighbours) {
		neighboursOf.set(a, [...(neighboursOf.get(a) ?? []), b]);
		neighboursOf.set(b, [...(neighboursOf.get(b) ?? []), a]);
	}
	const bounds = new Map<string, Bounds>();
	for (const [id, ring] of rings) bounds.set(id, boundsOf(ring));
	const borderNoise = createNoise2D(rngFromString(`${seed}::detail::border`));
	const surface = space ? inSpace : onMap(extent);

	/**
	 * A pair's shared runs, in the lower id's ring order and frame, each with
	 * the room at every vertex: its distance to the rest of both regions'
	 * outlines. A wiggle may use only part of it, so two borders forming a
	 * sliver of a region can never wiggle into each other. Measured on both
	 * regions, so both see the same room and the same detailed border.
	 */
	const runCache = new Map<string, { run: Position[]; room: number[] }[]>();
	const runsOf = (a: string, b: string) => {
		const key = `${a}|${b}`;
		let runs = runCache.get(key);
		if (!runs) {
			const ringA = rings.get(a);
			const ringB = rings.get(b);
			runs = [];
			if (ringA && ringB) {
				for (const piece of brokenAtCut(sharedRuns(ringA, ringB, turn), [ringA, ringB], turn)) {
					const run = shiftTo(piece, frameShift(piece, ringA, turn));
					const shiftB = frameShift(run, ringB, turn);
					const others = [ringA, shiftTo(ringB, -shiftB)];
					runs.push({ run, room: roomAlong(run, others, space) });
				}
			}
			runCache.set(key, runs);
		}
		return runs;
	};

	/**
	 * A shared run, detailed: resampled along its own length on a lattice of
	 * that length - so every tile samples the same points - and pushed along
	 * a smoothly varying normal by waves keyed by the pair, each half the
	 * size of the last, faded to nothing at both ends.
	 */
	const detailRun = (
		run: Position[],
		room: number[],
		pairKey: string,
		level: number,
		near?: Bounds
	): Position[] => {
		if (level <= 0 || run.length < 2) return run;
		const places = surface.places(run);
		const along = [0];
		for (let i = 1; i < run.length; i++) {
			along.push(along[i - 1]! + sizeOf(lessOf(places[i]!, places[i - 1]!)));
		}
		const total = along[along.length - 1]!;
		if (total <= 0) return run;
		const normals = vertexNormals(places, surface);
		const fade = Math.min(total / 2, 2 * maskCell);
		const offset = (hashString(pairKey)[0] % 100_000) * 0.731;
		const finest = maskCell / 2 ** (level - 1);
		const spacing = finest / BORDER_SAMPLES_PER_WAVE;
		const reach = 2 * BORDER_STEEPNESS * maskCell;
		const wanted = (a: Position, b: Position) => {
			if (!near) return true;
			const wide = degreesAcross(
				reach,
				Math.min(largest(a[1], b[1]), largest(near.minY, near.maxY)) + reach
			);
			return (
				Math.max(a[0], b[0]) >= near.minX - wide &&
				Math.min(a[0], b[0]) <= near.maxX + wide &&
				Math.max(a[1], b[1]) >= near.minY - reach &&
				Math.min(a[1], b[1]) <= near.maxY + reach
			);
		};
		const at = (segment: number, s: number): Position => {
			const a = places[segment]!;
			const b = places[segment + 1]!;
			const length = along[segment + 1]! - along[segment]! || 1;
			const t = (s - along[segment]!) / length;
			const na = normals[segment]!;
			const nb = normals[segment + 1]!;
			const normal = na.map((v, c) => v + (nb[c]! - v) * t) as Point;
			const n = sizeOf(normal) || 1;
			let push = 0;
			for (let k = 1; k <= level; k++) {
				const wavelength = maskCell / 2 ** (k - 1);
				push += BORDER_STEEPNESS * wavelength * borderNoise(s / wavelength, offset + k * 17.3);
			}
			// Faded in over a couple of cells from each end, smoothly: borders can
			// meet at a junction at a sharp angle, and a wiggle growing from the
			// junction as fast as a sine would cross the border beside it.
			push *= ease(s / fade) * ease((total - s) / fade);
			const space = WIGGLE_ROOM * (room[segment]! + (room[segment + 1]! - room[segment]!) * t);
			push = Math.max(-space, Math.min(space, push));
			return surface.position(
				a.map((v, c) => v + (b[c]! - v) * t + (normal[c]! / n) * push) as Point,
				run[segment]![0] + (run[segment + 1]![0] - run[segment]![0]) * t
			);
		};
		const out: Position[] = [run[0]!];
		for (let segment = 0; segment < run.length - 1; segment++) {
			const end = along[segment + 1]!;
			if (wanted(run[segment]!, run[segment + 1]!)) {
				let m = Math.floor(along[segment]! / spacing) + 1;
				for (; m * spacing < end; m++) out.push(at(segment, m * spacing));
			}
			if (segment < run.length - 2) {
				// The stored vertex itself, on the lattice's curve when detailed.
				out.push(wanted(run[segment]!, run[segment + 1]!) ? at(segment, end) : run[segment + 1]!);
			}
		}
		out.push(run[run.length - 1]!);
		return out;
	};

	const regionRing = (regionId: string, level: number, near?: Bounds): Position[] | undefined => {
		const ring = rings.get(regionId);
		if (!ring || level <= 0) return ring;
		// Which neighbour, and which of its runs, owns each segment of this ring.
		const owner = new Map<string, { pair: string; detailed: Position[] }>();
		for (const other of neighboursOf.get(regionId) ?? []) {
			const low = regionId < other ? regionId : other;
			const high = regionId < other ? other : regionId;
			const pair = `${low}|${high}`;
			for (const { run, room } of runsOf(low, high)) {
				// The lower id's run, detailed in its frame, then turned round and
				// moved into this ring's frame when this is the higher id.
				let placed = run;
				let dx = 0;
				if (regionId !== low) {
					placed = [...run].reverse();
					dx = frameShift(placed, ring, turn);
				}
				const nearHere =
					near && dx !== 0 ? { ...near, minX: near.minX - dx, maxX: near.maxX - dx } : near;
				let detailed = detailRun(run, room, pair, level, nearHere);
				if (regionId !== low) detailed = shiftTo([...detailed].reverse(), dx);
				const key = segmentKey(shiftTo([placed[0]!], dx)[0]!, shiftTo([placed[1]!], dx)[0]!);
				owner.set(key, { pair, detailed });
			}
		}
		const n = ring.length - 1;
		const out: Position[] = [];
		let i = 0;
		// Start where a run starts, so no run is split across the ring's ends.
		let start = 0;
		for (let k = 0; k < n; k++) {
			if (owner.has(segmentKey(ring[k]!, ring[k + 1]!))) {
				start = k;
				break;
			}
		}
		const covered = new Set<number>();
		for (let step = 0; step < n; step++) {
			i = (start + step) % n;
			if (covered.has(i)) continue;
			const hit = owner.get(segmentKey(ring[i]!, ring[(i + 1) % n]!));
			if (hit) {
				// Emit the detailed run except its last point, which the next
				// stretch starts with, and skip the stored vertices it replaces.
				const runLength = countRun(ring, i, hit.detailed, n);
				for (let k = 0; k < hit.detailed.length - 1; k++) out.push(hit.detailed[k]!);
				for (let k = 0; k < runLength; k++) covered.add((i + k) % n);
			} else {
				out.push(ring[i]!);
				covered.add(i);
			}
		}
		out.push(out[0]!);
		return out;
	};

	const regionsIn = (box: Bounds): string[] => {
		const out: string[] = [];
		for (const [id, b] of bounds) {
			for (const dx of planet ? [0, turn, -turn] : [0]) {
				if (
					b.maxX + dx >= box.minX &&
					b.minX + dx <= box.maxX &&
					b.maxY >= box.minY &&
					b.minY <= box.maxY
				) {
					out.push(id);
					break;
				}
			}
		}
		return out;
	};

	const regionAt = (x: number, lat: number, level: number): string | undefined => {
		// A ring round a pole runs along the pole's own latitude: just inside it.
		const y = space ? Math.max(-MOST_INSIDE, Math.min(MOST_INSIDE, lat)) : lat;
		const xs = planet ? [x, x + turn, x - turn] : [x];
		const inRing = (ring: Position[] | undefined) =>
			!!ring && xs.some((px) => pointInRing(ring, px, y));
		let stored: string | undefined;
		for (const [id, ring] of rings) {
			const b = bounds.get(id)!;
			if (!xs.some((px) => px >= b.minX && px <= b.maxX) || y < b.minY || y > b.maxY) continue;
			if (inRing(ring)) {
				stored = id;
				break;
			}
		}
		if (level <= 0) return stored;
		const near: Bounds = {
			minX: x - degreesAcross(maskCell, y),
			maxX: x + degreesAcross(maskCell, y),
			minY: y - maskCell,
			maxY: y + maskCell
		};
		const candidates = stored ? [stored, ...(neighboursOf.get(stored) ?? [])] : regionsIn(near);
		for (const id of candidates) {
			if (inRing(regionRing(id, level, near))) return id;
		}
		return stored;
	};

	const detail: WorldDetail = {
		levelForZoom,
		thresholdZoom,
		get tributaryLevel() {
			return levelsUpTo(Infinity)[0] ?? Infinity;
		},
		tributaryLevels: () => levelsUpTo(Infinity),
		tributarySpacings: () => [...spacingsUpTo(MAX_GENERATIONS)],
		erosionLevel,
		potential,
		isLand: landAt,
		elevation,
		rivers,
		riverLine: lines.line,
		riversIn,
		lakePotential: (x, y, level) => lakes?.potential(x, y, level) ?? -1,
		lakeNear: (x, y) => lakes?.nearest(x, y),
		lakeAt,
		nearLake: (x, y) => lakes?.close(x, y) ?? false,
		icy: iceField !== undefined,
		seaIce,
		warmestMonth,
		regionRing,
		regionAt,
		regionsIn,
		extent,
		within: (bounds) => ({ ...detail, elevation: elevationWith(valleys.within(bounds)) })
	};
	return detail;
}

/**
 * For a place, a value its field's interpolation cannot fall below anywhere
 * within a cell of it.
 */
function cellwiseLowest(field: DetailField): (x: number, y: number) => number {
	const { data } = field;
	const kept = new Map<number, number>();
	const on = gridOf(field.grid);
	if (on instanceof CubeSphereGrid) {
		return (x, y) => {
			const key = cellOn(on, x, y);
			let lowest = kept.get(key);
			if (lowest !== undefined) return lowest;
			let lo = Infinity;
			let hi = -Infinity;
			// The cells up to three steps away, into the next faces too.
			let ring = [key];
			const met = new Set(ring);
			for (let step = 0; step <= 3; step++) {
				const next: number[] = [];
				for (const i of ring) {
					lo = Math.min(lo, data[i]!);
					hi = Math.max(hi, data[i]!);
					for (let d = 1; d <= 8; d++) {
						const j = on.neighbour(i, d);
						if (j < 0 || met.has(j)) continue;
						met.add(j);
						next.push(j);
					}
				}
				ring = next;
			}
			lowest = lo - BICUBIC_OVERSHOOT * (hi - lo);
			kept.set(key, lowest);
			return lowest;
		};
	}
	const grid = asLonLat(on);
	const place: Position = [0, 0];
	return (x, y) => {
		grid.columnsAndRows(x, y, place);
		const c = Math.floor(place[0]);
		const r = Math.floor(place[1]);
		const key = r * (grid.columns + 8) + c;
		let lowest = kept.get(key);
		if (lowest === undefined) {
			let lo = Infinity;
			let hi = -Infinity;
			for (let j = r - 3; j <= r + 3; j++) {
				for (let i = c - 3; i <= c + 3; i++) {
					const v = data[grid.cellHeld(i, j)]!;
					if (v < lo) lo = v;
					if (v > hi) hi = v;
				}
			}
			lowest = lo - BICUBIC_OVERSHOOT * (hi - lo);
			kept.set(key, lowest);
		}
		return lowest;
	};
}

/**
 * How much of a place is filled with sediment: 1 all over the cells holding
 * any, falling smoothly to 0 one stored cell away from them.
 */
function filledShare(sediment: DetailField): (x: number, y: number) => number {
	const { data } = sediment;
	const on = gridOf(sediment.grid);
	if (on instanceof CubeSphereGrid) {
		return (x, y) => {
			const [face, u, v] = spotOn(on, x, y);
			const c = Math.min(on.size - 1, Math.floor(u));
			const r = Math.min(on.size - 1, Math.floor(v));
			let nearest = 1;
			for (let j = r - 1; j <= r + 1; j++) {
				const dy = Math.max(0, j - v, v - j - 1);
				for (let i = c - 1; i <= c + 1; i++) {
					const cell = on.cellBeside(face, i, j);
					if (cell < 0 || !(data[cell]! > 0)) continue;
					const dx = Math.max(0, i - u, u - i - 1);
					nearest = Math.min(nearest, dx * dx + dy * dy);
				}
			}
			return ease(1 - Math.sqrt(nearest));
		};
	}
	const grid: LonLatGrid = asLonLat(on);
	const place: Position = [0, 0];
	return (x, y) => {
		const [u, v] = grid.columnsAndRows(x, y, place);
		const c = Math.floor(u);
		const r = Math.floor(v);
		let nearest = 1;
		for (let j = Math.max(0, r - 1); j <= Math.min(grid.rows - 1, r + 1); j++) {
			const dy = Math.max(0, j - v, v - j - 1);
			for (let i = c - 1; i <= c + 1; i++) {
				const column = grid.column(i);
				if (column < 0 || !(data[j * grid.columns + column]! > 0)) continue;
				const dx = Math.max(0, i - u, u - i - 1);
				nearest = Math.min(nearest, dx * dx + dy * dy);
			}
		}
		return ease(1 - Math.sqrt(nearest));
	};
}

/** 1 in and around every cell the skeleton has a share of, 0 elsewhere. */
function aroundShare(share: DetailField): DetailField {
	const { data } = share;
	const grid = gridOf(share.grid);
	const out = new Float32Array(data.length);
	for (let i = 0; i < data.length; i++) {
		if (!(data[i]! > SKELETON_CELL_SHARE)) continue;
		out[i] = 1;
		for (let d = 1; d <= 8; d++) {
			const j = grid.neighbour(i, d);
			if (j >= 0) out[j] = 1;
		}
	}
	return { ...share, data: out };
}

/**
 * The octaves detail adds at each level - the first `level` of an endless
 * series, each given as its frequency and weight - built once per level.
 */
function octavesByLevel(
	octave: (k: number) => [frequency: number, weight: number]
): (level: number) => [Float64Array, Float64Array] {
	const byLevel: [Float64Array, Float64Array][] = [];
	return (level) => {
		let octaves = byLevel[level];
		if (!octaves) {
			const frequencies = new Float64Array(level);
			const weights = new Float64Array(level);
			for (let k = 0; k < level; k++) [frequencies[k], weights[k]] = octave(k);
			octaves = byLevel[level] = [frequencies, weights];
		}
		return octaves;
	};
}

/** 0 at 0, 1 from 1 on, with zero slope at both ends. */
function ease(t: number): number {
	const c = Math.min(1, Math.max(0, t));
	return c * c * (3 - 2 * c);
}

/**
 * The fine relief's octaves at each level, built once per level: their
 * frequencies, and their weights on plains and in mountains. The newest
 * octave of a level comes in at `NEW_OCTAVE_SHARE` of its weight.
 *
 * Plain weights fall by `RELIEF_PERSISTENCE` from `PLAIN_FIRST_WEIGHT`, as
 * they always have. Mountain weights fall by `MOUNTAIN_PERSISTENCE` while the
 * octave's wavelength is at least `STEEP_DOWN_TO` metres and by
 * `FINE_PERSISTENCE` after, normalised so the whole endless series sums to 1:
 * the relief never exceeds its amplitude.
 */
function reliefSpectrum(
	cell: number,
	cellMetres: number
): (level: number) => { frequencies: Float64Array; plain: Float64Array; steep: Float64Array } {
	const OCTAVES = 64;
	const steepAll = new Float64Array(OCTAVES);
	let raw = 1;
	let total = 0;
	for (let k = 0; k < OCTAVES; k++) {
		if (k > 0) {
			raw *= cellMetres / 2 ** k >= STEEP_DOWN_TO ? MOUNTAIN_PERSISTENCE : FINE_PERSISTENCE;
		}
		steepAll[k] = raw;
		total += raw;
	}
	for (let k = 0; k < OCTAVES; k++) steepAll[k]! /= total;
	const byLevel: { frequencies: Float64Array; plain: Float64Array; steep: Float64Array }[] = [];
	return (level) => {
		let octaves = byLevel[level];
		if (!octaves) {
			const frequencies = new Float64Array(level);
			const plain = new Float64Array(level);
			const steep = new Float64Array(level);
			for (let k = 0; k < level; k++) {
				const share = k === level - 1 ? NEW_OCTAVE_SHARE : 1;
				frequencies[k] = 2 ** k / cell;
				plain[k] = share * PLAIN_FIRST_WEIGHT * RELIEF_PERSISTENCE ** k;
				steep[k] = share * steepAll[k]!;
			}
			octaves = byLevel[level] = { frequencies, plain, steep };
		}
		return octaves;
	};
}

/** Hermite step from 0 at `from` to 1 at `to`. */
function smoothstep(from: number, to: number, value: number): number {
	return ease((value - from) / (to - from));
}

/**
 * The fine relief's amplitude and mountainness at each stored cell.
 *
 * On plains the amplitude is a quarter of the elevation range around the
 * cell, plus 20 m. A cell standing well above the lowland around it - the
 * lowest stored height within `LOWLAND_REACH` cells, never below the sea - is
 * a mountain, and its amplitude moves to `MOUNTAIN_SHARE` of that height: a
 * range gets relief in proportion to how far it rises, never more than it.
 *
 * For stored valleys, `around` is the mean stored height within
 * `VALLEY_REACH` cells, and `reach` how far that ground stands above the
 * lowland (at least `VALLEY_PROMINENCE` metres): see `storedValley`.
 */
export function reliefFields(field: DetailField): {
	amplitude: DetailField;
	mountain: DetailField;
	around: DetailField;
	reach: DetailField;
} {
	const { data } = field;
	const grid = gridOf(field.grid);
	const { columns: width, rows: height } = grid;
	const amplitude = new Float32Array(width * height);
	const mountain = new Float32Array(width * height);
	const aroundData = new Float32Array(width * height);
	const reachData = new Float32Array(width * height);
	let at = (r: number, c: number) =>
		data[Math.min(height - 1, Math.max(0, r)) * width + Math.min(width - 1, Math.max(0, c))]!;
	if (grid instanceof CubeSphereGrid) {
		// Rows run through the faces one after another, each with a margin of the next ones' cells.
		const faces = grid.panels(LOWLAND_REACH).map((panel) => grid.pad(data, panel));
		const across = width + 2 * LOWLAND_REACH;
		let own = 0;
		at = (r, c) => faces[own]![(r - own * width + LOWLAND_REACH) * across + c + LOWLAND_REACH]!;
		for (; own < 6; own++) fill(own * width, (own + 1) * width);
	} else fill(0, height);
	return {
		amplitude: { ...field, data: amplitude },
		mountain: { ...field, data: mountain },
		around: { ...field, data: aroundData },
		reach: { ...field, data: reachData }
	};

	function fill(from: number, to: number): void {
		const cells = (2 * VALLEY_REACH + 1) ** 2;
		for (let r = from; r < to; r++) {
			for (let c = 0; c < width; c++) {
				let lo = Infinity;
				let hi = -Infinity;
				let lowland = Infinity;
				let sum = 0;
				for (let dr = -LOWLAND_REACH; dr <= LOWLAND_REACH; dr++) {
					for (let dc = -LOWLAND_REACH; dc <= LOWLAND_REACH; dc++) {
						const v = at(r + dr, c + dc);
						if (v < lowland) lowland = v;
						if (Math.abs(dr) <= 1 && Math.abs(dc) <= 1) {
							if (v < lo) lo = v;
							if (v > hi) hi = v;
						}
						if (Math.abs(dr) <= VALLEY_REACH && Math.abs(dc) <= VALLEY_REACH) sum += v;
					}
				}
				const base = Math.max(0, lowland);
				const plain = 0.25 * (hi - lo) + 20;
				const prominence = Math.max(0, data[r * width + c]! - base);
				const m = smoothstep(MOUNTAIN_FROM, MOUNTAIN_TO, prominence);
				amplitude[r * width + c] = plain + m * (MOUNTAIN_SHARE * prominence - plain);
				mountain[r * width + c] = m;
				const mean = sum / cells;
				aroundData[r * width + c] = mean;
				reachData[r * width + c] = Math.max(mean - base, VALLEY_PROMINENCE);
			}
		}
	}
}

/** Noise at places of the world: on a planet's own grid, from their direction, worked out once. */
function noiseAt(
	rng: ReturnType<typeof rngFromString>,
	extent: WorldExtent,
	space: boolean
): Pick<SurfaceNoise, 'rawSum' | 'rawEach'> {
	const noise = createSurfaceNoise(rng, extent);
	if (!space) return noise;
	return {
		rawSum(x, y, frequencies, weights) {
			const [dx, dy, dz] = directionAt(x, y);
			return noise.rawSumAt(dx, dy, dz, frequencies, weights);
		},
		rawEach(x, y, frequencies, out) {
			const [dx, dy, dz] = directionAt(x, y);
			noise.rawEachAt(dx, dy, dz, frequencies, out);
		}
	};
}

/** The larger of two latitudes, whichever side of the equator they lie. */
const largest = (a: number, b: number): number => Math.max(Math.abs(a), Math.abs(b));

/** `a` less `b`. */
const lessOf = (a: Point, b: Point): Point => a.map((v, c) => v - b[c]!) as Point;
const sizeOf = (d: Point): number => (d.length === 2 ? hypot(d[0], d[1]) : lengthOf(d));

/**
 * How much of a stored valley a place is, 0 to 1: how far the stored ground
 * there lies below the mean of the ground around it, against how far that
 * ground stands above the lowland - fully a valley from `VALLEY_DEPTH` of it.
 */
export function storedValley(stored: number, around: number, reach: number): number {
	return smoothstep(0, VALLEY_DEPTH, (around - stored) / reach);
}

/**
 * The share of its fine relief a place keeps: all of it off stored valleys
 * and on plains, `VALLEY_CALM` on the floor of a stored valley in mountains.
 */
export function valleyCalm(valley: number, mountain: number): number {
	return 1 - smoothstep(0, VALLEY_MOUNTAIN, mountain) * valley * (1 - VALLEY_CALM);
}

function boundsOf(ring: Position[]): Bounds {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const [x, y] of ring) {
		if (x < minX) minX = x;
		if (x > maxX) maxX = x;
		if (y < minY) minY = y;
		if (y > maxY) maxY = y;
	}
	return { minX, minY, maxX, maxY };
}

/** Unit normals at each vertex of a line, averaged from the segments meeting there. */
function vertexNormals(line: Point[], surface: Surface): Point[] {
	const segment = (i: number): Point => {
		const way = lessOf(line[i + 1]!, line[i]!);
		const n = sizeOf(way) || 1;
		return surface.left(way.map((v) => v / n) as Point, line[i]!);
	};
	return line.map((p, i) => {
		const before = i > 0 ? segment(i - 1) : undefined;
		const after = i < line.length - 1 ? segment(i) : undefined;
		const sum = p.map((_, c) => (before?.[c] ?? 0) + (after?.[c] ?? 0)) as Point;
		const n = sizeOf(sum) || 1;
		return sum.map((v) => v / n) as Point;
	});
}

/** Points moved by `dx` degrees of longitude: whole turns of the world, on a planet. */
function shiftTo(points: Position[], dx: number): Position[] {
	return dx === 0 ? points : points.map(([x, y]) => [x + dx, y] as Position);
}

/** `roomAround` at every vertex of a run, in space on a planet's own grid. */
function roomAlong(run: Position[], rings: Position[][], space: boolean): number[] {
	if (!space) return run.map((v) => roomAround(v, rings));
	const places = inSpace.places(run);
	const outlines = rings.map((ring) => inSpace.places(ring));
	return run.map((v, k) => {
		const [x, y, z] = places[k] as [number, number, number];
		let best = Infinity;
		rings.forEach((ring, r) => {
			const at = outlines[r]! as [number, number, number][];
			for (let i = 0; i < ring.length - 1; i++) {
				if (samePosition(ring[i]!, v) || samePosition(ring[i + 1]!, v)) continue;
				best = Math.min(best, segmentDistanceSq(x, y, z, ...at[i]!, ...at[i + 1]!));
			}
		});
		return Number.isFinite(best) ? Math.sqrt(best) : 0;
	});
}

/**
 * Distance from a vertex of a run to the nearest segment of the outlines that
 * does not end at it: another border, or the run itself folding back on
 * itself in a hairpin. Zero where another border leaves from the vertex.
 */
function roomAround(vertex: Position, rings: Position[][]): number {
	let best = Infinity;
	for (const ring of rings) {
		for (let i = 0; i < ring.length - 1; i++) {
			const a = ring[i]!;
			const b = ring[i + 1]!;
			const touches = samePosition(a, vertex) || samePosition(b, vertex);
			if (touches) continue;
			best = Math.min(best, distanceToSegment(vertex, a, b));
		}
	}
	return Number.isFinite(best) ? best : 0;
}

function distanceToSegment(p: Position, a: Position, b: Position): number {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const length = dx * dx + dy * dy;
	const t =
		length > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
	return hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

const segmentKey = (a: Position, b: Position) => `${positionKey(...a)}|${positionKey(...b)}`;

/** How many ring segments, from `start`, a run spans: until the ring reaches the run's last point. */
function countRun(ring: Position[], start: number, detailed: Position[], n: number): number {
	const last = detailed[detailed.length - 1]!;
	for (let k = 1; k <= n; k++) {
		const p = ring[(start + k) % n]!;
		if (samePosition(p, last)) return k;
	}
	return 1;
}

/**
 * The whole turns of the world that bring a run onto `ring`. Told by its first
 * segment: a ring cut open round a pole has the vertex it is cut at twice.
 */
function frameShift(run: Position[], ring: Position[], turn: number): number {
	if (turn <= 0) return 0;
	const from = run[0]!;
	const to = run[1] ?? from;
	for (const dx of [0, turn, -turn]) {
		const a: Position = [from[0] + dx, from[1]];
		const b: Position = [to[0] + dx, to[1]];
		for (let i = 1; i < ring.length; i++) {
			const p = ring[i - 1]!;
			const q = ring[i]!;
			if (samePosition(p, a) ? samePosition(q, b) : samePosition(p, b) && samePosition(q, a))
				return dx;
		}
	}
	return 0;
}
