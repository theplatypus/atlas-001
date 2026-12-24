import { sharedRuns } from '../../geometry/sharedRuns.js';
import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_LAND_MASK,
	ARTIFACT_PLATES,
	ARTIFACT_REGIONS,
	ARTIFACT_TECTONICS,
	FIELD_ARC_RELIEF,
	FIELD_REGION_CELLS,
	FIELD_TECTONICS,
	GRAPH_PLATE_BOUNDARIES,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	extentHeight,
	extentWidth,
	spansGlobe
} from '../../model/types.js';
import type { ReadonlyWorld } from '../../model/types.js';
import type { Position } from '../../geometry/geometry.js';
import { regionsOnSphere } from './regions.js';
import type { RegionAttributes } from './regions.js';
import { regionOrder } from '../regionRaster.js';
import { chamferNearest } from '../distanceField.js';
import { gridGeometry } from '../gridGeometry.js';
import { gaussianBlur } from '../vector/smooth.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import { smoothstep } from '../noise.js';
import { Lattice } from '../lattice.js';
import type { Rng } from '../rng.js';
import { arc, plateVelocity, round } from './plates.js';
import type { PlateAttributes } from './plates.js';
import { hypot } from '../../geometry/hypot.js';

const STEP_ID = 'tectonics';
export const PLATES_GEOMETRY_PREFIX = 'plates/';

export interface TectonicsParams extends Record<string, unknown> {
	/** Width of mountain belts, trenches and ridges, in region spacings. */
	beltWidth: number;
}

export type BoundaryKind = 'convergent' | 'divergent' | 'transform';

/** A stretch of boundary between two plates: one node of the boundaries graph. */
export interface PlateBoundaryAttributes {
	/** The two plates, in id order. */
	plates: [string, string];
	/** Length of the shared border, in degrees of arc. */
	length: number;
	/** The kind covering most of that length. */
	kind: BoundaryKind;
	/** Share of the length of each kind. */
	shares: Record<BoundaryKind, number>;
	/** Mean closing rate in cm per year: negative where the plates move apart. */
	closingRate: number;
	/** One MultiLineString per kind present along this boundary. */
	geometryIds: Partial<Record<BoundaryKind, string>>;
}

/** Closing or shearing rate at which a boundary does all it can, cm per year. */
const FULL_RATE = 6;
/** A boundary is convergent or divergent when this share of its motion is head on. */
const HEAD_ON = 0.35;
/** Smoothing of the uplift field, in cells, to round off where belts meet. */
const UPLIFT_SMOOTHING = 1.5;
/** How far behind an ocean-ocean boundary the arc stands, in belt widths: where the uplift raises it. */
const ARC_SETBACK = 0.6;
/** Least closing, as a share of a full one, for a boundary to raise arc volcanoes. */
const ARC_MIN = 0.15;
/** Radius of an arc volcano, in region spacings, and at least this many cells. */
const ARC_CONE_RADIUS = 0.25;
const ARC_CONE_MIN_CELLS = 1.5;
/**
 * Gaps between arc volcanoes, in cone radii: wide enough that the saddle
 * between two cones falls well below their peaks, so an arc breaks the
 * surface as separate islands, not as one ridge.
 */
const ARC_GAP_MIN = 2;
const ARC_GAP_MAX = 3.5;

/**
 * Plate tectonics, part two: what happens where plates meet.
 *
 * Where two plates meet, their relative motion at that point decides what
 * happens, and the crust on each side - continental for a land region,
 * oceanic for a sea region - decides how:
 *
 *   converging, continent and continent   a collision range on both sides
 *   converging, ocean under continent     a trench offshore, a range inland
 *   converging, ocean and ocean           a trench, an arc on the other side
 *   separating, continent                 a rift valley between shoulders
 *   separating, ocean                     a mid-ocean ridge
 *   sliding past                          little but a low ridge
 *
 * The result is a field the height stage builds mountains and trenches from,
 * and the boundaries as a graph and as lines, by kind. Reads the plates'
 * motions as edited, so changing one by hand reshapes the ranges it drives.
 */
