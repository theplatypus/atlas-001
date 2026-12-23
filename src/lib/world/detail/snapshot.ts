import type { ReadonlyWorld, WorldExtent } from '../model/types.js';
import {
	FIELD_HEIGHT,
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
import type { RiverEdgeAttributes } from '../generation/steps/rivers.js';
import type { LakeAttributes } from '../generation/steps/water.js';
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
	/**
	 * The rivers valleys are carved along: each reach's stored line and its
	 * Strahler order. Delta distributaries are left out, so deltas stay flat.
	 */
	rivers: { points: Position[]; order: number }[];
	/** The lakes, each as every ring of its stored outline (islands included), its water level and its bounds. */
	lakes: DetailLake[];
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

/** A lake as the 3D relief flattens it: inside its rings by even-odd, the ground is its level. */
export interface DetailLake {
	rings: Position[][];
	/** Water surface, metres. */
	level: number;
	/** Bounds of the rings: [minX, minY, maxX, maxY]. */
	bbox: [number, number, number, number];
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
	const rivers: DetailSnapshot['rivers'] = [];
	world.graphs.get(GRAPH_RIVERS)?.forEachEdge((_edge, raw) => {
		const attributes = raw as unknown as RiverEdgeAttributes;
		if (attributes.distributary) return;
		const geometry = world.geometries.get(attributes.geometryId);
		if (geometry?.type === 'LineString' && geometry.coordinates.length > 1) {
			rivers.push({ points: geometry.coordinates, order: attributes.order });
		}
	});
	const lakes: DetailLake[] = [];
	world.graphs.get(GRAPH_LAKES)?.forEachNode((_id, raw) => {
		const attributes = raw as unknown as LakeAttributes;
		const geometry = world.geometries.get(attributes.geometryId);
		const polygons =
			geometry?.type === 'MultiPolygon'
				? geometry.coordinates
				: geometry?.type === 'Polygon'
					? [geometry.coordinates]
					: [];
		const rings = polygons.flat().filter((ring) => ring.length > 2);
		if (rings.length === 0) return;
		const bbox: DetailLake['bbox'] = [Infinity, Infinity, -Infinity, -Infinity];
		for (const ring of rings) {
			for (const [x, y] of ring) {
				if (x! < bbox[0]) bbox[0] = x!;
				if (y! < bbox[1]) bbox[1] = y!;
				if (x! > bbox[2]) bbox[2] = x!;
				if (y! > bbox[3]) bbox[3] = y!;
			}
		}
		lakes.push({ rings, level: attributes.level, bbox });
	});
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
		lakes,
		summer: fieldOf(world, FIELD_TEMPERATURE_SUMMER),
		lapseRate: Number(climate.lapseRate) || 0,
		glaciation: Number(world.pipeline.stepParams.skeleton?.glaciation) || 0
	};
}
