import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_FLOW_ACCUMULATION,
	ARTIFACT_FLOW_DIRECTION,
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	ARTIFACT_RIVERS,
	FIELD_FLOW_ACCUMULATION,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	GRAPH_RIVERS
} from '../../model/types.js';
import { DIRECTION_COL, DIRECTION_ROW } from '../flow/types.js';
import { wrapColumn } from '../flow/computeFlow.js';
import { gridGeometry } from '../gridGeometry.js';
import { arcDistance } from '../../model/types.js';
import type { Position } from '../../geometry/geometry.js';
import { quantize, simplifyPolyline } from '../../geometry/simplify.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import { rngFromString } from '../rng.js';
import { smoothstep } from '../noise.js';
import { computeStrahlerOrders, validateRiverDag } from '../../graph/riverDag.js';

const STEP_ID = 'rivers';

export const RIVER_GEOMETRY_PREFIX = 'geo_rvs_';

/** Metres in a degree of arc, to turn a fall over a length into a gradient. */
const METRES_PER_DEGREE = 111_320;
/**
 * The gradient at which a river wanders three quarters as much as on flat
 * ground: a fall of about two metres per kilometre, the edge of lowland.
 */
const GENTLE_GRADIENT = 0.002;
/** Wavelength of a meander, in grid cells. */
const MEANDER_WAVELENGTH = 3.5;

export interface RiverParams extends Record<string, unknown> {
	/**
	 * Catchment a cell needs before it counts as a river, in square degrees.
	 *
	 * A physical area rather than a share of the grid: a share of the grid gives
	 * any world the same number of rivers whatever its size, so a planet ends up
	 * with a handful of enormous ones. A fixed catchment gives a consistent
	 * river density, and is independent of resolution as well.
	 */
	minCatchment: number;
	/** Chaikin smoothing passes applied to the traced cell path. */
	smoothing: number;
	/**
	 * How far a river wanders from the straight cell-to-cell path, in grid
	 * cells. 0 leaves it on the path flow routing found.
	 */
	meander: number;
	/** How far a river may stray from its smoothed line to drop a vertex, in grid cells. */
	simplify: number;
}

export type RiverNodeKind = 'source' | 'junction' | 'mouth';

export interface RiverNodeAttributes {
	kind: RiverNodeKind;
	x: number;
	y: number;
	elevation: number;
	accumulation: number;
	order: number;
}

export interface RiverEdgeAttributes {
	geometryId: string;
	/** Path length in world units. */
	length: number;
	/** Elevation lost from the upstream to the downstream node, in metres. */
	drop: number;
	/** Metres of drop per world unit of length. */
	slope: number;
	/** Upstream cell count at the downstream end: a discharge proxy. */
	accumulation: number;
	/** Strahler stream order. */
	order: number;
	cells: number;
}

/**
 * Phase 7b - river network.
 *
 * Cells carrying enough upstream area become river cells; the ones where the
 * network changes shape - headwaters, confluences and outlets - become nodes,
 * and the runs between them become edges. The result is a directed forest of
 * in-trees rooted at the mouths, which is validated explicitly before it is
 * handed back.
 */
