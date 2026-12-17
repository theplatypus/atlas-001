import type Graph from 'graphology';
import { createWorldDetail, snapshotForDetail } from '../detail/index.js';
import type { WorldDetail } from '../detail/index.js';
import { sampleBicubic } from '../detail/bicubic.js';
import type { DetailSkeleton } from '../detail/snapshot.js';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../model/world.js';
import type { World } from '../model/types.js';
import { GRAPH_SKELETON_RIDGES, GRAPH_SKELETON_VALLEYS } from '../model/types.js';
import { runStale } from '../pipeline/pipeline.js';
import type { SkeletonCurves } from './curves.js';
import { prepareSkeleton, skeletonElevation } from './evaluate.js';
import type { PreparedSkeleton } from './evaluate.js';
import { calibrationWindows } from './geomorphometry.js';
import type { AnchorSet, CalibrationWindow, Elevation } from './geomorphometry.js';

/**
 * A calibration world, generated and ready to measure: its skeleton
 * prepared as close zoom prepares it, the skeleton's elevation function
 * before finer tributaries and finishing erosion, its detail, and its
 * calibration windows.
 */
export interface CalibrationWorld {
	preset: string;
	seed: string;
	world: World;
	curves: SkeletonCurves;
	prepared: PreparedSkeleton;
	skeleton: DetailSkeleton;
	/** The skeleton's elevation, m: the stored tree's valleys and ridges only. */
	elevation: Elevation;
	detail: WorldDetail;
	valleys: AnchorSet;
	ridges: AnchorSet;
	windows: CalibrationWindow[];
}

/** The calibration worlds' presets and seeds. */
export const CALIBRATION_PRESETS = ['region', 'continent'] as const;
export const CALIBRATION_SEEDS = ['bench-1', 'bench-2', 'bench-3'] as const;

/** Anchors of a stored skeleton graph, in the graph's node order. */
export function anchorsOf(graph: Graph): AnchorSet {
	const n = graph.order;
	const set = {
		count: n,
		x: new Float64Array(n),
		y: new Float64Array(n),
		z: new Float32Array(n),
		area: new Float32Array(n)
	};
	let k = 0;
	graph.forEachNode((_id, a) => {
		set.x[k] = a.x;
		set.y[k] = a.y;
		set.z[k] = a.z;
		set.area[k] = a.area ?? 0;
		k++;
	});
	return set;
}

/**
 * Generates a calibration world with default parameters, but for any
 * skeleton parameters given.
 */
export async function calibrationWorld(
	preset: string,
	seed: string,
	params: Record<string, unknown> = {}
): Promise<CalibrationWorld> {
	const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
	const world = createWorld({ seed, extent });
	for (const [key, value] of Object.entries(params))
		setStepParameter(world, 'skeleton', key, value);
	await runStale(world);
	const snapshot = snapshotForDetail(world);
	const skeleton = snapshot.skeleton;
	if (!skeleton) throw new Error(`${preset} ${seed} has no relief skeleton`);
	const terrainAt = (x: number, y: number): [number, number] => {
		const target = sampleBicubic(skeleton.target, x, y);
		return [target, Math.max(0, Math.min(target, sampleBicubic(skeleton.base, x, y)))];
	};
	const prepared = prepareSkeleton(skeleton.curves, {
		extent,
		seed: skeleton.seed,
		variation: skeleton.variation,
		terrain: (x, y, out) => {
			const [target, base] = terrainAt(x, y);
			out[0] = target;
			out[1] = base;
		}
	});
	const elevation: Elevation = (x, y) => {
		const [target, base] = terrainAt(x, y);
		return skeletonElevation(prepared, x, y, target, base);
	};
	const valleys = anchorsOf(world.graphs.require(GRAPH_SKELETON_VALLEYS));
	const ridges = anchorsOf(world.graphs.require(GRAPH_SKELETON_RIDGES));
	return {
		preset,
		seed,
		world,
		curves: skeleton.curves,
		prepared,
		skeleton,
		elevation,
		detail: createWorldDetail(snapshot),
		valleys,
		ridges,
		windows: calibrationWindows(valleys, ridges, skeleton.share)
	};
}
