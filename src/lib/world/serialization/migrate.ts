import type { World } from '../model/types.js';
import { ARTIFACT_SKELETON } from '../model/types.js';
import { invalidateDownstream } from '../pipeline/pipeline.js';

const SKELETON_STEP = 'skeleton';

/**
 * Fills in what a loaded world was saved without, in place, so that it
 * regenerates as it was made rather than with the defaults of parameters,
 * stages and counters that came after it. Every reader calls it, whichever
 * format the world was saved in.
 */
export function migrateLoaded(world: World): void {
	const { metadata, pipeline } = world;
	// Control points were thrown as darts before the Poisson-disc sampler: they
	// stay where they are when they regenerate, and edits still find them.
	const pointParams = pipeline?.stepParams?.controlPoints;
	if (pointParams) pointParams.sampler ??= 'dart';
	// Erosion, glaciation and intra-plate relief came later: a world saved
	// before them regenerates as it was made, rather than taking the new
	// defaults.
	const heightParams = pipeline?.stepParams?.height;
	// Erosion and glaciation have been the skeleton's since it came: only
	// a world saved before it can have gone without them.
	const beforeSkeleton = !pipeline?.stepParams?.[SKELETON_STEP];
	for (const key of ['erosion', 'glaciation', 'hotspotRelief', 'ancientRelief']) {
		if (key === 'erosion' || key === 'glaciation') {
			if (!beforeSkeleton) continue;
		}
		if (heightParams && !(key in heightParams)) heightParams[key] = 0;
	}
	// So did volcanic islands: off, so seamounts stay under the sea.
	if (heightParams && !('hotspotIslands' in heightParams)) heightParams.hotspotIslands = false;
	// Hotspots were placed by the intra-plate stage, which held their count.
	// They have a stage of their own now; the count moves to it.
	const intraplateParams = pipeline?.stepParams?.intraplate;
	if (pipeline?.stepParams && intraplateParams && 'hotspotCount' in intraplateParams) {
		pipeline.stepParams.hotspots ??= { count: intraplateParams.hotspotCount };
		delete intraplateParams.hotspotCount;
	}
	// Erosion and glaciation belong to the relief skeleton now, which cuts
	// the valleys and carves the troughs: they move to it.
	if (pipeline?.stepParams && heightParams) {
		const moved: Record<string, unknown> = {};
		for (const key of ['erosion', 'glaciation']) {
			if (key in heightParams) {
				moved[key] = heightParams[key];
				delete heightParams[key];
			}
		}
		if (Object.keys(moved).length > 0) {
			pipeline.stepParams[SKELETON_STEP] = {
				...(pipeline.stepParams[SKELETON_STEP] ?? {}),
				...moved
			};
		}
	}
	// Hotspots added by hand came later too: their ids start from 0.
	if (metadata?.counters) metadata.counters.manualHotspot ??= 0;
	// A world saved before the skeleton existed has none: it is made on
	// the next run, and everything built on it is made again after it.
	if (pipeline && !pipeline.artifacts[ARTIFACT_SKELETON]) {
		pipeline.artifacts[ARTIFACT_SKELETON] = {
			id: ARTIFACT_SKELETON,
			state: 'missing',
			producedBy: SKELETON_STEP
		};
		invalidateDownstream(world, ARTIFACT_SKELETON);
	}
}
