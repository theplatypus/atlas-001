import type { World } from './types.js';
import {
	FIELD_LAND_MASK,
	GRAPH_CONTROL_POINTS,
	GRAPH_HOTSPOTS,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	GRAPH_RIVERS,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS,
	arcDistance,
	clampInsideExtent,
	spansGlobe
} from './types.js';
import type { WorldEdit } from './edits.js';
import type { PolygonGeometry, Position } from '../geometry/geometry.js';
import { pointInRing, ringBounds } from '../geometry/geometry.js';
import { quantize } from '../geometry/simplify.js';
import type { RegionId } from './ids.js';
import { isRidgeAnchorId, isValleyAnchorId } from './ids.js';
import { CubeSphereGrid } from '../fields/cubeSphere.js';
import { cellsInRing } from '../generation/regionRaster.js';
import { plateMotion } from '../generation/steps/plates.js';
import { keepContinentalIslandsApart } from '../generation/steps/landMask.js';
import type { PlateAttributes } from '../generation/steps/plates.js';
import { hypot } from '../geometry/hypot.js';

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
	const value = land ? 1 : 0;
	if (mask.grid instanceof CubeSphereGrid) {
		cellsInRing(mask.grid, ring as Position[], (i) => (mask.data[i] = value));
		return;
	}
	const bounds = ringBounds(ring as Position[]);
	const { minX, minY, maxX, maxY } = mask.extent;
	const spanX = maxX - minX || 1;
	const spanY = maxY - minY || 1;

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
	if (edit.lost) return false;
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
			// A region's own polygon can reach across a continental island's
			// strait: keep the island apart.
			if (edit.land) keepContinentalIslandsApart(world);
			return true;
		}
		case 'moveRiverNode':
			return moveRiverNode(world, edit.nodeId, edit.x, edit.y);
		case 'setPlateMotion': {
			const graph = world.graphs.get(GRAPH_PLATES);
			if (!graph?.hasNode(edit.plateId)) return false;
			const plate = graph.getNodeAttributes(edit.plateId) as unknown as PlateAttributes;
			graph.mergeNodeAttributes(edit.plateId, {
				...plateMotion(plate, edit.speed, edit.heading),
				motionEdited: true
			});
			return true;
		}
		case 'addHotspot': {
			const graph = world.graphs.get(GRAPH_HOTSPOTS);
			if (!graph) return false;
			const position = clampInsideExtent(world.metadata.extent, edit.x, edit.y);
			graph.mergeNode(edit.hotspotId, { position, manual: true });
			return true;
		}
		case 'moveHotspot': {
			const graph = world.graphs.get(GRAPH_HOTSPOTS);
			if (!graph?.hasNode(edit.hotspotId)) return false;
			const position = clampInsideExtent(world.metadata.extent, edit.x, edit.y);
			graph.mergeNodeAttributes(edit.hotspotId, { position, moved: true });
			return true;
		}
		case 'removeHotspot': {
			const graph = world.graphs.get(GRAPH_HOTSPOTS);
			if (!graph?.hasNode(edit.hotspotId)) return false;
			graph.dropNode(edit.hotspotId);
			return true;
		}
		case 'moveSkeletonAnchor':
			return moveSkeletonAnchor(world, edit.anchorId, edit.x, edit.y);
		case 'removeValley':
			return removeValley(world, edit.valleyId);
		case 'setStepParameter': {
			const params = world.pipeline.stepParams[edit.stepId] ?? {};
			params[edit.key] = edit.value;
			world.pipeline.stepParams[edit.stepId] = params;
			return true;
		}
	}
}

/**
 * Moves a river node and bends the reaches that meet it.
 *
 * Each reach takes the whole move at the node and none at its far end, eased
 * between, so a long reach bends gently along its length and the node it
 * leads to stays where it is. Lengths and slopes are updated to match.
 */