export const tectonicsStep: GenerationStep<TectonicsParams> = {
	id: STEP_ID,
	label: 'Tectonics',
	description: 'Works out where plates collide, part and slide, and the uplift that follows.',
	inputs: [ARTIFACT_PLATES, ARTIFACT_REGIONS, ARTIFACT_LAND_MASK],
	outputs: [ARTIFACT_TECTONICS],
	contents: {
		[ARTIFACT_TECTONICS]: {
			fields: [FIELD_TECTONICS, FIELD_ARC_RELIEF],
			graphs: [GRAPH_PLATE_BOUNDARIES],
			geometryPrefixes: [PLATES_GEOMETRY_PREFIX]
		}
	},

	defaultParams: {
		beltWidth: 1
	},

	paramSpecs: [
		{
			key: 'beltWidth',
			label: 'Belt width',
			summary: 'Width of mountain belts, trenches and ridges, in region spacings.',
			kind: 'number',
			min: 0.3,
			max: 3,
			step: 0.1
		}
	],

	run(world, params, context): WorldPatch {
		const regions = world.graphs.get(GRAPH_REGIONS);
		const plateGraph = world.graphs.get(GRAPH_PLATES);
		const cellsField = world.fields.get(FIELD_REGION_CELLS);
		const removeAll: GeometryPatch = {
			kind: 'removeGeometryPrefix',
			prefix: PLATES_GEOMETRY_PREFIX
		};
		if (!regions || regions.order === 0 || !cellsField || !plateGraph || plateGraph.order === 0) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_PLATE_BOUNDARIES }],
				geometryChanges: [removeAll],
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_TECTONICS },
					{ kind: 'removeField', fieldId: FIELD_ARC_RELIEF }
				],
				counts: { boundaries: 0 }
			};
		}

		const { extent } = world.metadata;
		const order = regionOrder(regions);
		const indexOf = new Map(order.map((id, index) => [id, index]));
		const attributes = order.map(
			(id) => regions.getNodeAttributes(id) as unknown as RegionAttributes
		);
		const continental = attributes.map((a) => a.land === true);
		const plateIds = plateGraph.nodes().slice().sort();
		const plateIndex = new Map(plateIds.map((id, index) => [id, index]));
		const plates = plateIds.map(
			(id) => plateGraph.getNodeAttributes(id) as unknown as PlateAttributes
		);
		const plateOf = new Int32Array(order.length);
		attributes.forEach((a, i) => {
			plateOf[i] = plateIndex.get(a.plate ?? '') ?? 0;
		});

		// --- what happens at each pair of regions across a boundary ---
		const pairs = new Map<string, PairMotion>();
		const pairMotion = (a: number, b: number): PairMotion => {
			const key = `${a}|${b}`;
			let motion = pairs.get(key);
			if (!motion) {
				motion = relativeMotion(
					attributes[a]!,
					attributes[b]!,
					plates[plateOf[a]!]!,
					plates[plateOf[b]!]!
				);
				pairs.set(key, motion);
			}
			return motion;
		};

		// --- uplift field ---
		const width = cellsField.width;
		const height = cellsField.height;
		const cells = width * height;
		const regionCells = cellsField.data;
		const plateAt = new Int32Array(cells);
		for (let i = 0; i < cells; i++) {
			const r = regionCells[i]!;
			plateAt[i] = r >= 0 ? plateOf[r]! : -1;
		}
		const wrapX = spansGlobe(extent);
		// A boundary cell is one with a 4-neighbour on another plate; it
		// remembers which region is across, so the belt spreading from it knows
		// what it is a belt of.
		const across = new Int32Array(cells).fill(-1);
		const onOther = (j: number, p: number): boolean =>
			j >= 0 && plateAt[j]! >= 0 && plateAt[j] !== p;
		for (let row = 0; row < height; row++) {
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				const p = plateAt[i]!;
				if (p < 0) continue;
				// West, east, north, south: the first on another plate.
				const west = col > 0 ? i - 1 : wrapX ? i + width - 1 : -1;
				const east = col < width - 1 ? i + 1 : wrapX ? i - width + 1 : -1;
				const north = row > 0 ? i - width : -1;
				const south = row < height - 1 ? i + width : -1;
				const j = onOther(west, p)
					? west
					: onOther(east, p)
						? east
						: onOther(north, p)
							? north
							: onOther(south, p)
								? south
								: -1;
				if (j >= 0) across[i] = regionCells[j]!;
			}
		}
		const grid = gridGeometry(extent, width, height);
		const { distance, source } = chamferNearest((i) => across[i]! >= 0, {
			width,
			height,
			cellWidth: grid.cellWidth,
			cellHeight: grid.cellHeight,
			wrapX
		});

		const spacing = Math.sqrt((extentWidth(extent) * extentHeight(extent)) / order.length);
		const belt = Math.max(params.beltWidth, 0.05) * spacing;
		// Ranges are not the same height all along: some stretches rise to
		// massifs, others sag to passes.
		const along = createSurfaceNoise(context.rng.forStep(`${STEP_ID}::along`), extent);
		const alongParams = {
			octaves: 2,
			frequency: 1 / (2 * spacing),
			persistence: 0.5,
			lacunarity: 2
		};
		// How fast each boundary cell closes and shears, smoothed along the
		// boundary. Each pair of regions across it has its own normal, and
		// the normals of neighbouring pairs swing about, so read raw the rates
		// would jump from pair to pair and a range would come out as a string
		// of beads. Averaged over half a region spacing, they vary as the
		// plates' rotations do: smoothly.
		// The rates are only read at boundary cells, so only those are blurred.
		const seedMask = new Float32Array(cells);
		const closingRaw = new Float32Array(cells);
		const shearRaw = new Float32Array(cells);
		const seeds: number[] = [];
		for (let i = 0; i < cells; i++) {
			if (across[i]! < 0) continue;
			const motion = pairMotion(regionCells[i]!, across[i]!);
			seedMask[i] = 1;
			closingRaw[i] = motion.closing;
			shearRaw[i] = motion.shear;
			seeds.push(i);
		}
		const sigma = Math.max(1, (0.5 * spacing) / grid.cellHeight);
		const weight = gaussianBlur(seedMask, width, height, sigma, wrapX, seeds);
		const closingAt = gaussianBlur(closingRaw, width, height, sigma, wrapX, seeds);
		const shearAt = gaussianBlur(shearRaw, width, height, sigma, wrapX, seeds);
		for (const i of seeds) {
			const w = weight[i]!;
			closingAt[i] = w > 1e-6 ? closingAt[i]! / w : 0;
			shearAt[i] = w > 1e-6 ? shearAt[i]! / w : 0;
		}

		const uplift = new Float32Array(cells);
		// Where arc volcanoes may stand: behind ocean-ocean boundaries, on the
		// plate that does not sink, where the uplift raises the arc.
		const arcAxis: ArcAxisCell[] = [];
		for (let row = 0; row < height; row++) {
			const y = extent.minY + ((row + 0.5) / height) * extentHeight(extent);
			const axisTolerance = 0.6 * Math.max(grid.cellWidth[row]!, grid.cellHeight);
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				const s = source[i]!;
				const p = plateAt[i]!;
				if (s < 0 || p < 0) continue;
				const d = distance[i]!;
				if (d > 3 * belt) continue;
				// The pair as seen from this cell's side of the boundary.
				const seedRegion = regionCells[s]!;
				const otherRegion = across[s]!;
				let own: number;
				let other: number;
				if (plateOf[seedRegion] === p) {
					own = seedRegion;
					other = otherRegion;
				} else if (plateOf[otherRegion] === p) {
					own = otherRegion;
					other = seedRegion;
				} else continue;
				const ownDenser = plates[plateOf[own]!]!.density > plates[plateOf[other]!]!.density;
				if (!continental[own] && !continental[other] && !ownDenser) {
					const converging = smoothstep(0, FULL_RATE, closingAt[s]!);
					if (converging > ARC_MIN && Math.abs(d - ARC_SETBACK * belt) <= axisTolerance) {
						arcAxis.push({ cell: i, strength: converging });
					}
				}
				const shape = boundaryProfile(
					closingAt[s]!,
					shearAt[s]!,
					continental[own]!,
					continental[other]!,
					ownDenser,
					d,
					belt
				);
				if (shape === 0) continue;
				const x = extent.minX + ((col + 0.5) / width) * extentWidth(extent);
				uplift[i] = shape * (0.6 + 0.4 * along.fbm(x, y, alongParams));
			}
		}
		const smoothed = gaussianBlur(uplift, width, height, UPLIFT_SMOOTHING, wrapX);
		const lattice = new Lattice(extent, width, height);
		const coneRadius = Math.max(
			ARC_CONE_RADIUS * spacing,
			ARC_CONE_MIN_CELLS * Math.max(grid.cellHeight, extentWidth(extent) / width)
		);
		const arcVolcanoes = placeArcVolcanoes(
			arcAxis,
			lattice,
			coneRadius,
			context.rng.forStep(`${STEP_ID}::arcs`)
		);
		// Each cone stays on its own plate: none spills over the trench onto
		// the plate that sinks.
		const arcRelief = new Float32Array(cells);
		for (const volcano of arcVolcanoes) {
			const plate = plateAt[volcano.cell]!;
			lattice.splat(
				arcRelief,
				volcano.position,
				coneRadius,
				volcano.height,
				(i) => plateAt[i] === plate
			);
		}

		// --- graph and boundary lines ---
		const graph = new Graph();
		const geometryChanges: GeometryPatch[] = [removeAll];
		const lines = new Map<string, Map<BoundaryKind, Position[][]>>();
		const totals = new Map<
			string,
			{ length: number; byKind: Record<BoundaryKind, number>; closing: number }
		>();
		regions.forEachEdge((_edge, raw, a, b) => {
			const ia = indexOf.get(a)!;
			const ib = indexOf.get(b)!;
			const pa = plateOf[ia]!;
			const pb = plateOf[ib]!;
			if (pa === pb) return;
			const [first, second] = pa < pb ? [ia, ib] : [ib, ia];
			const key = `${plateOf[first]}|${plateOf[second]}`;
			const motion = pairMotion(first, second);
			const border = sharedBorder(
				world,
				attributes[first]!,
				attributes[second]!,
				wrapX ? extentWidth(extent) : 0
			);
			// Neighbours in the triangulation whose shared edge falls outside the
			// world, or which meet at a single corner, share no border on the map.
			if (border.length === 0) return;
			const length = polylineLength(border);
			const byKind = lines.get(key) ?? new Map<BoundaryKind, Position[][]>();
			lines.set(key, byKind);
			for (const line of border) {
				const list = byKind.get(motion.kind) ?? [];
				list.push(line);
				byKind.set(motion.kind, list);
			}
			const total = totals.get(key) ?? {
				length: 0,
				byKind: { convergent: 0, divergent: 0, transform: 0 },
				closing: 0
			};
			total.length += length;
			total.byKind[motion.kind] += length;
			total.closing += motion.closing * length;
			totals.set(key, total);
		});
		for (const [key, total] of totals) {
			const [pa, pb] = key.split('|').map(Number) as [number, number];
			const geometryIds: Partial<Record<BoundaryKind, string>> = {};
			for (const [kind, polylines] of lines.get(key) ?? []) {
				const geometryId = `${PLATES_GEOMETRY_PREFIX}${plateIds[pa]}_${plateIds[pb]}/${kind}`;
				geometryIds[kind] = geometryId;
				geometryChanges.push({
					kind: 'setGeometry',
					geometryId,
					geometry: { type: 'MultiLineString', coordinates: polylines }
				});
			}
			const shares = {
				convergent: total.byKind.convergent / Math.max(total.length, 1e-9),
				divergent: total.byKind.divergent / Math.max(total.length, 1e-9),
				transform: total.byKind.transform / Math.max(total.length, 1e-9)
			};
			const kind = (Object.keys(shares) as BoundaryKind[]).reduce((best, k) =>
				shares[k] > shares[best] ? k : best
			);
			const boundary: PlateBoundaryAttributes = {
				plates: [plateIds[pa]!, plateIds[pb]!],
				length: round(total.length, 3),
				kind,
				shares,
				closingRate: round(total.closing / Math.max(total.length, 1e-9), 2),
				geometryIds
			};
			graph.addNode(`pb_${plateIds[pa]}_${plateIds[pb]}`, boundary);
		}

		let convergent = 0;
		let divergent = 0;
		let transform = 0;
		graph.forEachNode((_id, a) => {
			const boundary = a as PlateBoundaryAttributes;
			convergent += boundary.length * boundary.shares.convergent;
			divergent += boundary.length * boundary.shares.divergent;
			transform += boundary.length * boundary.shares.transform;
		});

		return {
			graphChanges: [
				{ kind: 'replaceGraph', graphId: GRAPH_PLATE_BOUNDARIES, graph: graph.export() }
			],
			geometryChanges,
			fieldChanges: [
				{ kind: 'setField', fieldId: FIELD_TECTONICS, width, height, extent, data: smoothed },
				{ kind: 'setField', fieldId: FIELD_ARC_RELIEF, width, height, extent, data: arcRelief }
			],
			counts: { boundaries: graph.order, arcVolcanoes: arcVolcanoes.length },
			notes: [
				`boundaries: ${Math.round(convergent)}° converging, ${Math.round(divergent)}° parting, ${Math.round(transform)}° sliding`
			]
		};
	}
};

