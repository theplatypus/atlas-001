import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_FLOW_ACCUMULATION,
	ARTIFACT_FLOW_DIRECTION,
	ARTIFACT_HEIGHT,
	ARTIFACT_SKELETON,
	ARTIFACT_LAND_MASK,
	ARTIFACT_RIVERS,
	ARTIFACT_WATER,
	FIELD_DISCHARGE,
	FIELD_FLOW_ACCUMULATION,
	FIELD_FLOW_DIFFUSE,
	FIELD_FLOW_DIRECTION,
	FIELD_DELTA_LAND,
	FIELD_HEIGHT,
	FIELD_LAKES,
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	GRAPH_LAKES,
	GRAPH_RIVERS,
	GRAPH_SKELETON_VALLEYS
} from '../../model/types.js';
import { DIRECTION_COL, DIRECTION_ROW } from '../flow/types.js';
import { FLOW_CHANNEL } from '../flow/mfd.js';
import { wrapColumn } from '../flow/computeFlow.js';
import { gridGeometry } from '../gridGeometry.js';
import { arcDistance, lonScale } from '../../model/types.js';
import type { Position } from '../../geometry/geometry.js';
import { quantize, simplifyPolyline } from '../../geometry/simplify.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import type { SurfaceNoise } from '../surfaceNoise.js';
import { rngFromString } from '../rng.js';
import { smoothstep } from '../noise.js';
import { computeStrahlerOrders, validateRiverDag } from '../../graph/riverDag.js';
import { landFromElevation, potentialWithLand, signedLand } from '../land.js';
import {
	BRANCH_REACH,
	BRANCH_SPREADS,
	LOBE_BRANCH_REACH,
	LOBE_SPREADS,
	deltaBranch
} from '../rivers/deltaBranch.js';
import {
	END_CLEARANCE,
	joinStems,
	lengthBetween,
	lineBetween,
	MEETING_DISTANCE,
	meetsPlaced,
	withoutLoops
} from '../rivers/joinStems.js';
import type { Stem } from '../rivers/joinStems.js';
import { boundsOf, nearestOn, SegmentGrid } from '../rivers/segmentGrid.js';
import { splitStems } from '../rivers/splitStems.js';
import type { Apex, StemCourse } from '../rivers/splitStems.js';
import { ScalarField } from '../../fields/scalarField.js';
import { burnValleys } from '../../skeleton/burn.js';
import { skeletonCurves, valleySubset } from '../../skeleton/curves.js';
import {
	prepareSkeletonSteps,
	valleyChannel,
	valleyPlace,
	valleyPlaces
} from '../../skeleton/evaluate.js';
import { KM_PER_DEGREE } from '../../skeleton/domain.js';
import { DEFAULT_SKELETON_PARAMS } from '../../skeleton/types.js';
import type { SkeletonParams } from '../../skeleton/types.js';
import { runRows } from '../../parallel/rows.js';
import { hypot } from '../../geometry/hypot.js';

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
/** How far a river's cell path may be straightened before smoothing, in cells. */
const STAIRCASE_TOLERANCE = 0.5;
/** How much of the way to the nearest other river a meander may swing: two that keep to it never meet. */
const MEANDER_ROOM = 0.4;
/** A reach that ends with less than this share of the most it carried is losing water. */
const LOSING_SHARE = 0.85;
/** A delta needs flat ground: its apex no higher than this, in metres. */
const DELTA_MAX_ELEVATION = 120;
/** Longest delta, from apex to sea, in grid cells. */
const DELTA_MAX_CELLS = 6;
/** A reach runs down a skeleton valley when the valley crosses this share of its cells. */
const VALLEY_SHARE = 0.8;
/** A valley river is simplified to within this share of its floor's half-width. */
const CHANNEL_TOLERANCE = 0.2;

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
	/**
	 * Whether bends are measured along the ground, so that they keep their shape
	 * towards the poles, rather than in degrees as in worlds saved before.
	 */
	meandersOnGround: boolean;
	/** How far a river may stray from its smoothed line to drop a vertex, in grid cells. */
	simplify: number;
	/**
	 * Discharge a river needs at the sea to build a delta, as a catchment in
	 * square degrees of reference runoff. 0 builds none.
	 */
	deltaCatchment: number;
}

/**
 * Where the network changes shape. A mouth is where a river reaches the sea,
 * the edge of the world or a lake; a sink is where it dries up on land; a
 * delta is where it splits into distributaries on its way to the sea.
 */
export type RiverNodeKind = 'source' | 'junction' | 'mouth' | 'sink' | 'delta';

export interface RiverNodeAttributes {
	kind: RiverNodeKind;
	x: number;
	y: number;
	elevation: number;
	/** Upstream cell count. */
	accumulation: number;
	/** Water passing, in cells of reference runoff: what the climate leaves of the accumulation. */
	discharge: number;
	order: number;
	/** For a mouth, what it flows into. */
	into?: 'sea' | 'lake' | 'edge';
	/** The lake a mouth flows into, or a source flows out of. */
	lake?: string;
}

