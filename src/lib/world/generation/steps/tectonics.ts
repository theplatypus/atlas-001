import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_LAND_MASK,
	ARTIFACT_PLATES,
	ARTIFACT_REGIONS,
	ARTIFACT_TECTONICS,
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
import type { RegionAttributes } from './regions.js';
import { regionOrder } from '../regionRaster.js';
import { chamferNearest } from '../distanceField.js';
import { gridGeometry } from '../gridGeometry.js';
import { gaussianBlur } from '../vector/smooth.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import { smoothstep } from '../noise.js';
import { arc, plateVelocity, round } from './plates.js';
import type { PlateAttributes } from './plates.js';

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

	defaultParams: {
		beltWidth: 1
	},

	paramSpecs: [
		{
			key: 'beltWidth',
			label: 'Belt width',
			kind: 'number',
			min: 0.3,
			max: 3,
			step: 0.1,
			help: 'Width of mountain belts, trenches and ridges, in region spacings.'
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
				fieldChanges: [{ kind: 'removeField', fieldId: FIELD_TECTONICS }],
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
		for (let row = 0; row < height; row++) {
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				const p = plateAt[i]!;
				if (p < 0) continue;
				const neighbours = [
					col > 0 ? i - 1 : wrapX ? i + width - 1 : -1,
					col < width - 1 ? i + 1 : wrapX ? i - width + 1 : -1,
					row > 0 ? i - width : -1,
					row < height - 1 ? i + width : -1
				];
				for (const j of neighbours) {
					if (j >= 0 && plateAt[j]! >= 0 && plateAt[j] !== p) {
						across[i] = regionCells[j]!;
						break;
					}
				}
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
		const seedMask = new Float32Array(cells);
		const closingRaw = new Float32Array(cells);
		const shearRaw = new Float32Array(cells);
		for (let i = 0; i < cells; i++) {
			if (across[i]! < 0) continue;
			const motion = pairMotion(regionCells[i]!, across[i]!);
			seedMask[i] = 1;
			closingRaw[i] = motion.closing;
			shearRaw[i] = motion.shear;
		}
		const sigma = Math.max(1, (0.5 * spacing) / grid.cellHeight);
		const weight = gaussianBlur(seedMask, width, height, sigma, wrapX);
		const closingAt = gaussianBlur(closingRaw, width, height, sigma, wrapX);
		const shearAt = gaussianBlur(shearRaw, width, height, sigma, wrapX);
		for (let i = 0; i < cells; i++) {
			const w = weight[i]!;
			closingAt[i] = w > 1e-6 ? closingAt[i]! / w : 0;
			shearAt[i] = w > 1e-6 ? shearAt[i]! / w : 0;
		}

		const uplift = new Float32Array(cells);
		for (let row = 0; row < height; row++) {
			const y = extent.minY + ((row + 0.5) / height) * extentHeight(extent);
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
				const shape = boundaryProfile(
					closingAt[s]!,
					shearAt[s]!,
					continental[own]!,
					continental[other]!,
					plates[plateOf[own]!]!.density > plates[plateOf[other]!]!.density,
					d,
					belt
				);
				if (shape === 0) continue;
				const x = extent.minX + ((col + 0.5) / width) * extentWidth(extent);
				uplift[i] = shape * (0.6 + 0.4 * along.fbm(x, y, alongParams));
			}
		}
		const smoothed = gaussianBlur(uplift, width, height, UPLIFT_SMOOTHING, wrapX);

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
				{ kind: 'setField', fieldId: FIELD_TECTONICS, width, height, extent, data: smoothed }
			],
			counts: { boundaries: graph.order },
			notes: [
				`boundaries: ${Math.round(convergent)}° converging, ${Math.round(divergent)}° parting, ${Math.round(transform)}° sliding`
			]
		};
	}
};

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
	const norm = Math.hypot(nx, ny) || 1;
	nx /= norm;
	ny /= norm;
	const [vax, vay] = plateVelocity(plateA, midLon, midLat);
	const [vbx, vby] = plateVelocity(plateB, midLon, midLat);
	const rx = vax - vbx;
	const ry = vay - vby;
	const closing = rx * nx + ry * ny;
	const shear = Math.abs(rx * ny - ry * nx);
	const total = Math.hypot(rx, ry);
	const kind: BoundaryKind =
		closing > HEAD_ON * total
			? 'convergent'
			: closing < -HEAD_ON * total
				? 'divergent'
				: 'transform';
	return { kind, closing, shear };
}

/**
 * The border two regions share, as drawn: the runs of one region's ring whose
 * vertices are also on the other's.
 *
 * Both rings carry the same curved border, built from the same pair of
 * regions and quantized the same way, so the shared stretch matches vertex for
 * vertex. On a planet the rings run continuously across the antimeridian, so
 * the other ring is also tried shifted a turn either way.
 */
function sharedBorder(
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
	for (const shift of turn > 0 ? [0, turn, -turn] : [0]) {
		const onB = new Set(ringB.map(([x, y]) => `${x + shift},${y}`));
		const inside = ringA.slice(0, -1).map(([x, y]) => onB.has(`${x},${y}`));
		const n = inside.length;
		if (!inside.some(Boolean)) continue;
		// Start just after a vertex not on the border, so no run is split.
		const start = inside.indexOf(false);
		if (start < 0) return [ringA.slice()];
		const runs: Position[][] = [];
		let run: Position[] = [];
		for (let k = 1; k <= n; k++) {
			const i = (start + k) % n;
			if (inside[i]) run.push(ringA[i]!);
			else {
				if (run.length > 1) runs.push(run);
				run = [];
			}
		}
		if (run.length > 1) runs.push(run);
		if (runs.length > 0) return runs;
	}
	return [];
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