export const riversStep: GenerationStep<RiverParams> = {
	id: STEP_ID,
	label: 'Rivers',
	description: 'Extracts a river DAG from the flow field: sources, confluences and mouths.',
	inputs: [
		ARTIFACT_FLOW_DIRECTION,
		ARTIFACT_FLOW_ACCUMULATION,
		ARTIFACT_HEIGHT,
		ARTIFACT_LAND_MASK
	],
	outputs: [ARTIFACT_RIVERS],

	defaultParams: { minCatchment: 1.2, smoothing: 2, meander: 0.5, simplify: 0.08 },

	paramSpecs: [
		{
			key: 'minCatchment',
			label: 'Min catchment (deg²)',
			kind: 'number',
			min: 0.05,
			max: 50,
			step: 0.05,
			help: 'Catchment needed to start a river. Lower means denser networks. Independent of world size and resolution.'
		},
		{ key: 'smoothing', label: 'Smoothing passes', kind: 'number', min: 0, max: 4, step: 1 },
		{
			key: 'meander',
			label: 'Meander (cells)',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05,
			help: 'How far rivers swing to either side as they meander, in grid cells. Lowland rivers swing the most, mountain streams about half as much.'
		},
		{
			key: 'simplify',
			label: 'Simplify (cells)',
			kind: 'number',
			min: 0,
			max: 0.5,
			step: 0.005,
			help: 'How far a river may stray from its smoothed line to drop a vertex. Higher values give lighter, more angular rivers.'
		}
	],

	run(world, params, context): WorldPatch {
		const direction = world.fields.get(FIELD_FLOW_DIRECTION);
		const accumulation = world.fields.get(FIELD_FLOW_ACCUMULATION);
		const height = world.fields.get(FIELD_HEIGHT);
		const landMask = world.fields.get(FIELD_LAND_MASK);
		if (!direction || !accumulation || !height || !landMask) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_RIVERS }],
				geometryChanges: [{ kind: 'removeGeometryPrefix', prefix: RIVER_GEOMETRY_PREFIX }],
				counts: { rivers: 0 }
			};
		}

		const width = direction.width;
		const gridHeight = direction.height;
		const cells = width * gridHeight;
		const extent = world.metadata.extent;
		const spanX = extent.maxX - extent.minX;
		const spanY = extent.maxY - extent.minY;
		const positionOf = (index: number): Position => [
			extent.minX + (((index % width) + 0.5) / width) * spanX,
			extent.minY + ((((index / width) | 0) + 0.5) / gridHeight) * spanY
		];

		// Convert the catchment area into a cell count for this particular grid.
		// Cell area varies by latitude, so use the mean: a threshold that shifted
		// with latitude would make rivers arbitrarily rarer towards the poles.
		const meanCellArea = (spanX * spanY) / cells;
		const threshold = Math.max(2, params.minCatchment / meanCellArea);

		// --- which cells carry a river, and where each one drains to ---
		const isRiver = new Uint8Array(cells);
		const downstream = new Int32Array(cells).fill(-1);
		for (let i = 0; i < cells; i++) {
			if (accumulation.data[i]! < threshold) continue;
			// The mask lives on its own grid; sample it at this cell's position.
			const [x, y] = positionOf(i);
			if (landMask.sample(x, y) < 0.5) continue;
			isRiver[i] = 1;
		}
		const grid = gridGeometry(extent, width, gridHeight);
		const cellSize = Math.max(spanX / width, spanY / gridHeight);
		const meanderNoise = createSurfaceNoise(
			rngFromString(`${context.seedNamespace}::meander`),
			extent
		);
		for (let i = 0; i < cells; i++) {
			if (!isRiver[i]) continue;
			const d = direction.data[i]!;
			if (d === 0) continue;
			const row = ((i / width) | 0) + DIRECTION_ROW[d]!;
			const col = wrapColumn((i % width) + DIRECTION_COL[d]!, width, grid.wrapX);
			if (row < 0 || col < 0 || row >= gridHeight) continue;
			downstream[i] = row * width + col;
		}

		const inDegree = new Int32Array(cells);
		for (let i = 0; i < cells; i++) {
			const next = downstream[i]!;
			if (isRiver[i] && next >= 0 && isRiver[next]) inDegree[next] = inDegree[next]! + 1;
		}

		// --- classify the cells where the network changes shape ---
		const kindOf = new Map<number, RiverNodeKind>();
		for (let i = 0; i < cells; i++) {
			if (!isRiver[i]) continue;
			const next = downstream[i]!;
			const drainsAway = next < 0 || !isRiver[next];
			if (drainsAway) kindOf.set(i, 'mouth');
			else if (inDegree[i]! >= 2) kindOf.set(i, 'junction');
			else if (inDegree[i]! === 0) kindOf.set(i, 'source');
		}

		const graph = new Graph({ type: 'directed' });
		const geometryChanges: GeometryPatch[] = [
			{ kind: 'removeGeometryPrefix', prefix: RIVER_GEOMETRY_PREFIX }
		];
		const nodeId = (index: number): string => `rv_r${(index / width) | 0}c${index % width}`;

		const addNode = (index: number): string => {
			const id = nodeId(index);
			if (graph.hasNode(id)) return id;
			const [x, y] = positionOf(index);
			const attributes: RiverNodeAttributes = {
				kind: kindOf.get(index)!,
				x,
				y,
				elevation: height.data[index]!,
				accumulation: accumulation.data[index]!,
				order: 1
			};
			graph.addNode(id, attributes);
			return id;
		};
		for (const index of kindOf.keys()) addNode(index);

		// --- trace each run between two nodes into one edge ---
		let traced = 0;
		for (const [start, kind] of kindOf) {
			if (kind === 'mouth') continue;
			const path: number[] = [start];
			let current = start;
			for (;;) {
				const next = downstream[current]!;
				if (next < 0 || !isRiver[next]) break;
				path.push(next);
				current = next;
				if (kindOf.has(next)) break;
			}
			if (path.length < 2) continue;
			const end = path[path.length - 1]!;
			if (!kindOf.has(end)) continue;

			// A river that crosses the antimeridian jumps from +180 to -180 in raw
			// coordinates, which would draw a line all the way round the world.
			// Keeping the path continuous - letting it run past +-180 - is how
			// GeoJSON consumers expect to receive it.
			const positions = unwrapPath(path.map(positionOf), grid.wrapX, spanX);
			let length = 0;
			for (let i = 1; i < positions.length; i++) {
				const from = positions[i - 1]!;
				const to = positions[i]!;
				// Great-circle rather than planar, so a river at high latitude is
				// not reported as longer than the same river at the equator.
				length += arcDistance(from[0], from[1], to[0], to[1]);
			}
			const drop = Math.max(0, height.data[start]! - height.data[end]!);
			const from = nodeId(start);
			const to = nodeId(end);
			// Flow routing moves water one cell at a time in eight directions,
			// so the path it finds runs dead straight wherever the ground does
			// not turn it - which, for the smallest streams, is most of the way.
			// Real channels wander. Gentle ground lets them wander most: the
			// gradient here is metres of fall per metre of run.
			const gradient = length > 0 ? drop / (length * METRES_PER_DEGREE) : 0;
			const wander =
				Math.max(0, params.meander) * cellSize * (0.5 + 0.5 / (1 + gradient / GENTLE_GRADIENT));
			// Meandered after smoothing, not before: smoothing a wiggle a few
			// cells long flattens it to a fraction of its size, and that is
			// exactly the wiggle a small stream needs.
			const course = meander(
				chaikin(positions, Math.max(0, Math.floor(params.smoothing))),
				wander,
				cellSize,
				meanderNoise,
				`${from}__${to}`
			);
			const geometryId = `${RIVER_GEOMETRY_PREFIX}${from}__${to}`;
			geometryChanges.push({
				kind: 'setGeometry',
				geometryId,
				geometry: {
					type: 'LineString',
					// Smoothed, then simplified: Chaikin on a path that runs
					// straight through most cells leaves long runs of collinear
					// points, which were 86% of the vertices and nearly all of
					// the 24 MB a planet's rivers used to take.
					coordinates: quantize(
						simplifyPolyline(course, false, Math.max(0, params.simplify) * cellSize)
					)
				}
			});
			const attributes: RiverEdgeAttributes = {
				geometryId,
				length,
				drop,
				slope: length > 0 ? drop / length : 0,
				accumulation: accumulation.data[end]!,
				order: 1,
				cells: path.length
			};
			graph.addDirectedEdgeWithKey(`rvs_${from}__${to}`, from, to, attributes);
			traced += 1;
		}

		// --- stream order, then check the network is actually a valid DAG ---
		const orders = computeStrahlerOrders(graph);
		graph.forEachNode((id) => graph.setNodeAttribute(id, 'order', orders.get(id) ?? 1));
		graph.forEachEdge((edgeId, _attributes, source) => {
			graph.setEdgeAttribute(edgeId, 'order', orders.get(source) ?? 1);
		});

		const report = validateRiverDag(graph);
		if (!report.valid) {
			throw new Error(`Invalid river network: ${report.errors.slice(0, 3).join('; ')}`);
		}

		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_RIVERS, graph: graph.export() }],
			geometryChanges,
			counts: {
				segments: traced,
				sources: report.sources,
				junctions: report.junctions,
				mouths: report.mouths,
				maxOrder: report.maxOrder
			},
			notes: [
				`${params.minCatchment} deg² catchment is ${Math.round(threshold)} cells on this grid`
			]
		};
	}
};