export interface RiverEdgeAttributes {
	geometryId: string;
	/** Path length in world units. */
	length: number;
	/** Elevation lost from the upstream to the downstream node, in metres. */
	drop: number;
	/** Metres of drop per world unit of length. */
	slope: number;
	/** Upstream cell count at the downstream end. */
	accumulation: number;
	/** Water at the downstream end, in cells of reference runoff. */
	discharge: number;
	/** Strahler stream order. */
	order: number;
	cells: number;
	/** Loses water along its length to dry ground: drawn as a seasonal stream. */
	intermittent: boolean;
	/** One of the branches a delta splits a river into. */
	distributary: boolean;
	/** The relief skeleton valley it runs down, drawn along that valley's channel. */
	valley?: string;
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
		ARTIFACT_LAND_MASK,
		ARTIFACT_WATER,
		ARTIFACT_SKELETON
	],
	outputs: [ARTIFACT_RIVERS],
	contents: {
		[ARTIFACT_RIVERS]: { graphs: [GRAPH_RIVERS], geometryPrefixes: [RIVER_GEOMETRY_PREFIX] }
	},

	defaultParams: {
		minCatchment: 1.2,
		smoothing: 3,
		meander: 0.5,
		meandersOnGround: true,
		simplify: 0.08,
		deltaCatchment: 12
	},

	paramSpecs: [
		{
			key: 'minCatchment',
			label: 'Min catchment',
			summary: 'Catchment needed to start a river; lower gives denser networks.',
			unit: 'deg²',
			scale: 'log',
			kind: 'number',
			min: 0.05,
			max: 50,
			step: 0.05
		},
		{
			key: 'smoothing',
			label: 'River smoothing passes',
			summary: "Rounding passes on each river's traced path; more gives smoother curves.",
			kind: 'number',
			min: 0,
			max: 4,
			step: 1
		},
		{
			key: 'meander',
			label: 'Meander',
			summary: 'How far rivers swing to either side as they meander.',
			unit: 'cells',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'meandersOnGround',
			label: 'Even bends to the poles',
			summary: 'Measures bends along the ground, so rivers do not zigzag near the poles.',
			kind: 'boolean'
		},
		{
			key: 'simplify',
			label: 'River simplification',
			summary: 'How far a river may stray to drop a vertex; rivers in mountain valleys ignore it.',
			unit: 'cells',
			kind: 'number',
			min: 0,
			max: 0.5,
			step: 0.005
		},
		{
			key: 'deltaCatchment',
			label: 'Delta catchment',
			summary: 'River size at the sea needed to split into a delta; 0 gives none.',
			unit: 'deg²',
			scale: 'log',
			kind: 'number',
			min: 0,
			max: 500,
			step: 1
		}
	],

	async run(world, params, context): Promise<WorldPatch> {
		const direction = world.fields.get(FIELD_FLOW_DIRECTION);
		const accumulation = world.fields.get(FIELD_FLOW_ACCUMULATION);
		const height = world.fields.get(FIELD_HEIGHT);
		const landMask = world.fields.get(FIELD_LAND_MASK);
		const discharge = world.fields.get(FIELD_DISCHARGE);
		const lakeField = world.fields.get(FIELD_LAKES);
		if (!direction || !accumulation || !height || !landMask || !discharge || !lakeField) {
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
		const water = discharge.data;
		const spread = world.fields.get(FIELD_FLOW_DIFFUSE)?.data;

		// Lakes by the index the lake field stores, to name what rivers meet.
		const lakeIds = new Map<number, string>();
		const drains = new Set<number>();
		world.graphs.get(GRAPH_LAKES)?.forEachNode((id, attributes) => {
			lakeIds.set(attributes.index as number, id);
			if ((attributes.outflow as number) > 0) drains.add(attributes.index as number);
		});
		const lakeAt = (i: number): number => lakeField.data[i]! - 1;

		// --- which cells carry a river, and where each one drains to ---
		// The discharge, not the bare catchment: so a river needs rain to
		// start, and stops where dry ground has taken its water. Lakes are not
		// rivers: a river ends at one shore and the outflow starts at another.
		const isLand = new Uint8Array(cells);
		const isRiver = new Uint8Array(cells);
		const downstream = new Int32Array(cells).fill(-1);
		// Land, the ground above the sea, on the mask's grid; sampled at each
		// cell's position.
		const land = new ScalarField({
			width: landMask.width,
			height: landMask.height,
			extent: landMask.extent,
			data: landFromElevation(world, landMask.width, landMask.height)
		});
		for (let i = 0; i < cells; i++) {
			const [x, y] = positionOf(i);
			if (land.sample(x, y) < 0.5) continue;
			isLand[i] = 1;
			// None starts before its water has gathered into a channel: from there
			// down it all runs to one neighbour, which is a channel too.
			if (spread && spread[i] !== FLOW_CHANNEL) continue;
			if (water[i]! >= threshold && lakeAt(i) < 0) isRiver[i] = 1;
		}
		const grid = gridGeometry(extent, width, gridHeight);
		const cellSize = Math.max(spanX / width, spanY / gridHeight);
		const finestCell = Math.min(spanX / width, spanY / gridHeight);
		const meanderNoise = createSurfaceNoise(
			rngFromString(`${context.seedNamespace}::meander`),
			extent
		);
		const next = new Int32Array(cells).fill(-1);
		for (let i = 0; i < cells; i++) {
			const d = direction.data[i]!;
			if (d === 0) continue;
			const row = ((i / width) | 0) + DIRECTION_ROW[d]!;
			const col = wrapColumn((i % width) + DIRECTION_COL[d]!, width, grid.wrapX);
			if (row < 0 || col < 0 || row >= gridHeight) continue;
			next[i] = row * width + col;
			if (isRiver[i]) downstream[i] = next[i]!;
		}
		// A lake's outflow starts on the cell its water leaves the lake into.
		// Only a lake that overflows has one: a closed lake can still border
		// a river that runs past it, which is not its outflow.
		const fromLake = new Map<number, number>();
		for (let i = 0; i < cells; i++) {
			const j = next[i]!;
			if (j >= 0 && isRiver[j] && drains.has(lakeAt(i)) && lakeAt(j) < 0) fromLake.set(j, i);
		}

		const inDegree = new Int32Array(cells);
		for (let i = 0; i < cells; i++) {
			const after = downstream[i]!;
			if (isRiver[i] && after >= 0 && isRiver[after]) inDegree[after] = inDegree[after]! + 1;
		}
		// A lake whose water joins a river already running past its shore has
		// no outflow river of its own: only a river that starts there does.
		for (const j of [...fromLake.keys()]) if (inDegree[j]! > 0) fromLake.delete(j);

		// --- classify the cells where the network changes shape ---
		const kindOf = new Map<number, RiverNodeKind>();
		const intoOf = new Map<number, 'sea' | 'lake' | 'edge'>();
		for (let i = 0; i < cells; i++) {
			if (!isRiver[i]) continue;
			const after = downstream[i]!;
			if (after < 0 || !isRiver[after]) {
				if (after < 0) {
					kindOf.set(i, 'mouth');
					intoOf.set(i, 'edge');
				} else if (lakeAt(after) >= 0) {
					kindOf.set(i, 'mouth');
					intoOf.set(i, 'lake');
				} else if (!isLand[after]) {
					kindOf.set(i, 'mouth');
					intoOf.set(i, 'sea');
				} else {
					// Still on land, and too little water left to call a river.
					kindOf.set(i, 'sink');
				}
			} else if (inDegree[i]! >= 2) kindOf.set(i, 'junction');
			else if (inDegree[i]! === 0) kindOf.set(i, 'source');
		}

		// The nodes as flow routing found them, and where they are drawn.
		const found = new Graph({ type: 'directed' });
		const geometryChanges: GeometryPatch[] = [
			{ kind: 'removeGeometryPrefix', prefix: RIVER_GEOMETRY_PREFIX }
		];
		const nodeId = (index: number): string => `rv_r${(index / width) | 0}c${index % width}`;

		const addNode = (index: number, kind: RiverNodeKind): string => {
			const id = nodeId(index);
			if (found.hasNode(id)) return id;
			const [x, y] = endPoint(index);
			const attributes: RiverNodeAttributes = {
				kind,
				x,
				y,
				elevation: height.data[index]!,
				accumulation: accumulation.data[index]!,
				discharge: water[index]!,
				order: 1
			};
			const into = intoOf.get(index);
			if (into) attributes.into = into;
			const lake =
				into === 'lake'
					? lakeIds.get(lakeAt(downstream[index]!))
					: fromLake.has(index)
						? lakeIds.get(lakeAt(fromLake.get(index)!))
						: undefined;
			if (lake) attributes.lake = lake;
			found.addNode(id, attributes);
			return id;
		};

		/** A reach's line from smooth to stored, with its gradient and size for the meanders. */
		interface Draft {
			key: string;
			smooth: Position[];
			drop: number;
			length: number;
			discharge: number;
			/** For a reach drawn along a valley's channel: simplified this finely, not meandered. */
			channelTolerance?: number;
			/** No segment longer than a cell: where a river meets a valley's. */
			fine: boolean;
		}
		/**
		 * Lines from smooth to stored: meandered, simplified and rounded.
		 * All at once, as each meander is held back by the rivers beside it.
		 */
		const drawLines = (drafts: Draft[]): Position[][] => {
			/** How wide a degree of longitude counts, against one of latitude. */
			const widthAt = params.meandersOnGround ? lonScale : () => 1;
			const beside = new SegmentGrid(
				cellSize,
				boundsOf(drafts.map((draft) => draft.smooth)),
				grid.wrapX ? spanX : 0
			);
			drafts.forEach((draft, k) => beside.add(k, draft.smooth));
			return drafts.map((draft, k) => {
				// Flow routing moves water one cell at a time in eight directions,
				// so the path it finds runs dead straight wherever the ground does
				// not turn it - which, for the smallest streams, is most of the way.
				// Real channels wander. Gentle ground lets them wander most: the
				// gradient here is metres of fall per metre of run.
				const gradient = draft.length > 0 ? draft.drop / (draft.length * METRES_PER_DEGREE) : 0;
				// Meanders scale with the channel: a big lowland river swings in wide
				// loops, a brook barely bends. Sizing every stream alike drew each
				// tiny one on a plain as the same bold zigzag.
				const size = Math.min(
					1,
					Math.max(0.25, 0.25 + 0.25 * Math.log2(Math.max(1, draft.discharge / threshold)))
				);
				const wander =
					size *
					Math.max(0, params.meander) *
					cellSize *
					(0.5 + 0.5 / (1 + gradient / GENTLE_GRADIENT));
				/**
				 * How far (x, y) may swing, up to `most`: a share of the way to the
				 * nearest other river. Both as `widthAt` measures them.
				 */
				const room = (x: number, y: number, most: number): number => {
					let nearest = most / MEANDER_ROOM;
					const scale = widthAt(y);
					// As far to either side, in longitude, as up and down.
					const aside = nearest / scale - nearest;
					beside.near([x - aside, y], [x + aside, y], nearest, (s) => {
						if (s.owner === k) return;
						const t = nearestOn(x * scale, y, s.ax * scale, s.ay, s.bx * scale, s.by);
						const gap = hypot((s.ax + (s.bx - s.ax) * t - x) * scale, s.ay + (s.by - s.ay) * t - y);
						if (gap < nearest) nearest = gap;
					});
					return nearest * MEANDER_ROOM;
				};
				// Meandered after smoothing, not before: smoothing a wiggle a few
				// cells long flattens it to a fraction of its size, and that is
				// exactly the wiggle a small stream needs.
				const course =
					draft.channelTolerance === undefined
						? meander(
								draft.smooth,
								wander,
								cellSize * (0.6 + 0.4 * size),
								meanderNoise,
								draft.key,
								room,
								widthAt
							)
						: draft.smooth;
				// Smoothed, then simplified: Chaikin on a path that runs
				// straight through most cells leaves long runs of collinear
				// points, which were 86% of the vertices and nearly all of
				// the 24 MB a planet's rivers used to take.
				const line = simplifyPolyline(
					course,
					false,
					draft.channelTolerance ?? Math.max(0, params.simplify) * cellSize
				);
				return quantize(draft.fine ? subdivide(line, finestCell) : line);
			});
		};

		const deltaThreshold =
			params.deltaCatchment > 0 ? params.deltaCatchment / meanCellArea : Infinity;
		const toPositions = (path: number[]): Position[] =>
			unwrapPath(path.map(positionOf), grid.wrapX, spanX);
		// The coast as it is drawn: traced where the land potential crosses
		// zero, which the blocky mask only approximates, and around the ground
		// the height raised out of the sea.
		const potential = world.fields.get(FIELD_LAND_POTENTIAL);
		const raised = potential !== undefined && potentialWithLand(world) !== potential.data;
		const islandCoast = raised
			? new ScalarField({
					width: landMask.width,
					height: landMask.height,
					extent: landMask.extent,
					data: signedLand(world)
				})
			: undefined;
		const sampleLand = (p: Position): number => {
			let x = p[0];
			if (grid.wrapX) x = ((((x - extent.minX) % spanX) + spanX) % spanX) + extent.minX;
			if (x < extent.minX || x > extent.maxX || p[1] < extent.minY || p[1] > extent.maxY) return 0;
			if (islandCoast) return islandCoast.sample(x, p[1]) > 0 ? 1 : 0;
			return potential ? (potential.sample(x, p[1]) > 0 ? 1 : 0) : land.sample(x, p[1]);
		};

		/**
		 * Where a river's end is drawn. Cells are a coarse way to say where
		 * water meets water: a river meeting a lake has its node in the lake,
		 * one cell on, and one reaching the sea has it on the coast as drawn,
		 * so no river stops short of the shore. Continuous with the cell's own
		 * position across the seam.
		 */
		function endPoint(index: number): Position {
			const here = positionOf(index);
			if (fromLake.has(index)) return toPositions([index, fromLake.get(index)!])[1]!;
			const into = intoOf.get(index);
			if (into === 'lake') return toPositions([index, downstream[index]!])[1]!;
			if (into !== 'sea') return here;
			const sea = toPositions([index, downstream[index]!])[1]!;
			for (let t = 0.1; t < 1.5; t += 0.1) {
				const p: Position = [here[0] + (sea[0] - here[0]) * t, here[1] + (sea[1] - here[1]) * t];
				if (sampleLand(p) < 0.5) return p;
			}
			return sea;
		}

		for (const [index, kind] of kindOf) addNode(index, kind);

		// Rivers that join in their last cell before the sea or a lake meet at a
		// junction there, and run on to the shore as one. The mouth keeps the
		// cell's id; the junction's is new. By mouth cell: the cell its biggest
		// inflow comes from.
		const joinedMouth = new Map<number, number>();
		for (let i = 0; i < cells; i++) {
			const after = downstream[i]!;
			if (!isRiver[i] || after < 0 || !isRiver[after] || inDegree[after]! < 2) continue;
			// A river leaving at the edge of the world has no way left to share.
			if (!intoOf.has(after) || intoOf.get(after) === 'edge') continue;
			const biggest = joinedMouth.get(after);
			if (biggest === undefined || water[i]! > water[biggest]!) joinedMouth.set(after, i);
		}

		// --- trace each run between two nodes ---
		/** One reach as flow routing found it, before it is smoothed and drawn. */
		interface Reach {
			from: string;
			to: string;
			/** The cells it runs through, both nodes' cells included. */
			cells: number[];
			/** Its cell path with any lake or coast ends, for its length. */
			raw: Position[];
			/** Metres from its first cell down to its last. */
			drop: number;
			/** Water at its last cell. */
			discharge: number;
			/** Water arriving at its last cell from upstream: which inflow is the main stem. */
			inflow: number;
			/** The channel of a delta, below its apex. */
			delta?: boolean;
			/** The node flow routing had it join, when it reaches the sea on its own instead. */
			routed?: string;
		}
		const reaches: Reach[] = [];
		/** Where the river's end at cell `end` is drawn, beside `last`, that cell's place on its line. */
		const endBeside = (last: Position, end: number): Position => {
			const [ex, ey] = endPoint(end);
			return [last[0] + (ex - positionOf(end)[0]), ey];
		};
		/**
		 * Where a river may split into a delta: by the apex's node, the mouth's
		 * cell, the way there, its length in cells, and whether it lies on a lobe.
		 */
		const deltaAt = new Map<
			string,
			{ mouth: number; way: [Position, Position]; cells: number; lobe: boolean }
		>();
		// The land the height stage built off river mouths.
		const lobes = world.fields.get(FIELD_DELTA_LAND)?.data;
		for (const end of joinedMouth.keys()) {
			const from = `${nodeId(end)}_c`;
			const [x, y] = positionOf(end);
			found.addNode(from, {
				kind: 'junction',
				x,
				y,
				elevation: height.data[end]!,
				accumulation: accumulation.data[end]!,
				discharge: water[end]!,
				order: 1
			} satisfies RiverNodeAttributes);
			reaches.push({
				from,
				to: nodeId(end),
				cells: [end],
				raw: toPositions([end, end]).map((p, k) => (k === 0 ? p : endBeside(p, end))),
				drop: 0,
				discharge: water[end]!,
				inflow: water[end]!
			});
		}
		for (const [start, kind] of kindOf) {
			if (kind === 'mouth' || kind === 'sink') continue;
			const path: number[] = [start];
			let current = start;
			for (;;) {
				const after = downstream[current]!;
				if (after < 0 || !isRiver[after]) break;
				path.push(after);
				current = after;
				if (kindOf.has(after)) break;
			}
			if (path.length < 2) continue;
			const end = path[path.length - 1]!;
			if (!kindOf.has(end)) continue;

			// A river that crosses the antimeridian jumps from +180 to -180 in raw
			// coordinates, which would draw a line all the way round the world.
			// Keeping the path continuous - letting it run past +-180 - is how
			// GeoJSON consumers expect to receive it.
			const positions = toPositions(path);
			// The line runs on to where its ends are drawn: into a lake, out
			// of one, or onto the coast - from the junction, if others join it there.
			if (fromLake.has(start)) positions.unshift(endPoint(start));
			const joined = joinedMouth.has(end);
			const last = positions[positions.length - 1]!;
			const shore = intoOf.has(end) ? endBeside(last, end) : last;
			if (!joined && (shore[0] !== last[0] || shore[1] !== last[1])) positions.push(shore);
			const from = nodeId(start);
			const to = joined ? `${nodeId(end)}_c` : nodeId(end);
			const reach = (a: number, b: number) => ({
				drop: Math.max(0, height.data[a]! - height.data[b]!),
				discharge: water[b]!
			});

			// A big river reaching the sea over flat ground drops its load and
			// splits: the delta starts some cells back from the coast. Of several
			// rivers sharing a mouth, only the biggest does: the water there is
			// theirs together, not each one's.
			// One that runs out over a lobe splits where it enters it, whatever its
			// size: the lobe is its own work.
			let apexAt = path.length - 1 - deltaLength(water[end]!, deltaThreshold);
			const lobe = lobes !== undefined && lobes[end]! > 0 && deltaThreshold < Infinity;
			if (lobe) {
				apexAt = path.length - 1;
				while (apexAt > 0 && lobes[path[apexAt]!]! > 0) apexAt--;
			}
			const deltaCells = path.length - 1 - apexAt;
			// Points put before the first cell: the lake a river leaves.
			const offset = fromLake.has(start) ? 1 : 0;
			const apex = path[apexAt];
			if (
				intoOf.get(end) === 'sea' &&
				(!joined || joinedMouth.get(end) === path[path.length - 2]) &&
				deltaCells > 0 &&
				apexAt >= 1 &&
				(lobe || height.data[apex!]! <= DELTA_MAX_ELEVATION)
			) {
				const apexId = addNode(apex!, 'delta');
				deltaAt.set(apexId, {
					mouth: end,
					way: [positions[offset + apexAt]!, shore],
					cells: deltaCells,
					lobe
				});
				reaches.push({
					from,
					to: apexId,
					cells: path.slice(0, apexAt + 1),
					raw: positions.slice(0, offset + apexAt + 1),
					...reach(start, apex!),
					inflow: water[path[apexAt - 1]!]!
				});
				reaches.push({
					from: apexId,
					to,
					cells: path.slice(apexAt),
					raw: positions.slice(offset + apexAt),
					...reach(apex!, end),
					inflow: water[path[path.length - 2]!]!,
					delta: true
				});
				continue;
			}

			// Entering the lobe right at a confluence, it splits there.
			if (
				lobe &&
				apexAt === 0 &&
				kind === 'junction' &&
				!(lobes[start]! > 0) &&
				intoOf.get(end) === 'sea' &&
				(!joined || joinedMouth.get(end) === path[path.length - 2])
			) {
				deltaAt.set(from, {
					mouth: end,
					way: [positions[offset]!, shore],
					cells: deltaCells,
					lobe
				});
			}

			reaches.push({
				from,
				to,
				cells: path,
				raw: positions,
				...reach(start, end),
				inflow: water[path[path.length - 2]!]!
			});
		}

		// --- smooth whole rivers, not reach by reach ---
		// Smoothed reach by reach, a river bends sharply at every confluence,
		// where one reach stops and the next starts. So reaches are joined
		// into stems - each following the biggest inflow through every
		// junction - and each stem is smoothed in one piece, then cut back
		// into its reaches where its nodes ended up. Each node is moved onto
		// its stem's curve, and the tributaries meeting it end exactly there.
		const inflowsTo = new Map<string, Reach[]>();
		const outflowFrom = new Map<string, Reach>();
		for (const r of reaches) {
			inflowsTo.set(r.to, [...(inflowsTo.get(r.to) ?? []), r]);
			outflowFrom.set(r.from, r);
		}
		const mainInflow = new Map<string, Reach>();
		for (const [node, inflows] of inflowsTo) {
			const main = inflows.reduce((best, r) =>
				r.inflow > best.inflow || (r.inflow === best.inflow && r.from < best.from) ? r : best
			);
			mainInflow.set(node, main);
		}
		const stems: Reach[][] = [];
		const stemThrough = new Map<string, number>();
		for (const head of reaches) {
			if (inflowsTo.has(head.from)) continue;
			const stem = [head];
			let r = head;
			while (mainInflow.get(r.to) === r && outflowFrom.has(r.to)) {
				stemThrough.set(r.to, stems.length);
				r = outflowFrom.get(r.to)!;
				stem.push(r);
			}
			stems.push(stem);
		}
		// Downstream stems first, so the node a tributary ends on has already
		// been placed by the time the tributary is smoothed.
		const order: number[] = [];
		const placed = new Set<number>();
		const pending = stems.map((_s, k) => k);
		while (pending.length > 0) {
			const before = pending.length;
			for (let n = pending.length - 1; n >= 0; n--) {
				const k = pending[n]!;
				const parent = stemThrough.get(stems[k]![stems[k]!.length - 1]!.to);
				if (parent !== undefined && parent !== k && !placed.has(parent)) continue;
				order.push(k);
				placed.add(k);
				pending.splice(n, 1);
			}
			if (pending.length === before) {
				order.push(...pending);
				break;
			}
		}
		const display = new Map<string, Position>();
		/** A position moved by whole turns of the world to sit nearest `near`. */
		const nearest = (p: Position, near: Position): Position => {
			if (!grid.wrapX) return p;
			let x = p[0];
			while (x - near[0] > spanX / 2) x -= spanX;
			while (near[0] - x > spanX / 2) x += spanX;
			return [x, p[1]];
		};
		const passes = Math.max(0, Math.floor(params.smoothing));
		const smoothed = new Map<Reach, Position[]>();
		for (const k of order) {
			const stem = stems[k]!;
			const cells = [stem[0]!.cells[0]!];
			const joints: number[] = [];
			for (const r of stem) {
				if (cells.length > 1) joints.push(cells.length - 1);
				cells.push(...r.cells.slice(1));
			}
			const points = toPositions(cells);
			let shift = 0;
			const first = stem[0]!;
			const last = stem[stem.length - 1]!;
			if (fromLake.has(first.cells[0]!)) {
				points.unshift(nearest(endPoint(first.cells[0]!), points[0]!));
				shift = 1;
			}
			const tailCell = last.cells[last.cells.length - 1]!;
			const tail = display.get(last.to);
			if (tail) {
				points[points.length - 1] = nearest(tail, points[points.length - 1]!);
			} else if (intoOf.has(tailCell)) {
				// Continuous with the rest of the line, across the seam too.
				const end = points[points.length - 1]!;
				const shifted = endBeside(end, tailCell);
				if (shifted[0] !== end[0] || shifted[1] !== end[1]) points.push(shifted);
			}
			const { line, anchors } = smoothThroughNodes(
				points,
				joints.map((j) => j + shift),
				passes,
				STAIRCASE_TOLERANCE * cellSize
			);
			const cuts = [0, ...anchors, line.length - 1];
			stem.forEach((r, n) => smoothed.set(r, line.slice(cuts[n]!, cuts[n + 1]! + 1)));
			anchors.forEach((index, n) => {
				const node = stem[n]!.to;
				display.set(node, line[index]!);
				found.mergeNodeAttributes(node, { x: line[index]![0], y: line[index]![1] });
			});
		}

		// --- reaches down the skeleton's valleys follow their inner channel ---
		// A reach the burned valley crosses for most of its cells is drawn
		// along that valley's channel, as the close-zoom relief cuts it,
		// between where its nodes fall on the valley. Its nodes move onto the
		// channel, and the reaches meeting them bend to where they went.
		const channels = new Map<Reach, { line: Position[]; tolerance: number; valley?: string }>();
		const moved = new Set<string>();
		const nodePosition = (node: string): Position => {
			const shown = display.get(node);
			if (shown) return shown;
			const attributes = found.getNodeAttributes(node) as RiverNodeAttributes;
			return [attributes.x, attributes.y];
		};
		const skeletonValleys = world.graphs.get(GRAPH_SKELETON_VALLEYS);
		if (skeletonValleys && skeletonValleys.order > 0) {
			const curves = skeletonCurves(skeletonValleys);
			const valleyOf = valleyReaches(
				reaches,
				burnValleys(curves, extent, width, gridHeight).cells,
				cells
			);
			if (valleyOf.size > 0) {
				const skeletonParams = {
					...DEFAULT_SKELETON_PARAMS,
					...(world.pipeline.stepParams.skeleton ?? {})
				} as SkeletonParams;
				// Only the valleys that carry a river, numbered afresh.
				const kept = [...new Set(valleyOf.values())].sort((a, b) => a - b);
				const slot = new Map(kept.map((c, i) => [c, i]));
				for (const [r, c] of valleyOf) valleyOf.set(r, slot.get(c)!);
				// The last stretch to a shared shore runs down its biggest river's
				// valley, or none: one cell long, it cannot tell by itself.
				for (const end of joinedMouth.keys()) {
					const last = outflowFrom.get(`${nodeId(end)}_c`)!;
					const c = valleyOf.get(mainInflow.get(last.from)!);
					if (c !== undefined && intoOf.get(end) === 'sea') valleyOf.set(last, c);
					else valleyOf.delete(last);
				}
				const hosts = valleySubset(curves, kept);
				const prepared = await runRows(
					prepareSkeletonSteps(hosts, {
						extent,
						seed: world.metadata.seed,
						variation: skeletonParams.variation
					})
				);
				const valleyId = (c: number): string | undefined => hosts.valleys.ids?.[c];
				const channelAt = (c: number, along: number, near: Position): Position =>
					nearest(valleyChannel(prepared, c, along, along)[0]!, near);
				/**
				 * How far up valley `c` its channel reaches the sea, going down it
				 * from a cell above `along`: the last point on land, to within 1%
				 * of a cell. Undefined if it stays on land for `below` cells below
				 * `along`.
				 */
				const channelCoast = (
					c: number,
					along: number,
					near: Position,
					below = 1
				): number | undefined => {
					const cellKm = cellSize * KM_PER_DEGREE;
					const step = cellKm / 16;
					const lowest = Math.max(0, along - below * cellKm);
					let dry = -1;
					// Down to the lowest place itself, not to the last whole step above it.
					for (let s = along + cellKm, on = true; on; s -= step) {
						on = s > lowest;
						s = Math.max(s, lowest);
						if (sampleLand(channelAt(c, s, near)) >= 0.5) {
							dry = s;
							continue;
						}
						if (dry < 0) continue;
						let wet = s;
						for (let k = 0; k < 8; k++) {
							const middle = (dry + wet) / 2;
							if (sampleLand(channelAt(c, middle, near)) >= 0.5) dry = middle;
							else wet = middle;
						}
						return dry;
					}
					return undefined;
				};
				// Each node a valley river meets goes onto a channel: the valley
				// the river goes on down, where a side valley's mouth meets it,
				// or, where the river leaves the valleys, the one it comes down.
				// Mouths and lake ends stay where they meet the water, and a node
				// lying beyond its valley's end stays where it is.
				const nodes = new Set<string>();
				for (const r of valleyOf.keys()) nodes.add(r.from).add(r.to);
				/** A place on a valley's channel. */
				interface ChannelPlace {
					valley: number;
					along: number;
				}
				const putOn = (node: string, { valley, along }: ChannelPlace, near: Position): void => {
					const q = channelAt(valley, along, near);
					display.set(node, q);
					found.mergeNodeAttributes(node, { x: q[0], y: q[1] });
					moved.add(node);
				};
				/** The reaches down a valley that end at a node, the biggest first. */
				const valleyInflows = (node: string): Reach[] =>
					(inflowsTo.get(node) ?? [])
						.filter((r) => valleyOf.has(r))
						.sort((a, b) => b.inflow - a.inflow || (a.from < b.from ? -1 : 1));

				// Mouths first. A valley reaching the sea: its river meets the coast
				// where the channel does, if it does within a cell of the mouth.
				/** Where each node's river, going on down the valley the node is on, meets the coast. */
				const coastBelow = new Map<string, ChannelPlace>();
				for (const node of nodes) {
					const attributes = found.getNodeAttributes(node) as RiverNodeAttributes;
					if (attributes.lake || attributes.into !== 'sea') continue;
					const p = nodePosition(node);
					const inflows = valleyInflows(node);
					if (inflows.length === 0) continue;
					const valley = valleyOf.get(inflows[0]!)!;
					const place = valleyPlace(prepared, valley, p[0], p[1]);
					// Past the valley's own mouth by less than a cell, it still ends in it.
					const past = place.along === 0 && place.distance <= cellSize * KM_PER_DEGREE;
					const beyond = place.end && place.distance > place.floor && !past;
					const along = beyond ? undefined : channelCoast(valley, place.along, p);
					if (along === undefined) {
						const shared = inflows.find((r) => r.from === `${node}_c`);
						if (shared) valleyOf.delete(shared);
						continue;
					}
					coastBelow.set(node, { valley, along });
					putOn(node, { valley, along }, p);
				}
				// Then the others, by the ground they drain: first up from the
				// mouths, to know the coast below each, then down from the sources.
				const downstreamFirst = [...nodes]
					.filter((node) => !found.getNodeAttribute(node, 'into'))
					.map((node) => ({ node, drains: found.getNodeAttribute(node, 'accumulation') as number }))
					.sort((a, b) => b.drains - a.drains)
					.map(({ node }) => node);
				for (const node of downstreamFirst) {
					const out = outflowFrom.get(node);
					const coast = out && coastBelow.get(out.to);
					if (coast && coast.valley === valleyOf.get(out)) coastBelow.set(node, coast);
				}
				/**
				 * Gives a river that was to join another a mouth of its own, where its
				 * valley's channel meets the sea below its last cell of its own.
				 * False, and nothing changed, if that channel meets none.
				 */
				const endAtSea = (r: Reach): boolean => {
					const s = valleyOf.get(r)!;
					const own = r.cells.slice(0, -1);
					const cell = own[own.length - 1]!;
					const p = positionOf(cell);
					// All the way down: a valley winds, and is drowned at its mouth.
					const along = channelCoast(s, valleyPlace(prepared, s, p[0], p[1]).along, p, Infinity);
					if (along === undefined) return false;
					const node = `${nodeId(cell)}_m`;
					const last = r.raw[r.raw.length - 2]!;
					found.addNode(node, {
						kind: 'mouth',
						x: p[0],
						y: p[1],
						elevation: height.data[cell]!,
						accumulation: accumulation.data[cell]!,
						discharge: water[cell]!,
						order: 1,
						into: 'sea'
					} satisfies RiverNodeAttributes);
					putOn(node, { valley: s, along }, last);
					inflowsTo.set(
						r.to,
						inflowsTo.get(r.to)!.filter((other) => other !== r)
					);
					inflowsTo.set(node, [r]);
					r.routed = r.to;
					r.to = node;
					r.cells = own;
					r.raw = [...r.raw.slice(0, -1), nodePosition(node)];
					r.drop = Math.max(0, height.data[own[0]!]! - height.data[cell]!);
					r.discharge = water[cell]!;
					return true;
				};
				/** Side valley `s`'s mouth, and how far up valley `c` it is, if on its floor: else Infinity. */
				const mouthOn = (
					s: number,
					c: number,
					near: Position
				): { mouth: Position; along: number } => {
					const v = hosts.valleys;
					const mouth = nearest([v.x[v.offsets[s]!]!, v.y[v.offsets[s]!]!], near);
					const place = valleyPlace(prepared, c, mouth[0], mouth[1]);
					return { mouth, along: place.distance <= place.floor ? place.along : Infinity };
				};
				/** Whether side valley `s` joins valley `c` only below where `c`, going down from a node, meets the sea. */
				const drowned = (node: string, s: number, c: number): boolean => {
					const coast = coastBelow.get(node);
					return coast !== undefined && mouthOn(s, c, nodePosition(node)).along < coast.along;
				};
				/**
				 * Where each node has been put, on the valley its river goes on
				 * down, and how far up that one its cell is.
				 */
				const placeOf = new Map<string, ChannelPlace & { cell: number }>();
				for (const node of downstreamFirst.reverse()) {
					if (found.getNodeAttribute(node, 'lake')) continue;
					const p = nodePosition(node);
					const out = outflowFrom.get(node);
					let inflows = valleyInflows(node);
					let c = valleyOf.get(out && valleyOf.has(out) ? out : inflows[0]!);
					if (c === undefined) continue;
					const main = mainInflow.get(node);
					const s = main && valleyOf.get(main);
					if (s !== undefined && s !== c && drowned(node, s, c)) {
						// The biggest river is the one from the side: it keeps the way
						// on to the sea, down its own valley, and this valley's leaves.
						const cell = positionOf(main!.cells[main!.cells.length - 2]!);
						const from = valleyPlace(prepared, s, cell[0], cell[1]).along;
						const along = channelCoast(s, from, cell, Infinity);
						const others = inflows.filter((r) => valleyOf.get(r) === c);
						if (along !== undefined && others.every(endAtSea)) {
							const place = { valley: s, along };
							coastBelow.set(node, place);
							for (let r = out; r && valleyOf.get(r) === c; r = outflowFrom.get(r.to)) {
								valleyOf.set(r, s);
								coastBelow.set(r.to, place);
								if (!outflowFrom.has(r.to)) putOn(r.to, place, nodePosition(r.to));
							}
							c = s;
							inflows = valleyInflows(node);
						}
					}
					const coast = coastBelow.get(node);
					let anchor = p;
					if (out && valleyOf.has(out)) {
						// The side valleys' rivers meet where the lowest of their
						// mouths on this valley's floor joins it: one joining higher
						// up runs on down this valley to it, and none can run up it.
						// Failing any, at the biggest side valley's mouth.
						let lowest = Infinity;
						for (const side of inflows) {
							const s = valleyOf.get(side)!;
							if (s === c) continue;
							// The valleys only meet under the sea: so do their rivers.
							if (side !== main && drowned(node, s, c) && endAtSea(side)) continue;
							const { mouth, along } = mouthOn(s, c, p);
							if (along < lowest || anchor === p) {
								if (along < lowest) lowest = along;
								anchor = mouth;
							}
						}
						inflows = valleyInflows(node);
					}
					const place = valleyPlace(prepared, c, anchor[0], anchor[1]);
					// Unless its valley's coast is known: up from there, not where its cell is.
					if (place.end && place.distance > place.floor && !coast) continue;
					let { along } = place;
					// Nor does this valley's own river turn back up it from the node
					// above: flow routing may have side valleys join in another order
					// than their mouths do. Where routing itself runs up the valley,
					// over flat ground, so does the river.
					const cell = valleyPlace(prepared, c, p[0], p[1]).along;
					for (const r of inflows) {
						const above = placeOf.get(r.from);
						if (above?.valley === c && valleyOf.get(r) === c && above.cell > cell) {
							along = Math.min(along, above.along);
						}
					}
					if (coast) {
						// A source far enough up for a river to join below it.
						const clear = (inflowsTo.has(node) ? 1 : 2) * END_CLEARANCE;
						along = Math.max(along, coast.along + clear * cellSize * KM_PER_DEGREE);
					}
					placeOf.set(node, { valley: c, along, cell });
					putOn(node, { valley: c, along }, p);
				}
				/**
				 * The rest of a reach that has left its valley `own` at `fromAlong`
				 * km up it, at `from`, where it runs on into the valley its river
				 * goes on down and ends on that one's channel, at its end node.
				 * Where its own valley's mouth lies on that one's floor, it keeps
				 * to its own channel down to the mouth, then takes the other's;
				 * otherwise its own line to where it enters the other, then the
				 * other's channel. Undefined unless it enters that valley and keeps
				 * to it from there, going down it.
				 */
				const downValley = (
					r: Reach,
					own: number,
					after: Position[],
					from: Position,
					fromAlong: number
				): Position[] | undefined => {
					const out = outflowFrom.get(r.to);
					if (!out || !moved.has(r.to)) return undefined;
					const c = valleyOf.get(out);
					if (c === undefined || c === own) return undefined;
					const places = valleyPlaces(prepared, c, after);
					const near = 0.75 * cellSize * KM_PER_DEGREE;
					const enters = places.findIndex((place) => !place.end && place.distance <= place.floor);
					if (enters < 0 || enters === after.length - 1) return undefined;
					for (let k = enters; k < after.length; k++) {
						if (places[k]!.distance > near) return undefined;
					}
					const end = after[after.length - 1]!;
					const stop = places[after.length - 1]!;
					const shifted = (channel: [number, number][], near: Position): Position[] => {
						const turn = nearest(channel[0]!, near)[0] - channel[0]![0];
						return channel.map(([x, y]) => [x + turn, y]);
					};
					const v = hosts.valleys;
					const m = nearest([v.x[v.offsets[own]!]!, v.y[v.offsets[own]!]!], from);
					const mouth = valleyPlace(prepared, c, m[0], m[1]);
					if (mouth.distance <= mouth.floor && stop.along < mouth.along) {
						const mine = valleyChannel(prepared, own, fromAlong, 0);
						const theirs = valleyChannel(prepared, c, mouth.along, stop.along);
						if (mine.length >= 2 && theirs.length >= 2) {
							const down = shifted(mine, from);
							const on = shifted(theirs, down[down.length - 1]!);
							return [
								...meetEnds(down, from, down[down.length - 1]!, 0),
								...meetEnds(on, down[down.length - 1]!, end, 0).slice(1)
							];
						}
					}
					// Down it, not up.
					if (stop.along >= places[enters]!.along) return undefined;
					const channel = valleyChannel(prepared, c, places[enters]!.along, stop.along);
					if (channel.length < 2) return undefined;
					const on = shifted(channel, after[enters]!);
					const down = meetEnds(on, on[0]!, end, 0);
					const bridge = meetEnds(after.slice(0, enters + 1), from, down[0]!, cellSize);
					return [...bridge.slice(0, -1), ...down];
				};
				// Each reach: along the channel while it is in its valley, its own
				// line before it enters and after it leaves, or down the valley it
				// runs on in.
				for (const [r, c] of valleyOf) {
					const a = nodePosition(r.from);
					const b = nodePosition(r.to);
					const own = smoothed.get(r) ?? r.raw;
					// Its own line, densely enough to tell where it enters and leaves.
					const course = subdivide(
						meetEnds(own, nearest(a, own[0]!), nearest(b, own[own.length - 1]!), cellSize),
						cellSize / 4
					);
					const places = valleyPlaces(prepared, c, course);
					const near = 0.75 * cellSize * KM_PER_DEGREE;
					const inside = (k: number): boolean => {
						const place = places[k]!;
						if (place.distance <= place.floor) return true;
						// Its ends are its nodes: in the valley only on its floor.
						// Between them, a line drawn through cells strays from the
						// valley's curve by up to most of a cell.
						if (k === 0 || k === course.length - 1) return false;
						return !place.end && place.distance <= near;
					};
					let first = 0;
					while (first < course.length && !inside(first)) first++;
					let last = course.length - 1;
					while (last > first && !inside(last)) last--;
					if (last <= first) continue;
					// From its valley's mouth on, it has left it. Its own line starts at
					// its cell, which may lie a little up the valley: not back there.
					const back = places[last]!.along - places[0]!.along;
					if (
						first === 0 &&
						last < course.length - 1 &&
						places[0]!.along * 1000 < 1 &&
						back < near
					) {
						smoothed.set(r, [course[0]!, ...course.slice(last + 1)]);
						continue;
					}
					const channel: Position[] = valleyChannel(
						prepared,
						c,
						places[first]!.along,
						places[last]!.along
					);
					if (channel.length < 2) continue;
					const turn = nearest(channel[0]!, course[first]!)[0] - channel[0]![0];
					let line: Position[] = channel.map(([x, y]) => [x + turn, y]);
					// Onto its nodes where it starts or ends in the valley; its own
					// line bent onto the channel where it enters or leaves.
					line = meetEnds(
						line,
						first === 0 ? course[0]! : line[0]!,
						last === course.length - 1 ? course[course.length - 1]! : line[line.length - 1]!,
						0
					);
					if (first > 0) {
						const before = course.slice(0, first + 1);
						line = [...meetEnds(before, before[0]!, line[0]!, cellSize).slice(0, -1), ...line];
					}
					if (last < course.length - 1) {
						const after = course.slice(last);
						const down = downValley(r, c, after, line[line.length - 1]!, places[last]!.along);
						line = down
							? [...line, ...down.slice(1)]
							: [
									...line,
									...meetEnds(
										after,
										line[line.length - 1]!,
										after[after.length - 1]!,
										cellSize
									).slice(1)
								];
					}
					let floor = Infinity;
					for (let k = first; k <= last; k++) floor = Math.min(floor, places[k]!.floor);
					channels.set(r, {
						line,
						tolerance: (CHANNEL_TOLERANCE * Math.max(0.01, floor)) / KM_PER_DEGREE,
						valley: valleyId(c)
					});
				}
			}
		}

		// Where a river meets a valley's, its line keeps to cell-long steps.
		const valleyEnds = new Set<string>();
		for (const r of channels.keys()) valleyEnds.add(r.from).add(r.to);
		const lines = drawLines(
			reaches.map((r) => {
				const channel = channels.get(r);
				let line = channel?.line ?? smoothed.get(r) ?? r.raw;
				if (!channel && (moved.has(r.from) || moved.has(r.to))) {
					line = meetEnds(
						line,
						nearest(nodePosition(r.from), line[0]!),
						nearest(nodePosition(r.to), line[line.length - 1]!),
						cellSize
					);
				}
				let length = 0;
				for (let i = 1; i < r.raw.length; i++) {
					// Great-circle rather than planar, so a river at high latitude is
					// not reported as longer than the same river at the equator.
					length += arcDistance(r.raw[i - 1]![0], r.raw[i - 1]![1], r.raw[i]![0], r.raw[i]![1]);
				}
				return {
					key: `${r.from}__${r.to}`,
					smooth: line,
					drop: r.drop,
					discharge: r.discharge,
					length,
					channelTolerance: channel?.tolerance,
					fine: channel !== undefined || valleyEnds.has(r.from) || valleyEnds.has(r.to)
				};
			})
		);

		// --- each river ends where it first meets a bigger one ---
		const span = grid.wrapX ? spanX : 0;
		const lineOf = new Map(reaches.map((r, k) => [r, lines[k]!]));
		const whole: Stem[] = [];
		const courses: StemCourse[] = [];
		for (const stem of stems) {
			const last = stem[stem.length - 1]!;
			const line: Position[] = [];
			const marks: Stem['marks'] = [];
			const course: StemCourse = { path: [], cells: [], own: [], joints: [] };
			for (const r of stem) {
				const first = r === stem[0];
				if (!first) {
					marks.push({ node: r.from, at: line.length - 1 });
					course.joints.push(course.path.length - 1);
				}
				line.push(...lineOf.get(r)!.slice(first ? 0 : 1));
				// The ends drawn past its cells: the lake it leaves, and the shore.
				const lead = first && fromLake.has(r.cells[0]!) ? 1 : 0;
				r.raw.forEach((p, i) => {
					if (!first && i === 0) return;
					const own = i >= lead && i - lead < r.cells.length;
					course.path.push(p);
					course.own.push(own);
					course.cells.push(r.cells[Math.min(r.cells.length - 1, Math.max(0, i - lead))]!);
				});
			}
			whole.push({
				key: stem[0]!.from,
				line,
				marks,
				end: last.to,
				routed: last.routed,
				flow: last.inflow
			});
			courses.push(course);
		}
		const joined = joinStems(whole, cellSize, span, (line, end) =>
			meetEnds(line, line[0]!, end, cellSize)
		);

		/** Whether a point lies on a delta lobe or beside one. */
		const besideLobe = ([x, y]: Position): boolean => {
			const row = Math.floor(((y - extent.minY) / spanY) * gridHeight);
			const col = Math.floor(((x - extent.minX) / spanX) * width);
			for (let dr = -1; dr <= 1; dr++) {
				for (let dc = -1; dc <= 1; dc++) {
					const r = row + dr;
					const c = grid.wrapX ? (((col + dc) % width) + width) % width : col + dc;
					if (r >= 0 && r < gridHeight && c >= 0 && c < width && lobes![r * width + c]! > 0) {
						return true;
					}
				}
			}
			return false;
		};

		// --- deltas: branches off the channel as it is now drawn ---
		const deltas = new Map<
			number,
			Apex & { mouth: number; cells: number; branches: Position[][] }
		>();
		joined.stems.forEach((stem, k) => {
			// A river that ends on another before the sea builds none.
			if (stem.on) return;
			for (const { node, at } of stem.marks) {
				const delta = deltaAt.get(node);
				if (!delta) continue;
				const channel = lineBetween(stem.line, at, stem.line.length - 1);
				const branches = deltaBranches(
					delta.way,
					channel,
					water[delta.mouth]!,
					deltaThreshold,
					cellSize,
					sampleLand,
					delta.lobe,
					rngFromString(`${context.seedNamespace}::delta::${node}`),
					(branch) => {
						const { line } = withoutLoops(
							quantize(simplifyPolyline(branch, false, Math.max(0, params.simplify) * cellSize)),
							[]
						);
						// Not even near one, once it has left its channel.
						const clear =
							!meetsPlaced(joined.grid, line, 0, 1e-5) &&
							!meetsPlaced(joined.grid, line, MEETING_DISTANCE * cellSize, cellSize / 2);
						if (!clear) return undefined;
						// A lobe's branches end on its own shore, not back on the old coast.
						if (delta.lobe && !besideLobe(line[line.length - 1]!)) return undefined;
						// The next branches keep clear of this one too.
						joined.grid.add(-1, line);
						return line;
					}
				);
				if (branches.length > 0) {
					deltas.set(k, { node, at, mouth: delta.mouth, cells: delta.cells, branches });
				}
			}
		});

		// --- the network: reaches between the confluences there now are ---
		const split = splitStems(
			whole,
			joined,
			courses,
			{ height: height.data, accumulation: accumulation.data, discharge: water },
			deltas,
			(k) => stems[k]![0]!.from,
			cellSize,
			span
		);
		const graph = new Graph({ type: 'directed' });
		for (const { id, x, y, elevation, accumulation, discharge } of split.nodes) {
			const known = found.hasNode(id)
				? (found.getNodeAttributes(id) as RiverNodeAttributes)
				: undefined;
			const apex = known?.kind === 'delta';
			graph.addNode(id, {
				...(known ?? { order: 1 }),
				kind: known && !apex ? known.kind : 'junction',
				x,
				y,
				elevation,
				accumulation,
				discharge
			});
		}
		for (const { id } of split.apexes.values()) graph.setNodeAttribute(id, 'kind', 'delta');

		const store = (
			from: string,
			to: string,
			line: Position[],
			attributes: Omit<RiverEdgeAttributes, 'geometryId' | 'slope'>
		): void => {
			const geometryId = `${RIVER_GEOMETRY_PREFIX}${from}__${to}`;
			geometryChanges.push({
				kind: 'setGeometry',
				geometryId,
				geometry: { type: 'LineString', coordinates: quantize(line) }
			});
			const { length, drop } = attributes;
			const edge: RiverEdgeAttributes = {
				...attributes,
				geometryId,
				slope: length > 0 ? drop / length : 0
			};
			graph.addDirectedEdgeWithKey(`rvs_${from}__${to}`, from, to, edge);
		};
		const pieces = split.reaches.map((piece) => ({
			...piece,
			valley: valleyAlong(
				joined.stems[piece.stem]!,
				piece,
				(n) => channels.get(stems[piece.stem]![n]!),
				cellSize / 10
			)
		}));
		const fromValley = new Set(pieces.filter((r) => r.valley).map((r) => r.to));
		let traced = 0;
		for (const { from, to, line, length, cells, stem, start, through, valley } of pieces) {
			const upper = graph.getNodeAttributes(from) as RiverNodeAttributes;
			const lower = graph.getNodeAttributes(to) as RiverNodeAttributes;
			let most = 0;
			for (const i of through) most = Math.max(most, water[i]!);
			const id = valley?.valley;
			store(from, to, fromValley.has(from) ? subdivide(line, finestCell) : line, {
				length,
				cells,
				drop: Math.max(0, upper.elevation - lower.elevation),
				accumulation: lower.accumulation,
				discharge: lower.discharge,
				order: 1,
				intermittent:
					lower.kind === 'sink' || water[through[through.length - 1]!]! < LOSING_SHARE * most,
				distributary: deltas.has(stem) && start >= split.apexes.get(stem)!.at,
				...(id ? { valley: id } : {})
			});
			traced += 1;
		}
		/** The mouths of a delta's side branches, drawn a step thinner. */
		const sideMouths = new Set<string>();
		for (const [k, { mouth, cells: deltaCells, branches }] of deltas) {
			const apex = split.apexes.get(k)!.id;
			const { elevation } = graph.getNodeAttributes(apex) as RiverNodeAttributes;
			branches.forEach((line, n) => {
				const id = `${apex}_d${n + 1}`;
				const [x, y] = line[line.length - 1]!;
				const share = 1 / (branches.length + 1);
				const side: RiverNodeAttributes = {
					kind: 'mouth',
					x,
					y,
					elevation: 0,
					accumulation: accumulation.data[mouth]! * share,
					discharge: water[mouth]! * share,
					order: 1,
					into: 'sea'
				};
				graph.addNode(id, side);
				sideMouths.add(id);
				let length = 0;
				for (let i = 1; i < line.length; i++) {
					length += arcDistance(line[i - 1]![0], line[i - 1]![1], line[i]![0], line[i]![1]);
				}
				store(apex, id, fromValley.has(apex) ? subdivide(line, finestCell) : line, {
					length,
					cells: deltaCells,
					drop: Math.max(0, elevation),
					accumulation: side.accumulation,
					discharge: side.discharge,
					order: 1,
					intermittent: false,
					distributary: true
				});
				traced += 1;
			});
		}

		// --- stream order, then check the network is actually a valid DAG ---
		const orders = computeStrahlerOrders(graph);
		graph.forEachNode((id) => graph.setNodeAttribute(id, 'order', orders.get(id) ?? 1));
		graph.forEachEdge((edgeId, _attributes, source, target) => {
			const order = orders.get(source) ?? 1;
			// The main channel of a delta keeps the river's order; the side
			// branches carry less and are drawn a step thinner.
			const side = sideMouths.has(target);
			graph.setEdgeAttribute(edgeId, 'order', side ? Math.max(1, order - 1) : order);
			if (side) graph.setNodeAttribute(target, 'order', Math.max(1, order - 1));
		});

		const report = validateRiverDag(graph);
		if (!report.valid) {
			throw new Error(`Invalid river network: ${report.errors.slice(0, 3).join('; ')}`);
		}

		let intermittent = 0;
		graph.forEachEdge((_id, attributes) => {
			if (attributes.intermittent) intermittent += 1;
		});
		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_RIVERS, graph: graph.export() }],
			geometryChanges,
			counts: {
				segments: traced,
				sources: report.sources,
				junctions: report.junctions,
				mouths: report.mouths,
				sinks: report.sinks,
				deltas: deltas.size,
				intermittent,
				maxOrder: report.maxOrder
			},
			notes: [
				`${params.minCatchment} deg² catchment is ${Math.round(threshold)} cells on this grid`
			]
		};
	}
};

