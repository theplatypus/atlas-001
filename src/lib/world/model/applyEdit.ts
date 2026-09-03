import type { World } from './types.js';
import {
	FIELD_LAND_MASK,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS,
	clampInsideExtent
} from './types.js';
import type { WorldEdit } from './edits.js';
import type { PolygonGeometry, Position } from '../geometry/geometry.js';
import { pointInRing, ringBounds } from '../geometry/geometry.js';
import type { RegionId } from './ids.js';

/**
 * Paints a region's footprint into the land mask raster.
 *
 * Only the cells inside the region polygon change, so an override shows up as
 * that cell's shape - which is honest: the user forced exactly that region.
 */
function stampLandMask(world: World, regionId: RegionId, land: boolean): void {
	const mask = world.fields.get(FIELD_LAND_MASK);
	const graph = world.graphs.get(GRAPH_REGIONS);
	if (!mask || !graph) return;
	const geometryId = graph.getNodeAttribute(regionId, 'geometryId') as string | undefined;
	const geometry = geometryId ? world.geometries.get(geometryId) : undefined;
	if (!geometry || geometry.type !== 'Polygon') return;

	const ring = (geometry as PolygonGeometry).coordinates[0];
	if (!ring || ring.length < 4) return;
	const bounds = ringBounds(ring as Position[]);
	const { minX, minY, maxX, maxY } = mask.extent;
	const spanX = maxX - minX || 1;
	const spanY = maxY - minY || 1;
	const value = land ? 1 : 0;

	// Only scan the rows and columns the polygon can reach.
	const colStart = Math.max(0, Math.floor(((bounds.minX - minX) / spanX) * mask.width) - 1);
	const colEnd = Math.min(mask.width - 1, Math.ceil(((bounds.maxX - minX) / spanX) * mask.width));
	const rowStart = Math.max(0, Math.floor(((bounds.minY - minY) / spanY) * mask.height) - 1);
	const rowEnd = Math.min(mask.height - 1, Math.ceil(((bounds.maxY - minY) / spanY) * mask.height));

	for (let row = rowStart; row <= rowEnd; row++) {
		const y = minY + ((row + 0.5) / mask.height) * spanY;
		for (let col = colStart; col <= colEnd; col++) {
			const x = minX + ((col + 0.5) / mask.width) * spanX;
			if (pointInRing(ring as Position[], x, y)) mask.set(row, col, value);
		}
	}
}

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
			// The raster has to agree with the region, otherwise the terrain built
			// from the mask would contradict the override.
			stampLandMask(world, edit.regionId, edit.land);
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