/** Removes +-360 jumps so a path that crosses the seam stays one continuous line. */
function unwrapPath(positions: Position[], wraps: boolean, span: number): Position[] {
	if (!wraps || positions.length < 2) return positions;
	const out: Position[] = [positions[0]!];
	for (let i = 1; i < positions.length; i++) {
		const previous = out[i - 1]!;
		const [x, y] = positions[i]!;
		let adjusted = x;
		while (adjusted - previous[0] > span / 2) adjusted -= span;
		while (previous[0] - adjusted > span / 2) adjusted += span;
		out.push([adjusted, y]);
	}
	return out;
}

/** Chaikin corner cutting; endpoints are preserved so nodes stay put. */
function chaikin(points: Position[], iterations: number): Position[] {
	let result = points;
	for (let pass = 0; pass < iterations && result.length > 2; pass++) {
		const next: Position[] = [result[0]!];
		for (let i = 0; i < result.length - 1; i++) {
			const a = result[i]!;
			const b = result[i + 1]!;
			next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
			next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
		}
		next.push(result[result.length - 1]!);
		result = next;
	}
	return result;
}

/**
 * A river bent into meanders.
 *
 * The swing is a wave along the river's length rather than raw noise: noise
 * spends most of its time near zero, so a channel pushed by it barely moves,
 * where a wave swings fully every half wavelength. Noise instead varies the
 * wave - its height, its phase and, per reach, its wavelength - so no two
 * bends are alike and no stretch is a regular zigzag.
 *
 * The line is first resampled every quarter of a cell, so each bend has the
 * points to be a curve. The swing fades to nothing within three quarters of a
 * cell of either end, so every reach still starts and ends exactly on its
 * node and joins its neighbours where it did. Each reach draws its own offsets,
 * so two streams running side by side do not swing in step.
 */
