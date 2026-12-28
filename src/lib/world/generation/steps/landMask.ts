import type { GenerationStep } from '../../pipeline/step.js';
import type { GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	FIELD_REGION_CELLS,
	GRAPH_REGIONS
} from '../../model/types.js';
import type { World, WorldExtent } from '../../model/types.js';
import { extentHeight, extentWidth, spansGlobe } from '../../model/types.js';
import { CubeSphereGrid } from '../../fields/cubeSphere.js';
import { asLonLat, gridOf } from '../../fields/grid.js';
import type { GridSpec } from '../../fields/grid.js';
import type { LonLatGrid } from '../../fields/lonLatGrid.js';
import { GLOBE_EXTENT } from '../../model/planetGrid.js';
import { setField } from '../../pipeline/patch.js';
import type { RegionAttributes } from './regions.js';
import { edgeSink, edgeWidth } from '../closedEdges.js';
import { smoothstep, toUnit } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import { regionSpacing, usableOctaves, worldGrid } from '../gridGeometry.js';
import { blurOn } from '../gridKernels.js';
import {
	rasterizeRegions,
	regionOrder,
	warpedSourceRows,
	warpedSourcesOnSphere
} from '../regionRaster.js';
import { rngFromString } from '../rng.js';
import { onePass, runRows } from '../../parallel/rows.js';
import {
	countEdges,
	cutsFor,
	drawCuts,
	landmasses,
	islandCandidates,
	openStraits,
	separateIslands,
	straitDistance,
	straitReach
} from '../continentalIslands.js';
import type { RowKernel } from '../../parallel/rows.js';
import { hypot } from '../../geometry/hypot.js';

const STEP_ID = 'landMask';

/** Share of the continent bias a planet applies everywhere. */
const PLANET_BIAS = 0.35;

/** Width of the smoothing applied to the region outlines, in mask cells. */
const REGION_SMOOTHING = 1.5;
/** Size of the coast's own capes and bays, in mask cells. */
const COAST_DETAIL_CELLS = 5;
/** How far that detail can push the coast, against the region term's +-0.5. */
const COAST_DETAIL_AMPLITUDE = 0.3;
/**
 * How far the coast's potential is sunk on a closed edge: more than the most
 * it can be there, the region term's 0.5 and the coast detail's 0.3.
 */
const EDGE_DEPTH = 1;
/** How far borders are bent, as a share of the spacing between regions. */
const BORDER_WARP = 0.6;

export interface LandMaskParams extends Record<string, unknown> {
	seaLevel: number;
	noiseScale: number;
	octaves: number;
	persistence: number;
	lacunarity: number;
	continentBias: number;
	/**
	 * How far the coast follows the regions, from 0 to 1.
	 *
	 * 1 draws it along region borders, so the regions - and the control points
	 * that make them - shape the land; 0 ignores them and draws it where the
	 * continent noise crosses sea level, which is how this stage used to work.
	 */
	regionInfluence: number;
	/**
	 * How far the coast departs from region borders, from 0 to 1: bends them
	 * into headlands and inlets and adds small capes and bays.
	 */
	coastRoughness: number;
	/**
	 * Make every region touching the edge of a bounded world sea, so each
	 * continent ends on a coast of its own instead of being cut by the frame.
	 * The height's `islandsOffEdges` clears the frame of what still reaches it.
	 * No effect on a planet, which has no edge. Optional so worlds saved
	 * before it existed load as they were.
	 */
	closedEdges?: boolean;
	/**
	 * The share of candidate groups - one to three land regions at the end of
	 * a landmass, on a short neck - cut off from it by a strait, from 0 to 1.
	 * Optional so worlds saved before it existed load; they take the default.
	 */
	continentalIslands?: number;
	/** How wide a continental island's strait is, in world units; never under two mask cells. */
	straitWidth?: number;
}

export interface ContinentSampler {
	/** Continental elevation proxy in [0, 1]; compare against sea level. */
	(x: number, y: number): number;
	/** The same at a direction from a planet's middle. */
	at(x: number, y: number, z: number): number;
}

/**
 * Continuous continent field: fBm plus a radial bias that pushes the world
 * edges below sea level, so continents do not run off the map.
 *
 * Domain warping would go here once the basic model reads well.
 */