/**
 * The skeleton valley each reach runs down, if any: the valley whose burned
 * cells cover the most of the reach's cells, when they cover at least
 * VALLEY_SHARE of them. A delta's channel runs on the coast, never down one.
 */
function valleyReaches<R extends { cells: number[]; delta?: boolean }>(
	reaches: R[],
	valleyCells: Int32Array[],
	cellCount: number
): Map<R, number> {
	// The valleys crossing each cell, as one list per cell.
	const start = new Int32Array(cellCount + 1);
	const seen = new Int32Array(cellCount).fill(-1);
	valleyCells.forEach((path, c) => {
		for (const i of path) {
			if (seen[i] === c) continue;
			seen[i] = c;
			start[i + 1] = start[i + 1]! + 1;
		}
	});
	for (let i = 0; i < cellCount; i++) start[i + 1] = start[i + 1]! + start[i]!;
	const list = new Int32Array(start[cellCount]!);
	const fill = start.slice(0, cellCount);
	seen.fill(-1);
	valleyCells.forEach((path, c) => {
		for (const i of path) {
			if (seen[i] === c) continue;
			seen[i] = c;
			list[fill[i]!] = c;
			fill[i] = fill[i]! + 1;
		}
	});
	const result = new Map<R, number>();
	const tally = new Map<number, number>();
	for (const r of reaches) {
		if (r.delta) continue;
		tally.clear();
		for (const i of r.cells) {
			for (let k = start[i]!; k < start[i + 1]!; k++) {
				tally.set(list[k]!, (tally.get(list[k]!) ?? 0) + 1);
			}
		}
		let best = -1;
		let most = 0;
		for (const [c, n] of tally) {
			if (n > most || (n === most && c < best)) {
				best = c;
				most = n;
			}
		}
		if (best >= 0 && most >= VALLEY_SHARE * r.cells.length) result.set(r, best);
	}
	return result;
}

