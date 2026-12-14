import type { World, WorldExtent } from '$world/model/types.js';
import { GRAPH_SKELETON_RIDGES, GRAPH_SKELETON_VALLEYS } from '$world/model/types.js';
import { skeletonCurves, valleySubset } from '$world/skeleton/curves.js';
import type { SkeletonCurves } from '$world/skeleton/curves.js';
import { prepareSkeleton } from '$world/skeleton/evaluate.js';
import type { EvaluateOptions, Polylines } from '$world/skeleton/evaluate.js';
import { offsetKm } from '$world/skeleton/graph.js';
import { ridgeOfAnchor, valleyOfAnchor } from '$world/skeleton/inspect.js';
import { DEFAULT_SKELETON_PARAMS } from '$world/skeleton/types.js';
import type { Feature, FeatureCollection } from './geojson.js';
import type { LineStringGeometry, PointGeometry, Position } from '$world/geometry/geometry.js';

/** Most anchors given handles at once. */
export const MAX_SKELETON_HANDLES = 2000;
/** Handles closer than this on screen, px, would hide each other: one is kept. */
const HANDLE_CELL_PX = 22;
/** The shortest ridge shown, in finest spacings. */
const RIDGE_SPACINGS = 3;
/** The coarsest level tried: valleys of order 13 and up. */
const COARSEST_LEVEL = 12;

/**
 * The relief skeleton as the map draws it: the curves as the terrain is
 * carved from them, and what each anchor and curve is, to choose the ones
 * big enough to show at a zoom.
 */
export interface SkeletonLayout {
	curves: SkeletonCurves;
	options: EvaluateOptions;
	/** Each curve's sampled line, as the terrain follows it. */
	valleyLines: Position[][];
	ridgeLines: Position[][];
	/** Each curve's box, west, south, east, north. */
	valleyBoxes: Float64Array;
	ridgeBoxes: Float64Array;
	/** Each ridge curve's whole ridge length, km. */
	ridgeLength: Float64Array;
	anchors: SkeletonAnchor[];
	/** Curves by valley or ridge id. */
	valleyCurve: Map<string, number>;
	ridgeCurves: Map<string, number[]>;
}

export interface SkeletonAnchor {
	id: string;
	kind: 'valley' | 'ridge';
	x: number;
	y: number;
	/** Valleys: the highest order of the valleys through it. Ridges: the longest ridge's length, km. */
	size: number;
	/** Valleys: the order of each valley flowing into it. */
	inflows: number[];
	/** The valley or ridge a click on it selects. */
	curveId: string;
	/** Where water leaves the skeleton: it cannot be moved. */
	outlet: boolean;
}

/** The curves through an anchor, by their index in the layout. */
export interface IncidentCurves {
	valleys: number[];
	ridges: number[];
}

/** The skeleton's layout, or undefined when the world has none. */
export function skeletonLayout(world: World): SkeletonLayout | undefined {
	const valleys = world.graphs.get(GRAPH_SKELETON_VALLEYS);
	const ridges = world.graphs.get(GRAPH_SKELETON_RIDGES);
	if (!valleys || !ridges || valleys.order === 0) return undefined;
	const curves = skeletonCurves(valleys, ridges);
	const params = { ...DEFAULT_SKELETON_PARAMS, ...(world.pipeline.stepParams.skeleton ?? {}) };
	const options: EvaluateOptions = {
		extent: world.metadata.extent,
		seed: world.metadata.seed,
		variation: Number(params.variation)
	};
	const prepared = prepareSkeleton(curves, options);
	const valleyLines = linesOf(prepared.valleys);
	const ridgeLines = linesOf(prepared.ridges);

	const lengthOf = new Map<string, number>();
	ridges.forEachEdge((_edge, attributes, source, target) => {
		const id = attributes.ridgeId as string;
		const [dx, dy] = offsetKm(
			ridges.getNodeAttribute(source, 'x') as number,
			ridges.getNodeAttribute(source, 'y') as number,
			ridges.getNodeAttribute(target, 'x') as number,
			ridges.getNodeAttribute(target, 'y') as number
		);
		lengthOf.set(id, (lengthOf.get(id) ?? 0) + Math.hypot(dx, dy));
	});
	const ridgeIds = curves.ridges.ids ?? [];
	const ridgeLength = Float64Array.from(ridgeIds, (id) => lengthOf.get(id) ?? 0);
	const ridgeCurves = new Map<string, number[]>();
	ridgeIds.forEach((id, c) => {
		if (!ridgeCurves.has(id)) ridgeCurves.set(id, []);
		ridgeCurves.get(id)!.push(c);
	});
	const valleyCurve = new Map((curves.valleys.ids ?? []).map((id, c) => [id, c]));

	const anchors: SkeletonAnchor[] = [];
	valleys.forEachNode((id, attributes) => {
		let size = Number(attributes.order) || 0;
		const inflows: number[] = [];
		valleys.forEachInNeighbor(id, (_above, upstream) => {
			inflows.push(Number(upstream.order) || 0);
			size = Math.max(size, Number(upstream.order) || 0);
		});
		anchors.push({
			id,
			kind: 'valley',
			x: attributes.x as number,
			y: attributes.y as number,
			size,
			inflows,
			curveId: valleyOfAnchor(valleys, id) ?? '',
			outlet: attributes.outlet === true
		});
	});
	ridges.forEachNode((id, attributes) => {
		let size = 0;
		ridges.forEachEdge(id, (_edge, edge) => {
			size = Math.max(size, lengthOf.get(edge.ridgeId as string) ?? 0);
		});
		anchors.push({
			id,
			kind: 'ridge',
			x: attributes.x as number,
			y: attributes.y as number,
			size,
			inflows: [],
			curveId: ridgeOfAnchor(ridges, id) ?? '',
			outlet: false
		});
	});
	return {
		curves,
		options,
		valleyLines,
		ridgeLines,
		valleyBoxes: boxesOf(valleyLines),
		ridgeBoxes: boxesOf(ridgeLines),
		ridgeLength,
		anchors,
		valleyCurve,
		ridgeCurves
	};
}

