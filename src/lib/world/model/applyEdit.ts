import type { World } from './types.js';
import { GRAPH_CONTROL_POINTS, GRAPH_REGIONS, clampInsideExtent } from './types.js';
import type { WorldEdit } from './edits.js';

/**
 * Applies one semantic edit to the world in place.
 *
 * Used both when the user performs the edit and when the pipeline replays the
 * edit log after a regeneration, so the two paths cannot drift apart.
 *
 * Returns false when the edit no longer applies (its target disappeared), which
 * is a normal outcome for a replayed edit, not an error.
 */
export function applyEditToWorld(world: World, edit: WorldEdit): boolean {
	switch (edit.kind) {
		case 'addControlPoint': {
			const graph = world.graphs.get(GRAPH_CONTROL_POINTS);
			if (!graph) return false;
			const [x, y] = clampInsideExtent(world.metadata.extent, edit.x, edit.y);
			graph.mergeNode(edit.pointId, { x, y, manual: true, locked: false });
			return true;
		}
		case 'moveControlPoint': {
			const graph = world.graphs.get(GRAPH_CONTROL_POINTS);
			if (!graph?.hasNode(edit.pointId)) return false;
			const [x, y] = clampInsideExtent(world.metadata.extent, edit.x, edit.y);
			graph.mergeNodeAttributes(edit.pointId, { x, y, moved: true });
			return true;
		}
		case 'removeControlPoint': {
			const graph = world.graphs.get(GRAPH_CONTROL_POINTS);
			if (!graph?.hasNode(edit.pointId)) return false;
			graph.dropNode(edit.pointId);
			return true;
		}
		case 'setControlPointLock': {
			const graph = world.graphs.get(GRAPH_CONTROL_POINTS);
			if (!graph?.hasNode(edit.pointId)) return false;
			graph.setNodeAttribute(edit.pointId, 'locked', edit.locked);
			return true;
		}
		case 'overrideRegionLandState': {
			const graph = world.graphs.get(GRAPH_REGIONS);
			if (!graph?.hasNode(edit.regionId)) return false;
			graph.mergeNodeAttributes(edit.regionId, { land: edit.land, landOverridden: true });
			return true;
		}
		case 'setStepParameter': {
			const params = world.pipeline.stepParams[edit.stepId] ?? {};
			params[edit.key] = edit.value;
			world.pipeline.stepParams[edit.stepId] = params;
			return true;
		}
	}
}