/** A cell on the axis of an island arc, and how hard its boundary closes there, 0 to 1. */
export interface ArcAxisCell {
	cell: number;
	strength: number;
}

/**
 * Arc volcanoes along the axis cells: visited in an order shuffled by
 * `random`, each kept when it lies farther from every kept volcano than that
 * volcano's gap (2 to 3.5 cone radii), so they stand apart at irregular
 * spacings rather than as a wall. Each is as tall as its boundary closes
 * hard, with some scatter.
 */
export function placeArcVolcanoes(
	axis: ArcAxisCell[],
	lattice: Lattice,
	coneRadius: number,
	random: Rng
): { cell: number; position: Position; height: number }[] {
	const order = axis.slice();
	for (let k = order.length - 1; k > 0; k--) {
		const j = random.int(k + 1);
		[order[k], order[j]] = [order[j]!, order[k]!];
	}
	// Kept volcanoes by bucket of the largest gap, in degrees of latitude.
	const reach = ARC_GAP_MAX * coneRadius;
	const buckets = new Map<string, { position: Position; gap: number }[]>();
	// Columns of buckets go round the globe, so volcanoes either side of the
	// antimeridian still see each other; a bounded world never spans them all.
	const columns = Math.ceil(360 / reach);
	const column = (k: number) => ((k % columns) + columns) % columns;
	const bucketOf = (lon: number, lat: number): [number, number] => [
		Math.floor((lon + 180) / reach),
		Math.floor(lat / reach)
	];
	const volcanoes: { cell: number; position: Position; height: number }[] = [];
	for (const { cell, strength } of order) {
		const position = lattice.centre(cell);
		const [bx, by] = bucketOf(position[0], position[1]);
		// A degree of longitude shrinks towards the poles: look as many
		// buckets east and west as the gap spans there.
		const span = Math.min(
			Math.ceil(1 / Math.max(Math.cos((position[1] * Math.PI) / 180), 0.02)),
			Math.floor(columns / 2)
		);
		let clear = true;
		for (let dy = -1; dy <= 1 && clear; dy++) {
			for (let dx = -span; dx <= span && clear; dx++) {
				for (const kept of buckets.get(`${column(bx + dx)}|${by + dy}`) ?? []) {
					if (arc(position[0], position[1], kept.position[0], kept.position[1]) < kept.gap) {
						clear = false;
						break;
					}
				}
			}
		}
		if (!clear) continue;
		const gap = random.range(ARC_GAP_MIN, ARC_GAP_MAX) * coneRadius;
		const key = `${column(bx)}|${by}`;
		const list = buckets.get(key) ?? [];
		list.push({ position, gap });
		buckets.set(key, list);
		volcanoes.push({ cell, position, height: strength * random.range(0.7, 1) });
	}
	return volcanoes;
}