/**
 * The valley a piece of a stem runs down: that of the reach, as routing found
 * it, that the piece shares the most length with. None if it also runs more
 * than `slack` along a reach down another: it is then in neither all the way.
 */
function valleyAlong(
	stem: { line: Position[]; marks: { at: number }[] },
	piece: { start: number; end: number },
	of: (reach: number) => { valley?: string } | undefined,
	slack: number
): { valley?: string } | undefined {
	const bounds = [0, ...stem.marks.map((mark) => mark.at), stem.line.length - 1];
	const shares: { channel: { valley?: string } | undefined; length: number }[] = [];
	for (let n = 0; n + 1 < bounds.length; n++) {
		const from = Math.max(piece.start, bounds[n]!);
		const to = Math.min(piece.end, bounds[n + 1]!);
		if (to > from) shares.push({ channel: of(n), length: lengthBetween(stem.line, from, to) });
	}
	shares.sort((a, b) => b.length - a.length);
	const { channel } = shares[0] ?? {};
	const mixed = shares.some(
		(s) => s.channel && s.channel.valley !== channel?.valley && s.length > slack
	);
	return mixed ? undefined : channel;
}

/** A line with every segment longer than `most` split evenly into shorter ones. */
function subdivide(line: Position[], most: number): Position[] {
	const out: Position[] = line.length > 0 ? [line[0]!] : [];
	for (let i = 1; i < line.length; i++) {
		const a = line[i - 1]!;
		const b = line[i]!;
		const pieces = Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / (0.9 * most));
		for (let k = 1; k < pieces; k++) {
			out.push([a[0] + ((b[0] - a[0]) * k) / pieces, a[1] + ((b[1] - a[1]) * k) / pieces]);
		}
		out.push(b);
	}
	return out;
}