/**
 * The skeleton's handles in view: the anchors of the valleys and ridges big
 * enough to show, at most `MAX_SKELETON_HANDLES` of them, and those curves.
 * The finest level that keeps the anchors in view under the cap is chosen,
 * so zooming in brings out smaller valleys and shorter ridges: level k
 * shows the valleys of order k + 1 and up, and as large a share of the
 * ridges, the longest, as of the valleys' anchors. Anchors too
 * close on screen to tell apart, `pixel` degrees a pixel across and up, keep
 * one handle: a confluence first, then the bigger valley, then a ridge.
 */
export function skeletonHandles(
	layout: SkeletonLayout,
	view: WorldExtent,
	pixel: { x: number; y: number }
): FeatureCollection<LineStringGeometry | PointGeometry> {
	const visible = (a: SkeletonAnchor) =>
		a.x >= view.minX && a.x <= view.maxX && a.y >= view.minY && a.y <= view.maxY;
	const inView = layout.anchors.filter(visible);
	const valleySizes = inView.filter((a) => a.kind === 'valley').map((a) => a.size);
	const ridgeSizes = inView
		.filter((a) => a.kind === 'ridge')
		.map((a) => a.size)
		.sort((a, b) => b - a);
	const shortest = RIDGE_SPACINGS * layout.curves.spacingKm;
	const thresholds = (level: number) => {
		const share = valleySizes.length
			? valleySizes.filter((size) => size >= 1 + level).length / valleySizes.length
			: 0;
		const keep = Math.round(share * ridgeSizes.length);
		return {
			valley: 1 + level,
			ridge: keep > 0 ? Math.max(shortest, ridgeSizes[keep - 1]!) : Infinity
		};
	};
	const bigEnough = (a: SkeletonAnchor, t: { valley: number; ridge: number }) =>
		a.size >= (a.kind === 'valley' ? t.valley : t.ridge);
	let level = 0;
	for (; level < COARSEST_LEVEL; level++) {
		const t = thresholds(level);
		if (inView.filter((a) => bigEnough(a, t)).length <= MAX_SKELETON_HANDLES) break;
	}
	const threshold = thresholds(level);
	const features: Feature<LineStringGeometry | PointGeometry>[] = [];
	const meets = (boxes: Float64Array, c: number) =>
		boxes[4 * c]! <= view.maxX &&
		boxes[4 * c + 2]! >= view.minX &&
		boxes[4 * c + 1]! <= view.maxY &&
		boxes[4 * c + 3]! >= view.minY;
	const ridgeIds = layout.curves.ridges.ids ?? [];
	layout.ridgeLines.forEach((line, c) => {
		if (layout.ridgeLength[c]! < threshold.ridge) return;
		if (!meets(layout.ridgeBoxes, c)) return;
		features.push(lineFeature(`r:${c}`, line, { part: 'ridge', ridgeId: ridgeIds[c] }));
	});
	const valleyIds = layout.curves.valleys.ids ?? [];
	layout.valleyLines.forEach((line, c) => {
		const order = layout.curves.valleys.order[c]!;
		if (order < threshold.valley) return;
		if (!meets(layout.valleyBoxes, c)) return;
		features.push(lineFeature(`v:${c}`, line, { part: 'valley', valleyId: valleyIds[c], order }));
	});
	// A confluence of the valleys drawn: two or more of them flow into it.
	const confluence = (a: SkeletonAnchor) =>
		a.inflows.filter((order) => order >= threshold.valley).length >= 2;
	const rank = (a: SkeletonAnchor) =>
		a.outlet ? 3 : confluence(a) ? 0 : a.kind === 'valley' ? 1 : 2;
	const anchors = inView
		.filter((a) => bigEnough(a, threshold))
		.sort((a, b) => rank(a) - rank(b) || b.size - a.size || (a.id < b.id ? -1 : 1));
	const cellX = HANDLE_CELL_PX * pixel.x;
	const cellY = HANDLE_CELL_PX * pixel.y;
	const taken = new Set<string>();
	let shown = 0;
	for (const a of anchors) {
		if (shown >= MAX_SKELETON_HANDLES) break;
		const cell = `${Math.floor((a.x - view.minX) / cellX)},${Math.floor((a.y - view.minY) / cellY)}`;
		if (taken.has(cell)) continue;
		taken.add(cell);
		features.push(anchorFeature(a, confluence(a)));
		shown++;
	}
	return { type: 'FeatureCollection', features };
}