export function createContinentSampler(
	noise: SurfaceNoise,
	extent: WorldExtent,
	params: LandMaskParams
): ContinentSampler {
	const centerX = (extent.minX + extent.maxX) / 2;
	const centerY = (extent.minY + extent.maxY) / 2;
	const halfWidth = extentWidth(extent) / 2 || 1;
	const halfHeight = extentHeight(extent) / 2 || 1;
	const frequency = 1 / Math.max(params.noiseScale, 1e-6);

	// A planet has no edge to push continents away from, so the radial bias only
	// applies to a bounded region.
	const bounded = !noise.spherical;

	const fbm = {
		octaves: params.octaves,
		frequency,
		persistence: params.persistence,
		lacunarity: params.lacunarity
	};
	// A planet has no edges to sink, but the bias still has to go
	// somewhere: without it the field's midpoint sits above sea level and
	// three quarters of the globe is land. Spread evenly, it leaves about
	// a third, close to Earth's.
	const onPlanet = (raw: number): number =>
		Math.max(0, toUnit(raw) - params.continentBias * PLANET_BIAS);

	const sample = (x: number, y: number): number => {
		const raw = noise.fbm(x, y, fbm);
		if (!bounded) return onPlanet(raw);
		const u = (x - centerX) / halfWidth;
		const v = (y - centerY) / halfHeight;
		// Normalized elliptical radius: 0 at the centre, 1 at the corners.
		const radius = Math.min(1, hypot(u, v) / Math.SQRT2);
		const edge = smoothstep(0.3, 1, radius);
		return Math.max(0, toUnit(raw) - params.continentBias * edge);
	};
	return Object.assign(sample, {
		at: (x: number, y: number, z: number) => onPlanet(noise.fbmAt(x, y, z, fbm))
	});
}

/**
 * Phase 4 - land and ocean.
 *
 * Each region is land or sea, decided by sampling the continent field at its
 * site; the mask is then drawn from those decisions, so the regions - and the
 * control points they come from - shape the land. Fewer control points make
 * chunkier continents, more make finer ones, and dragging one moves the coast.
 *
 * This is what the plan asked for and not what was first built: the mask used
 * to threshold the noise cell by cell and never looked at a region, so the
 * number and position of control points changed nothing about the world
 * beyond the overlay drawn on top of it.
 *
 * The coast is the smoothed outline of the land regions, with two things laid
 * over it: some of the continent noise itself, by the `regionInfluence`
 * parameter, and small-scale detail, so the shore has capes and bays of its
 * own instead of tracing region borders exactly.
 */
