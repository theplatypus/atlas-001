import type { ReadonlyWorld, WorldExtent } from '../model/types.js';
import {
	FIELD_HEIGHT,
	FIELD_LAKES,
	FIELD_LAND_POTENTIAL,
	FIELD_SEDIMENT,
	FIELD_TEMPERATURE_SUMMER,
	FIELD_SKELETON_BASE,
	FIELD_SKELETON_SHARE,
	FIELD_SKELETON_TARGET,
	GRAPH_LAKES,
	GRAPH_REGIONS,
	GRAPH_RIVERS,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../model/types.js';
import { skeletonCurves } from '../skeleton/curves.js';
import type { SkeletonCurves } from '../skeleton/curves.js';
import { DEFAULT_SKELETON_PARAMS } from '../skeleton/types.js';
import type { Position } from '../geometry/geometry.js';
import type { RegionAttributes } from '../generation/steps/regions.js';
import type { RiverEdgeAttributes, RiverNodeAttributes } from '../generation/steps/rivers.js';
import type { LakeAttributes } from '../generation/steps/water.js';
import type { LakeKind } from '../generation/water/computeWater.js';
import { biomeMapStep, seaIceCover } from '../generation/steps/biomeMap.js';
import { landMaskStep } from '../generation/steps/landMask.js';
import { climateStep } from '../generation/steps/climate.js';
import { potentialWithLand } from '../generation/land.js';

/** A stored field as plain data: cell-centre samples over an extent. */
export interface DetailField {
	width: number;
	height: number;
	extent: WorldExtent;
	data: Float32Array;
}

/**
 * Everything detail is computed from, as plain data.
 *
 * Plain so it can be posted to a worker and used there unchanged: no graph
 * instances, no stores. It holds nothing that is not already in the world -
 * detail adds no state, only computation.
 */
export interface DetailSnapshot {
	seed: string;
	extent: WorldExtent;
	/** The land mask's coast roughness: how strongly its detail noise bends the coast. */
	coastRoughness: number;
	height?: DetailField;
	potential?: DetailField;
	/** Each region's stored outline, its first ring. */
	regions: { id: string; ring: Position[] }[];
	/** Adjacent region pairs. */
	neighbours: [string, string][];
	/** Every river reach: its stored line, and what its detail needs to know of it. */
	rivers: DetailRiver[];
	/** The stored lake cells, and the lakes they belong to; absent without lakes. */
	lakes?: DetailLakes;
	/**
	 * How much sea ice covers the water around each cell, from -1 for none to 1
	 * for all: 0 along the ice's edge. Absent without ice.
	 */
	seaIce?: DetailField;
	/** The warmest month's mean temperature at the stored surface, when the climate has run. */
	summer?: DetailField;
	/** The climate's lapse rate, degrees per kilometre of height. */
	lapseRate: number;
	/** How much glaciers carved the ranges, 0 for none: where they did, valleys are troughs. */
	glaciation: number;
	/** The relief skeleton, where the world has one: close zoom shows its mountains. */
	skeleton?: DetailSkeleton;
}

/**
 * The relief skeleton as detail needs it: its curves, to prepare its
 * elevation function from, and what the height stage shaped each cell from.
 */
export interface DetailSkeleton {
	curves: SkeletonCurves;
	seed: string;
	variation: number;
	/** The elevation the ranges rise to; the stored elevation off the skeleton. */
	target: DetailField;
	/** The uplands below the ranges. */
	base: DetailField;
	/** The share of the skeleton's elevation in each cell, 0 off its domain. */
	share: DetailField;
	/** Thickness of the sediment laid on the stored elevation since, m; absent where none was. */
	sediment?: DetailField;
	/**
	 * Whether close zoom wears the mountains with finishing erosion; on when
	 * absent. Off, a detail answers far faster wherever it first reaches.
	 */
	finishingErosion?: boolean;
}

/** A river reach: an edge of the stored network. */
export interface DetailRiver {
	/** The reach's edge id, which its meanders are drawn from. */
	id: string;
	points: Position[];
	/** Strahler order. */
	order: number;
	/** Nodes it runs from and to. */
	source: string;
	target: string;
	/** Runs dry in season: drawn dashed. */
	intermittent: boolean;
	/** One of a delta's branches: it keeps its stored line, and no valley is carved along it. */
	distributary: boolean;
	/** Runs down a valley of the relief skeleton, drawn along its channel. */
	valley: boolean;
	/** The lake it flows out of, by its index. */
	head?: number;
	/** What it flows into: the sea, or a lake by its index. */
	tail?: 'sea' | number;
}

/** A lake: its water is the stored lake cells holding its index plus one. */
export interface DetailLake {
	id: string;
	index: number;
	kind: LakeKind;
	/** Water surface, metres. */
	level: number;
}

export interface DetailLakes {
	/** For each cell, the index of the lake on it plus one, 0 for none. */
	field: DetailField;
	list: DetailLake[];
}

const fieldOf = (world: ReadonlyWorld, id: string): DetailField | undefined => {
	const field = world.fields.get(id);
	if (!field) return undefined;
	return {
		width: field.width,
		height: field.height,
		extent: field.extent,
		data: field.data as Float32Array
	};
};

/**
 * The land potential, raised over the ground the height raised out of the
 * sea, so close-zoom detail sees it as land, as every stage after the height
 * does.
 */
function potentialWithIslands(world: ReadonlyWorld): DetailField | undefined {
	const stored = fieldOf(world, FIELD_LAND_POTENTIAL);
	const data = potentialWithLand(world);
	return stored && data ? { ...stored, data } : stored;
}

/** The skeleton's curves and the fields the height stage shaped from them, when all are there. */
function skeletonFor(world: ReadonlyWorld): DetailSkeleton | undefined {
	const valleys = world.graphs.get(GRAPH_SKELETON_VALLEYS);
	const ridges = world.graphs.get(GRAPH_SKELETON_RIDGES);
	const target = fieldOf(world, FIELD_SKELETON_TARGET);
	const base = fieldOf(world, FIELD_SKELETON_BASE);
	const share = fieldOf(world, FIELD_SKELETON_SHARE);
	if (!valleys || !ridges || valleys.order === 0 || !target || !base || !share) return undefined;
	const sediment = fieldOf(world, FIELD_SEDIMENT);
	const params = { ...DEFAULT_SKELETON_PARAMS, ...(world.pipeline.stepParams.skeleton ?? {}) };
	return {
		curves: skeletonCurves(valleys, ridges),
		seed: world.metadata.seed,
		variation: Number(params.variation),
		target,
		base,
		share,
		...(sediment?.data.some((v) => v > 0) ? { sediment } : {})
	};
}

/** The world's lakes: their stored cells, kinds and water levels. None without any. */
export function storedLakes(world: ReadonlyWorld): DetailLakes | undefined {
	const field = fieldOf(world, FIELD_LAKES);
	const list: DetailLake[] = [];
	world.graphs.get(GRAPH_LAKES)?.forEachNode((id, raw) => {
		const { index, kind, level } = raw as unknown as LakeAttributes;
		list.push({ id, index, kind, level });
	});
	return field && list.length > 0 ? { field, list } : undefined;
}

/** The world's detail inputs, as plain data. */
export function snapshotForDetail(world: ReadonlyWorld): DetailSnapshot {
	const params = { ...landMaskStep.defaultParams, ...(world.pipeline.stepParams.landMask ?? {}) };
	const climate = { ...climateStep.defaultParams, ...(world.pipeline.stepParams.climate ?? {}) };
	const regions: DetailSnapshot['regions'] = [];
	const neighbours: DetailSnapshot['neighbours'] = [];
	const graph = world.graphs.get(GRAPH_REGIONS);
	graph?.forEachNode((id, raw) => {
		const attributes = raw as unknown as RegionAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (geometry?.type === 'Polygon' && geometry.coordinates[0]) {
			regions.push({ id, ring: geometry.coordinates[0] });
		}
	});
	graph?.forEachEdge((_edge, _attributes, a, b) => {
		neighbours.push(a < b ? [a, b] : [b, a]);
	});
	const lakes = storedLakes(world);
	const lakeIndex = new Map(lakes?.list.map((lake) => [lake.id, lake.index]));
	const rivers: DetailRiver[] = [];
	const network = world.graphs.get(GRAPH_RIVERS);
	network?.forEachEdge((id, raw, source, target) => {
		const attributes = raw as unknown as RiverEdgeAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		if (geometry?.type !== 'LineString' || geometry.coordinates.length < 2) return;
		const from = network.getNodeAttributes(source) as unknown as RiverNodeAttributes;
		const to = network.getNodeAttributes(target) as unknown as RiverNodeAttributes;
		const head =
			from.kind === 'source' && from.lake !== undefined ? lakeIndex.get(from.lake) : undefined;
		const tail =
			to.into === 'sea'
				? 'sea'
				: to.into === 'lake' && to.lake !== undefined
					? lakeIndex.get(to.lake)
					: undefined;
		rivers.push({
			id,
			points: geometry.coordinates,
			order: attributes.order,
			source,
			target,
			intermittent: attributes.intermittent,
			distributary: attributes.distributary,
			valley: attributes.valley !== undefined,
			...(head !== undefined ? { head } : {}),
			...(tail !== undefined ? { tail } : {})
		});
	});
	const biomeMap = {
		...biomeMapStep.defaultParams,
		...(world.pipeline.stepParams.biomeMap ?? {})
	};
	const seaIce = seaIceCover(world, Number(biomeMap.smoothing));
	const skeleton = skeletonFor(world);
	return {
		...(skeleton ? { skeleton } : {}),
		seed: world.metadata.seed,
		extent: world.metadata.extent,
		coastRoughness: Number(params.coastRoughness) || 0,
		height: fieldOf(world, FIELD_HEIGHT),
		potential: potentialWithIslands(world),
		regions,
		neighbours,
		rivers,
		...(lakes ? { lakes } : {}),
		...(seaIce ? { seaIce } : {}),
		summer: fieldOf(world, FIELD_TEMPERATURE_SUMMER),
		lapseRate: Number(climate.lapseRate) || 0,
		glaciation: Number(world.pipeline.stepParams.skeleton?.glaciation) || 0
	};
}