/** How two regions on either side of a plate boundary move against each other. */
interface PairMotion {
	kind: BoundaryKind;
	/** cm per year, positive where the regions close on each other. */
	closing: number;
	/** cm per year of sideways motion along the boundary. */
	shear: number;
}

/**
 * The elevation a boundary adds at distance `d` from it, roughly -1 to 1.
 *
 * `ownContinental` and `otherContinental` are the crust on this side and the
 * far side; `ownDenser` says, where two oceanic plates collide, whether this
 * side is the one that sinks.
 */
export function boundaryProfile(
	closing: number,
	shear: number,
	ownContinental: boolean,
	otherContinental: boolean,
	ownDenser: boolean,
	d: number,
	belt: number
): number {
	const bump = (centre: number, width: number) => Math.exp(-(((d - centre) / width) ** 2));
	// Blended by rate rather than switched by kind, so a boundary turning from
	// head-on to oblique fades from a range to a fault instead of stopping.
	const converging = smoothstep(0, FULL_RATE, closing);
	const parting = smoothstep(0, FULL_RATE, -closing);
	const sliding = smoothstep(0, FULL_RATE, shear) * Math.max(0, 1 - converging - parting);
	let shape = 0.12 * sliding * bump(0, 0.4 * belt);
	if (converging > 0) {
		if (ownContinental && otherContinental) shape += converging * bump(0, 1.2 * belt);
		else if (ownContinental) shape += converging * 0.85 * bump(0.6 * belt, 0.8 * belt);
		else if (otherContinental || ownDenser) shape -= converging * bump(0.2 * belt, 0.35 * belt);
		else shape += converging * 0.6 * bump(0.6 * belt, 0.5 * belt);
	}
	if (parting > 0) {
		if (ownContinental)
			shape += parting * (0.18 * bump(0.9 * belt, 0.5 * belt) - 0.55 * bump(0, 0.4 * belt));
		else shape += parting * 0.6 * bump(0, belt);
	}
	return shape;
}