export const landMaskStep: GenerationStep<LandMaskParams> = {
	id: STEP_ID,
	label: 'Land mask',
	description: 'Plans land and ocean from a continental noise field, on the elevation grid.',
	inputs: [ARTIFACT_REGIONS],
	outputs: [ARTIFACT_LAND_MASK],
	// Drawn on the elevation's grid, so the height's resolution is the mask's.
	// Land is kept off closed edges as the height keeps its islands off them.
	paramInputs: [{ step: 'height', keys: ['resolution', 'islandsOffEdges'] }],
	contents: {
		[ARTIFACT_LAND_MASK]: { fields: [FIELD_LAND_MASK, FIELD_LAND_POTENTIAL, FIELD_REGION_CELLS] }
	},

	defaultParams: {
		seaLevel: 0.42,
		noiseScale: 22,
		octaves: 5,
		persistence: 0.5,
		lacunarity: 2,
		continentBias: 0.35,
		regionInfluence: 0.85,
		coastRoughness: 0.5,
		closedEdges: true,
		continentalIslands: 0.5,
		straitWidth: 1.2
	},

	paramSpecs: [
		{
			key: 'seaLevel',
			label: 'Sea share',
			summary: 'Noise threshold for sea: higher gives more sea and less land. Not a height.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.01
		},
		{
			key: 'noiseScale',
			label: 'Continent noise scale',
			summary: 'Size of the noise features that shape land; larger gives bigger continents.',
			scale: 'log',
			kind: 'number',
			min: 1,
			max: 200,
			step: 1
		},
		{
			key: 'octaves',
			label: 'Continent noise octaves',
			summary: 'Layers of finer detail in the continent noise.',
			kind: 'number',
			min: 1,
			max: 10,
			step: 1
		},
		{
			key: 'persistence',
			label: 'Continent noise persistence',
			summary: 'How much each finer layer of continent noise counts against the one before.',
			kind: 'number',
			min: 0.1,
			max: 0.9,
			step: 0.05
		},
		{
			key: 'lacunarity',
			label: 'Continent noise lacunarity',
			summary: 'How much finer each layer of continent noise is than the one before.',
			kind: 'number',
			min: 1.2,
			max: 4,
			step: 0.1
		},
		{
			key: 'continentBias',
			label: 'Continent bias',
			summary:
				'Pushes the edges of the world towards sea; on a planet, lowers land everywhere alike.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'regionInfluence',
			label: 'Region influence',
			summary: 'How closely the coast follows region borders rather than the noise alone.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'coastRoughness',
			label: 'Coast roughness',
			summary: 'Bends the coast into headlands, inlets, capes and bays.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'closedEdges',
			label: 'Closed edges',
			summary: 'Makes the regions on the world edge sea, so continents end on their own coast.',
			kind: 'boolean'
		},
		{
			key: 'continentalIslands',
			label: 'Continental islands',
			summary: 'Share of landmass ends cut off by a strait, like Britain or Tasmania.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'straitWidth',
			label: 'Strait width',
			summary: 'Width of the strait between a continental island and its mainland, in world units.',
			kind: 'number',
			min: 0.1,
			max: 5,
			step: 0.1
		}
	],

	async run(world, params, context): Promise<WorldPatch> {
		const regions = world.graphs.get(GRAPH_REGIONS);
		if (!regions || regions.order === 0) {
			return {
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_LAND_MASK },
					{ kind: 'removeField', fieldId: FIELD_LAND_POTENTIAL },
					{ kind: 'removeField', fieldId: FIELD_REGION_CELLS }
				],
				counts: { land: 0, ocean: 0 }
			};
		}

		const extent = world.metadata.extent;
		// Octaves finer than the raster can hold would only add aliasing.
		const grid = worldGrid(world);
		const { cellSize, columns, rows, cellCount: cells } = grid;
		const octaves = usableOctaves(params.octaves, params.noiseScale, params.lacunarity, cellSize);
		const sample = createContinentSampler(
			createSurfaceNoise(context.rng.forStep(STEP_ID), extent),
			extent,
			{ ...params, octaves }
		);

		// Which region each cell is in, from the regions as drawn - curved
		// borders included.
		const order = regionOrder(regions);
		const owner = rasterizeRegions(world, regions, grid);

		// The regions along the frame of a bounded world: sea, when edges are
		// closed. Land is decided region by region, so a continent that would
		// have run off the map ends one region short of it instead, on a coast
		// bent and roughened like any other - rather than on the straight cut
		// of the frame.
		const closed = params.closedEdges === true && !spansGlobe(extent);
		const onEdge = closed ? edgeRegions(owner, columns, rows, order) : new Set<string>();

		// --- region classification ---
		const graphChanges: GraphPatch[] = [];
		let land = 0;
		let ocean = 0;
		const landOf = new Map<string, boolean>();
		const regionChanges = new Map<string, Record<string, unknown>>();
		regions.forEachNode((regionId, rawAttributes) => {
			const attributes = rawAttributes as unknown as RegionAttributes;
			const [x, y] = attributes.site ?? attributes.centroid;
			const isLand = !onEdge.has(regionId) && sample(x, y) > params.seaLevel;
			landOf.set(regionId, isLand);
			if (isLand) land += 1;
			else ocean += 1;
			// landOverridden is cleared here; a manual override is replayed on
			// top of this by the pipeline. continentalIsland is set below, for
			// the regions cut off.
			const changes: Record<string, unknown> = {
				land: isLand,
				landOverridden: false,
				continentalIsland: undefined
			};
			regionChanges.set(regionId, changes);
			graphChanges.push({
				kind: 'setNodeAttributes',
				graphId: GRAPH_REGIONS,
				nodeId: regionId,
				attributes: changes
			});
		});

		// --- raster mask ---
		const data = new Float32Array(cells);
		// The value the mask thresholds, kept rather than thrown away: it says
		// not only which side of the coast a cell is on but how far, which is
		// what lets the coastline stage place the shore between cells.
		const potential = new Float32Array(cells);

		// Whether each cell's region is land, smoothed below so the coast
		// rounds the corners of the cells it follows.
		const roughness = Math.max(0, params.coastRoughness);
		const spacing = regionSpacing(extent, regions.order);

		// The noise of every cell: the continent's, the border warp's and the
		// coast detail's, by bands of rows on the row pool if there is one.
		const shared: LandMaskRowsShared = {
			grid: grid.spec,
			params: { ...params, octaves },
			continentSeed: context.rng.namespaceFor(STEP_ID),
			warpXSeed: context.rng.namespaceFor(`${STEP_ID}::warpX`),
			warpYSeed: context.rng.namespaceFor(`${STEP_ID}::warpY`),
			warpZSeed: context.rng.namespaceFor(`${STEP_ID}::warpZ`),
			detailSeed: context.rng.namespaceFor(`${STEP_ID}::coast`),
			warpReach: roughness * BORDER_WARP * spacing,
			spacing
		};
		const noise = await runRows(
			onePass({
				name: 'landMaskRows',
				kernel: landMaskRows as RowKernel<never>,
				shared,
				rows,
				width: columns
			}),
			cells
		);
		// The continent noise, relative to sea level, scaled to about +-0.5.
		const relief = noise.relief as Float32Array;
		const rowReach = noise.reach as Float64Array;
		let reach = 0;
		for (let row = 0; row < rows; row++) reach = Math.max(reach, rowReach[row]!);

		// Each cell reads the region a short, noisy distance away, which bends
		// the borders into headlands and inlets while keeping which regions are
		// land. The result is kept: the plates stage reads the same bent
		// regions, so a mountain belt along a coast follows that coast.
		const sources = noise.sources as Int32Array;
		const regionCells = new Float32Array(cells);
		const regionIndex = new Int32Array(cells);
		const regionLand = new Float32Array(cells);
		for (let i = 0; i < cells; i++) {
			const source = sources[i]!;
			const index = owner[source]!;
			regionCells[i] = index;
			regionIndex[i] = index;
			// Outside every region - a clip margin - the noise decides, unless
			// the edges are closed.
			regionLand[i] =
				index < 0 ? (!closed && relief[source]! > 0 ? 1 : 0) : landOf.get(order[index]!) ? 1 : 0;
		}

		// Continental islands: the ends of landmasses chosen from the bent
		// regions, a number drawn for each, and a strait opened in the region
		// land field before the blur, so the blur, the warp and the coast
		// detail shape its shores as they shape every other coast.
		// With no region influence the coast is the noise's alone, and the
		// regions - continental islands included - shape none of it.
		const amount =
			params.regionInfluence > 0 ? Math.min(Math.max(params.continentalIslands ?? 0, 0), 1) : 0;
		const raster = { cells: regionIndex, grid };
		let candidateCount = 0;
		let strait:
			{ cuts: ReturnType<typeof cutsFor>; distance: Float32Array; halfWidth: number } | undefined;
		if (amount > 0) {
			const { candidates, landmassOf } = islandCandidates(
				raster,
				order.map((id) => landOf.get(id) === true)
			);
			candidateCount = candidates.length;
			const cut = drawCuts(candidates, order, amount, context.rng);
			if (cut.length > 0) {
				const cuts = cutsFor(cut, landmassOf);
				const distance = straitDistance(raster, cuts);
				const halfWidth = straitReach(params.straitWidth ?? 0, cellSize);
				openStraits(regionLand, raster, cuts, distance, halfWidth);
				strait = { cuts, distance, halfWidth };
				// Kept on the regions, so an override stamped later can keep
				// each island apart without the stage running again.
				cut.forEach((candidate, group) => {
					for (const r of candidate.regions) {
						regionChanges.get(order[r]!)!.continentalIsland = group;
					}
				});
			}
		}
		const shaped = blurOn(grid, regionLand, REGION_SMOOTHING);

		// Detail at a few cells' scale, so the coast has capes and bays of its
		// own instead of being only the outline of the regions.
		const detail = noise.detail as Float64Array;

		const influence = Math.min(Math.max(params.regionInfluence, 0), 1);
		// The bent borders and the coast detail can carry a land region's coast
		// across the sea regions on a closed edge: sink it clear of the frame.
		// At no region influence the coast is the noise's alone, edges included.
		const edgeReach =
			closed && influence > 0 && world.pipeline.stepParams.height?.islandsOffEdges === true
				? edgeWidth(extent, regions.order)
				: 0;
		for (let i = 0; i < cells; i++) {
			const sunk = edgeReach > 0 ? edgeSink(asLonLat(grid), i, edgeReach) : 0;
			const value =
				influence * (shaped[i]! - 0.5) +
				((1 - influence) * (0.5 * relief[i]!)) / Math.max(reach, 1e-9) +
				roughness * COAST_DETAIL_AMPLITUDE * detail[i]! -
				EDGE_DEPTH * sunk;
			potential[i] = value;
			data[i] = value > 0 ? 1 : 0;
		}
		// The noise and the coast detail can bridge a narrow strait: close
		// every bridge, so each island is apart from its mainland.
		if (strait) {
			separateIslands(
				data,
				potential,
				raster,
				strait.cuts,
				strait.distance,
				strait.halfWidth,
				cellSize
			);
		}
		const notes =
			octaves < params.octaves
				? [`${octaves} of ${params.octaves} octaves used; the rest are finer than a cell`]
				: [];
		if (amount > 0) {
			notes.push(
				`${strait?.cuts.groupLandmass.length ?? 0} of ${candidateCount} candidate ends of landmasses cut off as continental islands`
			);
		}

		return {
			graphChanges,
			fieldChanges: [
				setField(FIELD_LAND_MASK, grid, extent, data),
				setField(FIELD_REGION_CELLS, grid, extent, regionCells),
				setField(FIELD_LAND_POTENTIAL, grid, extent, potential)
			],
			counts:
				amount > 0
					? { land, ocean, continentalIslands: strait?.cuts.groupLandmass.length ?? 0 }
					: { land, ocean },
			notes
		};
	}
};

