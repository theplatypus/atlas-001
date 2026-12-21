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
import type { RegionAttributes } from './regions.js';
import { smoothstep, toUnit } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import { fieldDimensions, gridResolution, usableOctaves } from '../gridGeometry.js';
import { gaussianBlur } from '../vector/smooth.js';
import { rasterizeRegions, regionOrder, warpedSourceRows } from '../regionRaster.js';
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

const STEP_ID = 'landMask';

/** Share of the continent bias a planet applies everywhere. */
const PLANET_BIAS = 0.35;

/** Width of the smoothing applied to the region outlines, in mask cells. */
const REGION_SMOOTHING = 1.5;
/** Size of the coast's own capes and bays, in mask cells. */
const COAST_DETAIL_CELLS = 5;
/** How far that detail can push the coast, against the region term's +-0.5. */
const COAST_DETAIL_AMPLITUDE = 0.3;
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

	return (x: number, y: number): number => {
		const raw = noise.fbm(x, y, {
			octaves: params.octaves,
			frequency,
			persistence: params.persistence,
			lacunarity: params.lacunarity
		});
		// A planet has no edges to sink, but the bias still has to go
		// somewhere: without it the field's midpoint sits above sea level and
		// three quarters of the globe is land. Spread evenly, it leaves about
		// a third, close to Earth's.
		if (!bounded) return Math.max(0, toUnit(raw) - params.continentBias * PLANET_BIAS);
		const u = (x - centerX) / halfWidth;
		const v = (y - centerY) / halfHeight;
		// Normalized elliptical radius: 0 at the centre, 1 at the corners.
		const radius = Math.min(1, Math.hypot(u, v) / Math.SQRT2);
		const edge = smoothstep(0.3, 1, radius);
		return Math.max(0, toUnit(raw) - params.continentBias * edge);
	};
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
	paramInputs: [{ step: 'height', keys: ['resolution'] }],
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
			step: 1,
			help: 'World units per noise feature; larger means bigger continents.'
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
			summary: 'Pushes the edges of the world towards sea; no effect on a planet.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'Pushes the world edges towards ocean. No effect on a planet, which has no edge.'
		},
		{
			key: 'regionInfluence',
			label: 'Region influence',
			summary: 'How closely the coast follows region borders rather than the noise alone.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'How far the coast follows region borders. At 1 the regions shape the land: fewer control points make chunkier continents, and dragging one reshapes the coast. At 0 the coast comes from the noise alone.'
		},
		{
			key: 'coastRoughness',
			label: 'Coast roughness',
			summary: 'Bends the coast into headlands, inlets, capes and bays.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'Bends region borders into headlands and inlets and adds small capes and bays, so the coast is not just the outline of the regions. 0 follows the borders exactly.'
		},
		{
			key: 'closedEdges',
			label: 'Closed edges',
			summary: 'Makes the regions on the world edge sea, so continents end on their own coast.',
			kind: 'boolean',
			help: 'Make the regions along the edge of the world sea, so every continent ends on its own coast instead of being cut off by the frame. No effect on a planet.'
		},
		{
			key: 'continentalIslands',
			label: 'Continental islands',
			summary: 'Share of landmass ends cut off by a strait, like Britain or Tasmania.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'The share of the ends of landmasses - a peninsula tip, a lobe on a short neck, one to three regions - cut off from the mainland by a strait, like Britain or Tasmania. Their regions stay land. Raising it only adds islands; 0 for none, and none when region influence is 0.'
		},
		{
			key: 'straitWidth',
			label: 'Strait width',
			summary: 'Width of the strait between a continental island and its mainland, in world units.',
			kind: 'number',
			min: 0.1,
			max: 5,
			step: 0.1,
			help: 'How wide the strait between a continental island and its mainland is, in world units, so it does not depend on the resolution. Never narrower than two cells.'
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
		const resolution = gridResolution(world);
		const maskDims = fieldDimensions(extent, resolution);
		const cellSize = Math.max(
			extentWidth(extent) / maskDims.width,
			extentHeight(extent) / maskDims.height
		);
		const octaves = usableOctaves(params.octaves, params.noiseScale, params.lacunarity, cellSize);
		const sample = createContinentSampler(
			createSurfaceNoise(context.rng.forStep(STEP_ID), extent),
			extent,
			{ ...params, octaves }
		);

		// Which region each cell is in, from the regions as drawn - curved
		// borders included.
		const dims = maskDims;
		const wrapX = spansGlobe(extent);
		const order = regionOrder(regions);
		const owner = rasterizeRegions(world, regions, extent, dims.width, dims.height, wrapX);

		// The regions along the frame of a bounded world: sea, when edges are
		// closed. Land is decided region by region, so a continent that would
		// have run off the map ends one region short of it instead, on a coast
		// bent and roughened like any other - rather than on the straight cut
		// of the frame.
		const closed = params.closedEdges === true && !wrapX;
		const onEdge = closed ? edgeRegions(owner, dims.width, dims.height, order) : new Set<string>();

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
		const data = new Float32Array(dims.width * dims.height);
		// The value the mask thresholds, kept rather than thrown away: it says
		// not only which side of the coast a cell is on but how far, which is
		// what lets the coastline stage place the shore between cells.
		const potential = new Float32Array(dims.width * dims.height);
		const width = extentWidth(extent);
		const height = extentHeight(extent);
		const cells = dims.width * dims.height;

		// Whether each cell's region is land, smoothed below so the coast
		// rounds the corners of the cells it follows.
		const roughness = Math.max(0, params.coastRoughness);
		const spacing = Math.sqrt((width * height) / Math.max(regions.order, 1));

		// The noise of every cell: the continent's, the border warp's and the
		// coast detail's, by bands of rows on the row pool if there is one.
		const shared: LandMaskRowsShared = {
			extent,
			width: dims.width,
			height: dims.height,
			wrapX,
			params: { ...params, octaves },
			continentSeed: context.rng.namespaceFor(STEP_ID),
			warpXSeed: context.rng.namespaceFor(`${STEP_ID}::warpX`),
			warpYSeed: context.rng.namespaceFor(`${STEP_ID}::warpY`),
			detailSeed: context.rng.namespaceFor(`${STEP_ID}::coast`),
			warpReach: roughness * BORDER_WARP * spacing,
			spacing
		};
		const rows = await runRows(
			onePass({
				name: 'landMaskRows',
				kernel: landMaskRows as RowKernel<never>,
				shared,
				rows: dims.height,
				width: dims.width
			})
		);
		// The continent noise, relative to sea level, scaled to about +-0.5.
		const relief = rows.relief as Float32Array;
		const rowReach = rows.reach as Float64Array;
		let reach = 0;
		for (let row = 0; row < dims.height; row++) reach = Math.max(reach, rowReach[row]!);

		// Each cell reads the region a short, noisy distance away, which bends
		// the borders into headlands and inlets while keeping which regions are
		// land. The result is kept: the plates stage reads the same bent
		// regions, so a mountain belt along a coast follows that coast.
		const sources = rows.sources as Int32Array;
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
		const raster = { cells: regionIndex, width: dims.width, height: dims.height, wrapX };
		const cellWidth = width / dims.width;
		const cellHeight = height / dims.height;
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
				const distance = straitDistance(raster, cuts, cellWidth, cellHeight);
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
		const shaped = gaussianBlur(regionLand, dims.width, dims.height, REGION_SMOOTHING, wrapX);

		// Detail at a few cells' scale, so the coast has capes and bays of its
		// own instead of being only the outline of the regions.
		const detail = rows.detail as Float64Array;

		const influence = Math.min(Math.max(params.regionInfluence, 0), 1);
		for (let i = 0; i < cells; i++) {
			const value =
				influence * (shaped[i]! - 0.5) +
				((1 - influence) * (0.5 * relief[i]!)) / Math.max(reach, 1e-9) +
				roughness * COAST_DETAIL_AMPLITUDE * detail[i]!;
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
				{
					kind: 'setField',
					fieldId: FIELD_LAND_MASK,
					width: dims.width,
					height: dims.height,
					extent,
					data
				},
				{
					kind: 'setField',
					fieldId: FIELD_REGION_CELLS,
					width: dims.width,
					height: dims.height,
					extent,
					data: regionCells
				},
				{
					kind: 'setField',
					fieldId: FIELD_LAND_POTENTIAL,
					width: dims.width,
					height: dims.height,
					extent,
					data: potential
				}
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
	extent: WorldExtent;
	width: number;
	height: number;
	wrapX: boolean;
	/** The stage's parameters, with the octaves the raster can hold. */
	params: LandMaskParams;
	/** Seed namespaces of the continent, border warp and coast detail noise. */
	continentSeed: string;
	warpXSeed: string;
	warpYSeed: string;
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
	const { extent, width: columns, height: rows, params } = shared;
	let noise = memo.get('noise') as
		| { sample: ContinentSampler; warpX: SurfaceNoise; warpY: SurfaceNoise; detail: SurfaceNoise }
		| undefined;
	if (!noise) {
		noise = {
			sample: createContinentSampler(
				createSurfaceNoise(rngFromString(shared.continentSeed), extent),
				extent,
				params
			),
			warpX: createSurfaceNoise(rngFromString(shared.warpXSeed), extent),
			warpY: createSurfaceNoise(rngFromString(shared.warpYSeed), extent),
			detail: createSurfaceNoise(rngFromString(shared.detailSeed), extent)
		};
		memo.set('noise', noise);
	}
	const width = extentWidth(extent);
	const height = extentHeight(extent);
	const relief = new Float32Array((to - from) * columns);
	const reach = new Float64Array(to - from);
	const detail = new Float64Array((to - from) * columns);
	const detailParams = {
		octaves: 3,
		frequency: 1 / (COAST_DETAIL_CELLS * Math.max(width / columns, height / rows)),
		persistence: 0.5,
		lacunarity: 2
	};
	for (let row = from; row < to; row++) {
		const y = extent.minY + ((row + 0.5) / rows) * height;
		let most = 0;
		for (let col = 0; col < columns; col++) {
			const o = (row - from) * columns + col;
			const x = extent.minX + ((col + 0.5) / columns) * width;
			const above = noise.sample(x, y) - params.seaLevel;
			relief[o] = above;
			most = Math.max(most, Math.abs(above));
			detail[o] = noise.detail.fbm(x, y, detailParams);
		}
		reach[row - from] = most;
	}
	const sources = warpedSourceRows(
		extent,
		columns,
		rows,
		shared.wrapX,
		shared.warpReach,
		shared.spacing,
		noise.warpX,
		noise.warpY,
		from,
		to
	);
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

	const { extent } = mask;
	const raster = {
		cells: Int32Array.from(regionCells.data),
		width: regionCells.width,
		height: regionCells.height,
		wrapX: spansGlobe(extent)
	};
	const landmassOf = landmasses(countEdges(raster, land), land);
	// A group whose regions were all made sea since has nothing left to keep
	// apart: its landmass matches no region.
	const groupLandmass = Array.from({ length: groups }, () => -2);
	for (let r = 0; r < order.length; r++) {
		if (groupOf[r]! >= 0) groupLandmass[groupOf[r]!] = landmassOf[r]!;
	}
	const cuts = { groupOf, landmassOf, groupLandmass };
	const cellWidth = extentWidth(extent) / raster.width;
	const cellHeight = extentHeight(extent) / raster.height;
	const cellSize = Math.max(cellWidth, cellHeight);
	const params = {
		...landMaskStep.defaultParams,
		...(world.pipeline.stepParams[STEP_ID] as Partial<LandMaskParams> | undefined)
	};
	const halfWidth = straitReach(params.straitWidth ?? 0, cellSize);
	separateIslands(
		mask.data,
		potential.data,
		raster,
		cuts,
		straitDistance(raster, cuts, cellWidth, cellHeight),
		halfWidth,
		cellSize
	);
}