/**
 * A line moved to start at `a` and end at `b`: each end shifted all the way
 * there, the shift fading out along the line over four times its size, and
 * at least `reach`, but never past the middle.
 */
function meetEnds(line: Position[], a: Position, b: Position, reach: number): Position[] {
	if (line.length < 2) return [a, b];
	const along = [0];
	for (let i = 1; i < line.length; i++) {
		along.push(along[i - 1]! + hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
	}
	const total = along[along.length - 1]!;
	const shift = (from: Position, to: Position) => {
		const dx = to[0] - from[0];
		const dy = to[1] - from[1];
		return { dx, dy, length: Math.min(total / 2, Math.max(reach, 4 * hypot(dx, dy))) };
	};
	const head = shift(line[0]!, a);
	const tail = shift(line[line.length - 1]!, b);
	return line.map((p, i) => {
		const s = along[i]!;
		const fa = head.length > 0 ? Math.max(0, 1 - s / head.length) : i === 0 ? 1 : 0;
		const fb =
			tail.length > 0 ? Math.max(0, 1 - (total - s) / tail.length) : i === line.length - 1 ? 1 : 0;
		return [p[0] + head.dx * fa + tail.dx * fb, p[1] + head.dy * fa + tail.dy * fb];
	});
}

/**
 * How many cells back from the sea a delta starts, or 0 for none: longer for
 * bigger rivers, doubling the discharge adding a cell.
 */
function deltaLength(discharge: number, threshold: number): number {
	if (!(discharge >= threshold)) return 0;
	return Math.min(DELTA_MAX_CELLS, Math.round(2 + Math.log2(discharge / threshold)));
}

/**
 * The side branches of a delta, as lines from the apex to the sea.
 *
 * The main channel already runs from the apex to the river's own mouth.
 * Branches are fanned to either side of the way there, alternately, each a
 * little wider than the last. One that finds no sea that way is dropped, so a
 * delta never runs inland. The others are drawn off the channel itself,
 * following its bends, at the first spread that keeps clear of other rivers,
 * on its own side of the channel or else the other if that is free; failing
 * all, dropped.
 *
 * @param way straight from the apex's cell to the mouth
 * @param lobe whether it lies on a delta lobe, where branches may spread and run further
 * @param settle the branch as it will be stored, or undefined if it meets a river
 */
function deltaBranches(
	way: [Position, Position],
	channel: Position[],
	discharge: number,
	threshold: number,
	cellSize: number,
	land: (p: Position) => number,
	lobe: boolean,
	random: ReturnType<typeof rngFromString>,
	settle: (branch: Position[]) => Position[] | undefined
): Position[][] {
	const [apex, mouth] = way;
	const vx = mouth[0] - apex[0];
	const vy = mouth[1] - apex[1];
	const reach = hypot(vx, vy);
	if (reach < cellSize) return [];
	const furthest = lobe ? LOBE_BRANCH_REACH : BRANCH_REACH;
	const spreads = lobe ? LOBE_SPREADS : BRANCH_SPREADS;
	const count = 1 + (discharge >= threshold * 4 ? 1 : 0) + (discharge >= threshold * 16 ? 1 : 0);
	const branches: Position[][] = [];
	const taken = new Set<number>();
	const firstSide = random.next() < 0.5 ? -1 : 1;
	for (let k = 0; k < count; k++) {
		const side = k % 2 === 0 ? firstSide : -firstSide;
		const wider = 0.3 * Math.floor(k / 2);
		const angle = side * (0.5 + wider + random.range(-0.08, 0.08));
		const dx = (vx * Math.cos(angle) - vy * Math.sin(angle)) / reach;
		const dy = (vx * Math.sin(angle) + vy * Math.cos(angle)) / reach;
		let sea = false;
		for (let t = reach * 0.4; t <= reach * furthest && !sea; t += cellSize / 3) {
			sea = land([apex[0] + dx * t, apex[1] + dy * t]) < 0.5;
		}
		if (!sea) continue;
		// Two branches down one side would run on together, but for the third,
		// which is wider.
		const sides = [side, -side].filter((s) => !taken.has(s) || (s === side && k >= 2));
		const ways = spreads.flatMap((spread) => sides.map((s) => s * (spread + wider)));
		for (const spread of ways) {
			const branch = deltaBranch(channel, spread, cellSize, land, furthest);
			const settled = branch && settle(branch);
			if (!settled) continue;
			branches.push(settled);
			taken.add(Math.sign(spread));
			break;
		}
	}
	return branches;
}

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

/**
 * A river's cell path smoothed in one piece, with the places its nodes end
 * up on the smooth line.
 *
 * The cell path is a staircase of single-cell steps in eight directions;
 * smoothed as it is, every step shows as a corner. So it is first
 * straightened to within `tolerance`, between nodes, leaving only its real
 * turns, which Chaikin corner cutting then rounds. Cutting moves a node's
 * vertex off the line, but the midpoint of the two points cut either side of
 * it stays on it - and stays a midpoint through every later pass, since
 * Chaikin keeps each edge's midpoint. That point is inserted, and returned as
 * where the node now is.
 */
function smoothThroughNodes(
	points: Position[],
	nodes: number[],
	passes: number,
	tolerance: number
): { line: Position[]; anchors: number[] } {
	const keys = [0, ...nodes, points.length - 1];
	let line: Position[] = [points[0]!];
	let anchors: number[] = [];
	for (let k = 1; k < keys.length; k++) {
		const piece = simplifyPolyline(points.slice(keys[k - 1]!, keys[k]! + 1), false, tolerance);
		line.push(...piece.slice(1));
		if (k < keys.length - 1) anchors.push(line.length - 1);
	}
	if (passes === 0 || line.length < 3) return { line, anchors };
	// After the first pass vertex i sits between new points 2i and 2i + 1;
	// after each further pass, edge e becomes edge 2e + 1.
	line = chaikin(line, passes);
	anchors = anchors.map((i) => {
		let edge = 2 * i;
		for (let pass = 1; pass < passes; pass++) edge = 2 * edge + 1;
		return edge;
	});
	const out: Position[] = [];
	const placed: number[] = [];
	let next = 0;
	for (let i = 0; i < line.length; i++) {
		out.push(line[i]!);
		if (anchors[next] === i) {
			const a = line[i]!;
			const b = line[i + 1]!;
			out.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
			placed.push(out.length - 1);
			next += 1;
		}
	}
	return { line: out, anchors: placed };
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
 * wave - its height, its phase and, along the reach, how fast it advances -
 * so no two bends are alike and no stretch is a regular zigzag.
 *
 * Lengths are measured along the ground, `widthAt` telling how a degree of
 * longitude shrinks towards the poles: in plain degrees, bends of a river running east there
 * would be squeezed along it into spikes, and those of one running north
 * flattened.
 *
 * The line is first resampled every quarter of a cell, so each bend has the
 * points to be a curve. The swing fades to nothing within three quarters of a
 * cell of either end, so every reach still starts and ends exactly on its
 * node and joins its neighbours where it did. Each reach draws its own offsets,
 * so two streams running side by side do not swing in step, and `room` holds
 * each swing back where another river runs close by.
 */
function meander(
	points: Position[],
	amplitude: number,
	cellSize: number,
	noise: SurfaceNoise,
	key: string,
	room: (x: number, y: number, most: number) => number,
	widthAt: (latitude: number) => number
): Position[] {
	if (amplitude <= 0 || points.length < 2) return points;
	const along = [0];
	for (let i = 1; i < points.length; i++) {
		const [ax, ay] = points[i - 1]!;
		const [bx, by] = points[i]!;
		along.push(along[i - 1]! + hypot((bx - ax) * widthAt((ay + by) / 2), by - ay));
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
	// The phase advances at a rate the slow noise speeds up and slows down,
	// so bends come at uneven intervals instead of one regular wave.
	let angle = phase;
	const startX = samples[0]![0];
	return samples.map((p, i) => {
		const scale = widthAt(p[1]);
		// Its place for the noise, as far from the start as on the ground.
		const x = scale === 1 ? p[0] : startX + (p[0] - startX) * scale;
		if (i > 0) {
			angle +=
				(2 * Math.PI * spacing) / (wavelength * (1 + 0.45 * noise.raw(x - ox, p[1] - oy, slow)));
		}
		if (i === 0 || i === last) return p;
		const s = Math.min(i * spacing, total);
		const fade = smoothstep(0, taper, Math.min(s, total - s));
		const before = samples[i - 1]!;
		const after = samples[i + 1]!;
		const tx = (after[0] - before[0]) * scale;
		const ty = after[1] - before[1];
		const length = hypot(tx, ty) || 1;
		const height = amplitude * (0.55 + 0.45 * noise.raw(x + ox, p[1] + oy, slow));
		const swing = height * fade * Math.sin(angle + 0.9 * noise.raw(x + oy, p[1] + ox, slow));
		const push = Math.sign(swing) * room(p[0], p[1], Math.abs(swing));
		return [p[0] - ((ty / length) * push) / scale, p[1] + (tx / length) * push];
	});
}