/** What the land mask's noise is computed from: plain values, sent as they are to other threads. */
export interface LandMaskRowsShared {
	grid: GridSpec;
	/** The stage's parameters, with the octaves the raster can hold. */
	params: LandMaskParams;
	/** Seed namespaces of the continent, border warp and coast detail noise. */
	continentSeed: string;
	warpXSeed: string;
	warpYSeed: string;
	/** A place on a planet is moved in three directions, and brought back to the ground. */
	warpZSeed: string;
	detailSeed: string;
	/** How far borders are bent, and the spacing of regions, in world units. */
	warpReach: number;
	spacing: number;
}

/**
 * Rows `from` to `to - 1` of the land mask's noise: the continent field less
 * sea level (`relief`) and the most it departs from it per row (`reach`),
 * where each cell reads its region from (`sources`), and the coast detail.
 */
export function landMaskRows(
	shared: LandMaskRowsShared,
	from: number,
	to: number,
	memo: Map<string, unknown>
): Record<string, Float32Array | Float64Array | Int32Array> {
	const grid = gridOf(shared.grid);
	const { columns } = grid;
	const { params } = shared;
	const onSphere = grid instanceof CubeSphereGrid;
	const extent = onSphere ? GLOBE_EXTENT : asLonLat(grid).extent;
	let noise = memo.get('noise') as
		| {
				sample: ContinentSampler;
				warp: [SurfaceNoise, SurfaceNoise, SurfaceNoise];
				detail: SurfaceNoise;
		  }
		| undefined;
	if (!noise) {
		const from = (seed: string) => createSurfaceNoise(rngFromString(seed), extent);
		noise = {
			sample: createContinentSampler(from(shared.continentSeed), extent, params),
			warp: [from(shared.warpXSeed), from(shared.warpYSeed), from(shared.warpZSeed)],
			detail: from(shared.detailSeed)
		};
		memo.set('noise', noise);
	}
	const relief = new Float32Array((to - from) * columns);
	const reach = new Float64Array(to - from);
	const detail = new Float64Array((to - from) * columns);
	const detailParams = {
		octaves: 3,
		frequency: 1 / (COAST_DETAIL_CELLS * grid.cellSize),
		persistence: 0.5,
		lacunarity: 2
	};
	const at: [number, number, number] = [0, 0, 0];
	for (let row = from; row < to; row++) {
		const y = onSphere ? 0 : asLonLat(grid).latitude(row);
		let most = 0;
		for (let col = 0; col < columns; col++) {
			const o = (row - from) * columns + col;
			let above: number;
			if (onSphere) {
				grid.directionOf(row * columns + col, at);
				above = noise.sample.at(at[0], at[1], at[2]) - params.seaLevel;
				detail[o] = noise.detail.fbmAt(at[0], at[1], at[2], detailParams);
			} else {
				const x = (grid as LonLatGrid).longitude(col);
				above = noise.sample(x, y) - params.seaLevel;
				detail[o] = noise.detail.fbm(x, y, detailParams);
			}
			relief[o] = above;
			most = Math.max(most, Math.abs(above));
		}
		reach[row - from] = most;
	}
	const { warpReach, spacing } = shared;
	const sources = onSphere
		? warpedSourcesOnSphere(grid, warpReach, spacing, noise.warp, from, to)
		: warpedSourceRows(asLonLat(grid), warpReach, spacing, noise.warp[0], noise.warp[1], from, to);
	return { relief, reach, sources, detail };
}