function meander(
	points: Position[],
	amplitude: number,
	cellSize: number,
	noise: SurfaceNoise,
	key: string
): Position[] {
	if (amplitude <= 0 || points.length < 2) return points;
	const along = [0];
	for (let i = 1; i < points.length; i++) {
		along.push(
			along[i - 1]! +
				Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1])
		);
	}
	const total = along[along.length - 1]!;
	const spacing = cellSize / 4;
	if (total < spacing * 3) return points;

	// Evenly spaced points along the smoothed line.
	const samples: Position[] = [];
	for (let k = 0, segment = 1; k * spacing <= total; k++) {
		const s = k * spacing;
		while (segment < points.length - 1 && along[segment]! < s) segment += 1;
		const a = points[segment - 1]!;
		const b = points[segment]!;
		const t = (s - along[segment - 1]!) / (along[segment]! - along[segment - 1]! || 1);
		samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
	}
	samples.push(points[points.length - 1]!);

	const random = rngFromString(`meander::${key}`);
	const wavelength = MEANDER_WAVELENGTH * cellSize * random.range(0.8, 1.25);
	const phase = random.range(0, Math.PI * 2);
	const ox = random.range(-1000, 1000) * cellSize;
	const oy = random.range(-1000, 1000) * cellSize;
	// Slow noise: it changes over several bends, not within one.
	const slow = 1 / (wavelength * 3);
	const taper = 0.75 * cellSize;
	const last = samples.length - 1;
	return samples.map((p, i) => {
		if (i === 0 || i === last) return p;
		const s = Math.min(i * spacing, total);
		const fade = smoothstep(0, taper, Math.min(s, total - s));
		const before = samples[i - 1]!;
		const after = samples[i + 1]!;
		const tx = after[0] - before[0];
		const ty = after[1] - before[1];
		const length = Math.hypot(tx, ty) || 1;
		const height = amplitude * (0.65 + 0.35 * noise.raw(p[0] + ox, p[1] + oy, slow));
		const angle =
			phase + (2 * Math.PI * s) / wavelength + 0.9 * noise.raw(p[0] + oy, p[1] + ox, slow);
		const push = height * fade * Math.sin(angle);
		return [p[0] - (ty / length) * push, p[1] + (tx / length) * push];
	});
}