function moveRiverNode(world: World, nodeId: string, x: number, y: number): boolean {
	const graph = world.graphs.get(GRAPH_RIVERS);
	if (!graph?.hasNode(nodeId)) return false;
	const { extent } = world.metadata;
	const [nx, ny] = clampInsideExtent(extent, x, y);
	const ox = graph.getNodeAttribute(nodeId, 'x') as number;
	const oy = graph.getNodeAttribute(nodeId, 'y') as number;
	let dx = nx - ox;
	const dy = ny - oy;
	// On a planet the shortest way round may cross the seam.
	const span = extent.maxX - extent.minX;
	if (spansGlobe(extent)) dx = ((((dx + span / 2) % span) + span) % span) - span / 2;

	graph.forEachEdge(nodeId, (edgeId, attributes, source) => {
		const geometryId = attributes.geometryId as string;
		const line = world.geometries.get(geometryId);
		if (!line || line.type !== 'LineString') return;
		// Ordered so the moved node is first, whichever end of the reach it is.
		const atStart = source === nodeId;
		const points = atStart ? line.coordinates : [...line.coordinates].reverse();
		const along = [0];
		for (let i = 1; i < points.length; i++) {
			along.push(
				along[i - 1]! + hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1])
			);
		}
		const total = along[along.length - 1]! || 1;
		const moved: Position[] = points.map(([px, py], i) => {
			const t = 1 - along[i]! / total;
			const weight = t * t * (3 - 2 * t);
			return [px + dx * weight, py + dy * weight];
		});
		const coordinates = quantize(atStart ? moved : moved.reverse());
		world.geometries.set(geometryId, { type: 'LineString', coordinates });

		let length = 0;
		for (let i = 1; i < coordinates.length; i++) {
			length += arcDistance(
				coordinates[i - 1]![0],
				coordinates[i - 1]![1],
				coordinates[i]![0],
				coordinates[i]![1]
			);
		}
		const drop = attributes.drop as number;
		graph.mergeEdgeAttributes(edgeId, { length, slope: length > 0 ? drop / length : 0 });
	});
	graph.mergeNodeAttributes(nodeId, { x: nx, y: ny, moved: true });
	return true;
}

/**
 * Moves a skeleton anchor, its elevation kept. Every curve through it bends
 * to follow, tributaries joining there included, since they share it.
 */
function moveSkeletonAnchor(world: World, anchorId: string, x: number, y: number): boolean {
	const graphId = isValleyAnchorId(anchorId)
		? GRAPH_SKELETON_VALLEYS
		: isRidgeAnchorId(anchorId)
			? GRAPH_SKELETON_RIDGES
			: undefined;
	const graph = graphId ? world.graphs.get(graphId) : undefined;
	if (!graph?.hasNode(anchorId)) return false;
	// Water leaves the skeleton there, onto the plain or the coast below.
	if (graph.getNodeAttribute(anchorId, 'outlet') === true) return false;
	const [nx, ny] = clampInsideExtent(world.metadata.extent, x, y);
	graph.mergeNodeAttributes(anchorId, { x: nx, y: ny, moved: true });
	return true;
}

/**
 * Removes a valley's anchors and everything upstream of them: the valleys
 * joining it, theirs, and so on. The anchor it flows into belongs to its
 * parent and stays, unless it is an outlet nothing flows into any more.
 */
function removeValley(world: World, valleyId: string): boolean {
	const graph = world.graphs.get(GRAPH_SKELETON_VALLEYS);
	if (!graph) return false;
	const removed = new Set<string>();
	const mouths = new Set<string>();
	graph.forEachEdge((_edge, attributes, source, target) => {
		if (attributes.valleyId !== valleyId) return;
		removed.add(source);
		mouths.add(target);
	});
	if (removed.size === 0) return false;
	const upstream = [...removed];
	while (upstream.length > 0) {
		graph.forEachInNeighbor(upstream.pop()!, (above) => {
			if (removed.has(above)) return;
			removed.add(above);
			upstream.push(above);
		});
	}
	for (const node of removed) graph.dropNode(node);
	for (const mouth of mouths) {
		if (!graph.hasNode(mouth) || graph.degree(mouth) > 0) continue;
		if (graph.getNodeAttribute(mouth, 'outlet') === true) graph.dropNode(mouth);
	}
	return true;
}