/**
 * Ids of the regions holding a cell on the frame of the grid. Where a clip
 * margin leaves the frame outside every region, the first region in from it.
 */
function edgeRegions(
	owner: Int32Array,
	width: number,
	height: number,
	order: string[]
): Set<string> {
	const found = new Set<string>();
	const walk = (start: number, step: number, count: number) => {
		for (let k = 0, i = start; k < count; k++, i += step) {
			if (owner[i]! >= 0) {
				found.add(order[owner[i]!]!);
				return;
			}
		}
	};
	for (let c = 0; c < width; c++) {
		walk(c, width, height);
		walk((height - 1) * width + c, -width, height);
	}
	for (let r = 0; r < height; r++) {
		walk(r * width, 1, width);
		walk(r * width + width - 1, -1, width);
	}
	return found;
}

/**
 * Keeps every continental island apart from its mainland after the land mask
 * was changed by hand: a land override stamps its region's own polygon, which
 * can reach across a strait. Runs the stage's separation pass again on the
 * stored mask and potential, for the groups the stage recorded on the regions,
 * so the strait is narrowed but never closed. Does nothing in a world without
 * continental islands.
 */
export function keepContinentalIslandsApart(world: World): void {
	const regions = world.graphs.get(GRAPH_REGIONS);
	const mask = world.fields.get(FIELD_LAND_MASK);
	const potential = world.fields.get(FIELD_LAND_POTENTIAL);
	const regionCells = world.fields.get(FIELD_REGION_CELLS);
	if (!regions || !mask || !potential || !regionCells) return;
	const order = regionOrder(regions);
	const land = order.map((id) => regions.getNodeAttribute(id, 'land') === true);
	const groupOf = new Int32Array(order.length).fill(-1);
	let groups = 0;
	order.forEach((id, r) => {
		const group = regions.getNodeAttribute(id, 'continentalIsland') as unknown;
		if (typeof group !== 'number' || !land[r]) return;
		groupOf[r] = group;
		groups = Math.max(groups, group + 1);
	});
	if (groups === 0) return;

	const { grid } = regionCells;
	const raster = { cells: Int32Array.from(regionCells.data), grid };
	const landmassOf = landmasses(countEdges(raster, land), land);
	// A group whose regions were all made sea since has nothing left to keep
	// apart: its landmass matches no region.
	const groupLandmass = Array.from({ length: groups }, () => -2);
	for (let r = 0; r < order.length; r++) {
		if (groupOf[r]! >= 0) groupLandmass[groupOf[r]!] = landmassOf[r]!;
	}
	const cuts = { groupOf, landmassOf, groupLandmass };
	const params = {
		...landMaskStep.defaultParams,
		...(world.pipeline.stepParams[STEP_ID] as Partial<LandMaskParams> | undefined)
	};
	const halfWidth = straitReach(params.straitWidth ?? 0, grid.cellSize);
	separateIslands(
		mask.data,
		potential.data,
		raster,
		cuts,
		straitDistance(raster, cuts),
		halfWidth,
		grid.cellSize
	);
}