function relativeMotion(
	a: RegionAttributes,
	b: RegionAttributes,
	plateA: PlateAttributes,
	plateB: PlateAttributes
): PairMotion {
	const [ax, ay] = a.site ?? a.centroid;
	const [bx, by] = b.site ?? b.centroid;
	let dLon = bx - ax;
	if (dLon > 180) dLon -= 360;
	if (dLon < -180) dLon += 360;
	const midLon = ax + dLon / 2;
	const midLat = (ay + by) / 2;
	let nx = dLon * Math.cos((midLat * Math.PI) / 180);
	let ny = by - ay;
	const norm = hypot(nx, ny) || 1;
	nx /= norm;
	ny /= norm;
	const [vax, vay] = plateVelocity(plateA, midLon, midLat);
	const [vbx, vby] = plateVelocity(plateB, midLon, midLat);
	const rx = vax - vbx;
	const ry = vay - vby;
	const closing = rx * nx + ry * ny;
	const shear = Math.abs(rx * ny - ry * nx);
	const total = hypot(rx, ry);
	const kind: BoundaryKind =
		closing > HEAD_ON * total
			? 'convergent'
			: closing < -HEAD_ON * total
				? 'divergent'
				: 'transform';
	return { kind, closing, shear };
}

/** The border two regions share, as drawn (see `sharedRuns`). */
export function sharedBorder(
	world: ReadonlyWorld,
	a: RegionAttributes,
	b: RegionAttributes,
	turn: number
): Position[][] {
	const ringOf = (r: RegionAttributes): Position[] | undefined => {
		const geometry = world.geometries.get(r.geometryId);
		return geometry?.type === 'Polygon' ? geometry.coordinates[0] : undefined;
	};
	const ringA = ringOf(a);
	const ringB = ringOf(b);
	if (!ringA || !ringB) return [];
	return sharedRuns(ringA, ringB, turn, regionsOnSphere(world) ? 'stored' : 'exact');
}

function polylineLength(lines: Position[][]): number {
	let total = 0;
	for (const line of lines) {
		for (let i = 1; i < line.length; i++) {
			total += arc(line[i - 1]![0], line[i - 1]![1], line[i]![0], line[i]![1]);
		}
	}
	return total;
}