/** The valleys and ridges through an anchor. */
export function incidentCurves(
	world: World,
	layout: SkeletonLayout,
	anchorId: string
): IncidentCurves {
	const result: IncidentCurves = { valleys: [], ridges: [] };
	const valleys = world.graphs.get(GRAPH_SKELETON_VALLEYS);
	if (valleys?.hasNode(anchorId)) {
		const ids = new Set<string>();
		valleys.forEachEdge(anchorId, (_edge, attributes) => ids.add(attributes.valleyId as string));
		for (const id of ids) {
			const c = layout.valleyCurve.get(id);
			if (c !== undefined) result.valleys.push(c);
		}
	}
	const ridges = world.graphs.get(GRAPH_SKELETON_RIDGES);
	if (ridges?.hasNode(anchorId)) {
		const ids = new Set<string>();
		ridges.forEachEdge(anchorId, (_edge, attributes) => ids.add(attributes.ridgeId as string));
		for (const id of ids) result.ridges.push(...(layout.ridgeCurves.get(id) ?? []));
	}
	return result;
}

/**
 * The handles with an anchor dragged to (x, y): the curves through it drawn
 * again with it there, from the same curve builder, and the rest as they are.
 */
export function draggedHandles(
	handles: FeatureCollection<LineStringGeometry | PointGeometry>,
	layout: SkeletonLayout,
	anchor: SkeletonAnchor,
	incident: IncidentCurves,
	x: number,
	y: number
): FeatureCollection<LineStringGeometry | PointGeometry> {
	const subset = valleySubset(layout.curves, incident.valleys, incident.ridges);
	const move = (set: SkeletonCurves['valleys'] | SkeletonCurves['ridges']) => {
		for (let k = 0; k < set.x.length; k++) {
			if (set.x[k] === anchor.x && set.y[k] === anchor.y) {
				set.x[k] = x;
				set.y[k] = y;
			}
		}
	};
	move(subset.valleys);
	move(subset.ridges);
	const prepared = prepareSkeleton(subset, layout.options);
	const lines = new Map<string, Position[]>();
	linesOf(prepared.valleys).forEach((line, i) => lines.set(`v:${incident.valleys[i]}`, line));
	linesOf(prepared.ridges).forEach((line, i) => lines.set(`r:${incident.ridges[i]}`, line));
	const features = handles.features.map((feature) => {
		const line = lines.get(feature.id);
		if (line) return { ...feature, geometry: { type: 'LineString' as const, coordinates: line } };
		if (feature.id === anchor.id) {
			const coordinates: Position = [x, y];
			return { ...feature, geometry: { type: 'Point' as const, coordinates } };
		}
		return feature;
	});
	return { type: 'FeatureCollection', features };
}

function linesOf(lines: Polylines): Position[][] {
	const result: Position[][] = [];
	for (let c = 0; c < lines.count; c++) {
		const line: Position[] = [];
		for (let k = lines.curveFirst[c]!; k < lines.curveFirst[c + 1]!; k++) {
			line.push([lines.x[k]!, lines.y[k]!]);
		}
		result.push(line);
	}
	return result;
}

function boxesOf(lines: Position[][]): Float64Array {
	const boxes = new Float64Array(4 * lines.length);
	lines.forEach((line, c) => {
		let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
		for (const [x, y] of line) {
			w = Math.min(w, x);
			e = Math.max(e, x);
			s = Math.min(s, y);
			n = Math.max(n, y);
		}
		boxes.set([w, s, e, n], 4 * c);
	});
	return boxes;
}

function lineFeature(
	id: string,
	coordinates: Position[],
	properties: Record<string, unknown>
): Feature<LineStringGeometry> {
	return { type: 'Feature', id, geometry: { type: 'LineString', coordinates }, properties };
}

function anchorFeature(a: SkeletonAnchor, confluence: boolean): Feature<PointGeometry> {
	return {
		type: 'Feature',
		id: a.id,
		geometry: { type: 'Point', coordinates: [a.x, a.y] },
		properties: {
			part: 'anchor',
			anchorId: a.id,
			kind: a.kind,
			...(a.kind === 'valley' ? { valleyId: a.curveId } : { ridgeId: a.curveId }),
			confluence,
			outlet: a.outlet
		}
	};
}

/** The anchor with this id, if the layout has it. */
export function anchorOf(layout: SkeletonLayout, id: string): SkeletonAnchor | undefined {
	return layout.anchors.find((a) => a.id === id);
}
