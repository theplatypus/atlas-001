import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { FieldPatch, GeometryPatch, GraphPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_HOTSPOTS,
	ARTIFACT_INTRAPLATE,
	ARTIFACT_LAND_MASK,
	ARTIFACT_PLATES,
	ARTIFACT_REGIONS,
	ARTIFACT_TECTONICS,
	FIELD_HOTSPOT_RELIEF,
	FIELD_LAND_MASK,
	FIELD_REGION_CELLS,
	FIELD_SUTURE_RELIEF,
	FIELD_TECTONICS,
	GRAPH_HOTSPOTS,
	GRAPH_HOTSPOT_TRACKS,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	extentHeight,
	extentWidth,
	spansGlobe
} from '../../model/types.js';
import type { Position } from '../../geometry/geometry.js';
import type { RegionAttributes } from './regions.js';
import type { HotspotAttributes } from './hotspots.js';
import { regionOrder } from '../regionRaster.js';
import { chamferNearest } from '../distanceField.js';
import { gridGeometry } from '../gridGeometry.js';
import { resampleBilinear, resampleNearest } from '../resample.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import { smoothstep, toUnit } from '../noise.js';
import type { Rng } from '../rng.js';
import { arc, growPlates, pickSeeds, rotateAboutPole, round } from './plates.js';
import type { PlateAttributes } from './plates.js';
import { sharedBorder } from './tectonics.js';
import { CUTOFF, Lattice } from '../lattice.js';

export { CUTOFF, Lattice };

const STEP_ID = 'intraplate';
export const INTRAPLATE_GEOMETRY_PREFIX = 'intraplate/';
export const SUTURES_GEOMETRY_ID = `${INTRAPLATE_GEOMETRY_PREFIX}sutures`;

export interface IntraplateParams extends Record<string, unknown> {
	/** How far back a hotspot's track goes, in millions of years. */
	trackAge: number;
	/** How many plates the earlier cycle had; their boundaries are the sutures. */
	olderPlateCount: number;
	/** How far old ranges spread either side of a suture, in region spacings. */
	sutureWidth: number;
}

/**
 * What the intra-plate stage found for a hotspot: one node of the hotspot
 * tracks graph, keyed by the hotspot's id.
 */
export interface HotspotTrackAttributes {
	/** The plate it lies under. */
	plate: string;
	/** Whether it lies under land. */
	land: boolean;
	geometryId: string;
	/** The track its plate carried away, when it has one. */
	trackGeometryId?: string;
	/** Length of the track, in km. */
	trackLength: number;
	/** Volcanoes raised along the track, the active one included. */
	volcanoes: number;
}

/** Kilometres per degree of arc on Earth. */
const KM_PER_DEGREE = 111.195;
/** Height of a hotspot's swell, as a share of its volcano. */
const SWELL_HEIGHT = 0.35;
/** Radius of the swell, in region spacings. */
export const SWELL_RADIUS = 1.2;
/** Radius of a volcano, in region spacings, and at least this many cells. */
const CONE_RADIUS = 0.35;
const CONE_MIN_CELLS = 1.5;
/** Gaps between volcanoes along a track, in cone radii. */
const GAP_MIN = 0.8;
const GAP_MAX = 1.6;
/** How much an extinct volcano has sunk and worn by the far end of the track. */
const AGE_DECAY = 0.75;
/**
 * Where along a suture ranges stand: the massif noise, 0 to 1, between these
 * two values goes from no range to a full one, so most of a suture's length
 * is gaps and the ranges along it stand apart.
 */
const MASSIF_FROM = 0.5;
const MASSIF_TO = 0.75;
/** Uplift at which an active belt starts and finishes taking over from a suture. */
const BELT_FADE: [number, number] = [0.08, 0.25];

/**
 * Plate tectonics, part three: relief away from the boundaries.
 *
 * Hotspots are fixed beneath the plates. A plate rotating over one carries
 * each volcano it raises away along a small circle about its pole, so the
 * track - an active volcano, then older and lower ones, then seamounts - is
 * exactly the plate's motion run backwards from the hotspot. Editing a plate's
 * motion bends its tracks; nothing moves the hotspots.
 *
 * Old ranges stand where the plates of an earlier cycle collided. That cycle
 * is grown again from the regions with a seed of its own and no regard for
 * coasts, so its boundaries - the sutures - cut across today's continents.
 * Only what lies on land and away from active belts is kept, broken along its
 * length into separate ranges.
 *
 * The result is two shapes from 0 to 1, which the height stage turns into
 * metres, and the hotspots, tracks and sutures as shapes for the map. Nothing
 * here decides land or sea: the land mask has done that already.
 */
export const intraplateStep: GenerationStep<IntraplateParams> = {
	id: STEP_ID,
	label: 'Intra-plate relief',
	description: 'Places hotspots and their tracks, and the sutures of an earlier cycle of plates.',
	inputs: [
		ARTIFACT_REGIONS,
		ARTIFACT_LAND_MASK,
		ARTIFACT_PLATES,
		ARTIFACT_TECTONICS,
		ARTIFACT_HOTSPOTS
	],
	outputs: [ARTIFACT_INTRAPLATE],
	contents: {
		[ARTIFACT_INTRAPLATE]: {
			fields: [FIELD_HOTSPOT_RELIEF, FIELD_SUTURE_RELIEF],
			graphs: [GRAPH_HOTSPOT_TRACKS],
			geometryPrefixes: [INTRAPLATE_GEOMETRY_PREFIX]
		}
	},

	defaultParams: {
		trackAge: 80,
		olderPlateCount: 6,
		sutureWidth: 1.5
	},

	paramSpecs: [
		{
			key: 'trackAge',
			label: 'Track age',
			summary: 'How far back hotspot tracks reach; older tracks are longer.',
			unit: 'Myr',
			kind: 'number',
			min: 0,
			max: 200,
			step: 5,
			help: 'How far back hotspot tracks go: a plate at 5 cm/yr draws 50 km per million years.'
		},
		{
			key: 'olderPlateCount',
			label: 'Older plates',
			summary: 'Plates of an earlier cycle, whose collisions left worn-down ranges.',
			kind: 'number',
			min: 1,
			max: 30,
			step: 1,
			help: 'Plates of an earlier cycle. Where they collided, worn-down old ranges cross today’s continents.'
		},
		{
			key: 'sutureWidth',
			label: 'Suture width',
			summary: 'How far old ranges spread either side of a suture, in region spacings.',
			kind: 'number',
			min: 0.3,
			max: 4,
			step: 0.1,
			help: 'How far old ranges spread either side of a suture, in region spacings.'
		}
	],

	run(world, params, context): WorldPatch {
		const regions = world.graphs.get(GRAPH_REGIONS);
		const plateGraph = world.graphs.get(GRAPH_PLATES);
		const cellsField = world.fields.get(FIELD_REGION_CELLS);
		const maskField = world.fields.get(FIELD_LAND_MASK);
		const removeAll: GeometryPatch = {
			kind: 'removeGeometryPrefix',
			prefix: INTRAPLATE_GEOMETRY_PREFIX
		};
		if (
			!regions ||
			regions.order === 0 ||
			!cellsField ||
			!maskField ||
			!plateGraph ||
			plateGraph.order === 0
		) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_HOTSPOT_TRACKS }],
				geometryChanges: [removeAll],
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_HOTSPOT_RELIEF },
					{ kind: 'removeField', fieldId: FIELD_SUTURE_RELIEF }
				],
				counts: { hotspots: 0 }
			};
		}

		const { extent } = world.metadata;
		const order = regionOrder(regions);
		const indexOf = new Map(order.map((id, index) => [id, index]));
		const attributes = order.map(
			(id) => regions.getNodeAttributes(id) as unknown as RegionAttributes
		);
		const plateIds = plateGraph.nodes().slice().sort();
		const plateIndex = new Map(plateIds.map((id, index) => [id, index]));
		const plates = plateIds.map(
			(id) => plateGraph.getNodeAttributes(id) as unknown as PlateAttributes
		);
		const plateOf = new Int32Array(order.length);
		attributes.forEach((a, i) => {
			plateOf[i] = plateIndex.get(a.plate ?? '') ?? 0;
		});

		const width = cellsField.width;
		const height = cellsField.height;
		const cells = width * height;
		const regionCells = cellsField.data;
		const land = resampleNearest(maskField.data, maskField.width, maskField.height, width, height);
		const plateAt = new Int32Array(cells);
		for (let i = 0; i < cells; i++) {
			const r = regionCells[i]!;
			plateAt[i] = r >= 0 ? plateOf[r]! : -1;
		}
		const wrapX = spansGlobe(extent);
		const grid = gridGeometry(extent, width, height);
		const lattice = new Lattice(extent, width, height);
		const spacing = Math.sqrt((extentWidth(extent) * extentHeight(extent)) / order.length);
		const geometryChanges: GeometryPatch[] = [removeAll];

		// --- hotspots and their tracks ---
		// Placed, and edited by hand, upstream; in id order, so generated ones
		// come first and the result never depends on the graph's insertion order.
		const hotspotSource = world.graphs.get(GRAPH_HOTSPOTS);
		const hotspotList: [string, Position][] = (hotspotSource?.nodes() ?? [])
			.slice()
			.sort()
			.map((id) => [
				id,
				(hotspotSource!.getNodeAttributes(id) as unknown as HotspotAttributes).position
			]);
		const coneRadius = Math.max(
			CONE_RADIUS * spacing,
			CONE_MIN_CELLS * Math.max(grid.cellHeight, extentWidth(extent) / width)
		);
		const hotspotRelief = new Float32Array(cells);
		const hotspotGraph = new Graph();
		let volcanoCount = 0;
		let trackKm = 0;
		for (const [id, position] of hotspotList) {
			const cell = lattice.cellAt(position[0], position[1]);
			if (cell < 0 || plateAt[cell]! < 0) continue;
			const p = plateAt[cell]!;
			const plate = plates[p]!;
			const track = traceTrack(position, plate, params.trackAge, 0.25 * spacing, (lon, lat) => {
				const at = lattice.cellAt(lon, lat);
				return at >= 0 && plateAt[at] === p;
			});
			// The swell, then the volcanoes: the active one, then older ones
			// spaced along the track, each lower than the last on average.
			lattice.splat(hotspotRelief, position, SWELL_RADIUS * spacing, SWELL_HEIGHT);
			lattice.splat(hotspotRelief, position, coneRadius, 1);
			const volcanoes = placeVolcanoes(
				track,
				params.trackAge,
				coneRadius,
				context.rng.forEntity(STEP_ID, id)
			);
			for (const volcano of volcanoes) {
				lattice.splat(hotspotRelief, volcano.position, coneRadius, volcano.height);
			}
			volcanoCount += volcanoes.length + 1;
			const length = trackLength(track.points) * KM_PER_DEGREE;
			trackKm += length;

			const geometryId = `${INTRAPLATE_GEOMETRY_PREFIX}hotspot/${id}`;
			geometryChanges.push({
				kind: 'setGeometry',
				geometryId,
				geometry: { type: 'Point', coordinates: position }
			});
			const node: HotspotTrackAttributes = {
				plate: plateIds[p]!,
				land: land[cell]! >= 0.5,
				geometryId,
				trackLength: round(length, 1),
				volcanoes: volcanoes.length + 1
			};
			if (track.points.length > 1) {
				node.trackGeometryId = `${INTRAPLATE_GEOMETRY_PREFIX}track/${id}`;
				geometryChanges.push({
					kind: 'setGeometry',
					geometryId: node.trackGeometryId,
					geometry: {
						type: 'MultiLineString',
						coordinates: splitAtAntimeridian(track.points, wrapX)
					}
				});
			}
			hotspotGraph.addNode(id, node);
		}

		// --- sutures of the older plates ---
		const sutureRelief = new Float32Array(cells);
		const olderCount = Math.max(1, Math.min(Math.round(params.olderPlateCount), order.length));
		const tectonicsField = world.fields.get(FIELD_TECTONICS);
		const uplift = tectonicsField
			? resampleBilinear(
					tectonicsField.data,
					tectonicsField.width,
					tectonicsField.height,
					width,
					height
				)
			: undefined;
		const fadeAt = (cell: number): number =>
			uplift ? 1 - smoothstep(BELT_FADE[0], BELT_FADE[1], Math.abs(uplift[cell]!)) : 1;
		const sutureLines: Position[][] = [];
		let sutureLength = 0;
		if (olderCount >= 2) {
			const random = context.rng.forStep(`${STEP_ID}::older`);
			const seeds = pickSeeds(order, attributes, olderCount, random);
			const olderOf = growPlates(
				regions,
				order,
				indexOf,
				attributes.map(() => false),
				seeds,
				0,
				random,
				`${STEP_ID}::older`
			);
			const olderAt = new Int32Array(cells);
			for (let i = 0; i < cells; i++) {
				const r = regionCells[i]!;
				olderAt[i] = r >= 0 ? olderOf[r]! : -1;
			}
			const onSuture = (i: number): boolean => {
				const o = olderAt[i]!;
				if (o < 0) return false;
				for (const j of lattice.neighbours(i)) {
					if (j >= 0 && olderAt[j]! >= 0 && olderAt[j] !== o) return true;
				}
				return false;
			};
			const { distance, source } = chamferNearest(onSuture, {
				width,
				height,
				cellWidth: grid.cellWidth,
				cellHeight: grid.cellHeight,
				wrapX
			});
			// Ranges along a suture, not one even wall: whole stretches of it
			// rise and others fall to nothing. Read where the suture is, so a
			// range keeps its height across its width.
			const massifs = createSurfaceNoise(context.rng.forStep(`${STEP_ID}::massifs`), extent);
			const massifParams = {
				octaves: 2,
				frequency: 1 / (3 * spacing),
				persistence: 0.5,
				lacunarity: 2
			};
			const massifAt = new Map<number, number>();
			const sutureWidth = Math.max(params.sutureWidth, 0.05) * spacing;
			for (let i = 0; i < cells; i++) {
				if (land[i]! < 0.5) continue;
				const s = source[i]!;
				if (s < 0) continue;
				const profile = sutureProfile(distance[i]!, sutureWidth);
				if (profile === 0) continue;
				let massif = massifAt.get(s);
				if (massif === undefined) {
					const [x, y] = lattice.centre(s);
					massif = smoothstep(MASSIF_FROM, MASSIF_TO, toUnit(massifs.fbm(x, y, massifParams)));
					massifAt.set(s, massif);
				}
				if (massif === 0) continue;
				sutureRelief[i] = profile * massif * fadeAt(i);
			}

			// The sutures as lines: shared borders between regions on different
			// older plates, where they cross land outside the active belts.
			regions.forEachEdge((_edge, _raw, a, b) => {
				const ia = indexOf.get(a)!;
				const ib = indexOf.get(b)!;
				if (olderOf[ia] === olderOf[ib]) return;
				const [first, second] = ia < ib ? [ia, ib] : [ib, ia];
				const border = sharedBorder(
					world,
					attributes[first]!,
					attributes[second]!,
					wrapX ? extentWidth(extent) : 0
				);
				for (const line of border) {
					const [mx, my] = midpoint(line);
					const cell = lattice.cellAt(mx, my);
					if (cell < 0 || land[cell]! < 0.5 || fadeAt(cell) <= 0.5) continue;
					sutureLines.push(line);
					sutureLength += trackLength(line);
				}
			});
			if (sutureLines.length > 0) {
				geometryChanges.push({
					kind: 'setGeometry',
					geometryId: SUTURES_GEOMETRY_ID,
					geometry: { type: 'MultiLineString', coordinates: sutureLines }
				});
			}
		}

		const graphChanges: GraphPatch[] = [
			{ kind: 'replaceGraph', graphId: GRAPH_HOTSPOT_TRACKS, graph: hotspotGraph.export() }
		];
		const fieldChanges: FieldPatch[] = [
			{
				kind: 'setField',
				fieldId: FIELD_HOTSPOT_RELIEF,
				width,
				height,
				extent,
				data: hotspotRelief
			},
			{
				kind: 'setField',
				fieldId: FIELD_SUTURE_RELIEF,
				width,
				height,
				extent,
				data: sutureRelief
			}
		];
		return {
			graphChanges,
			geometryChanges,
			fieldChanges,
			counts: {
				hotspots: hotspotGraph.order,
				volcanoes: volcanoCount,
				sutures: sutureLines.length
			},
			notes: [
				`${hotspotGraph.order} hotspots, ${Math.round(trackKm)} km of tracks`,
				olderCount >= 2
					? `${olderCount} older plates, ${Math.round(sutureLength)}° of sutures on land`
					: 'no older plates, no sutures'
			]
		};
	}
};

/**
 * How high an old range stands at `distance` from its suture, 0 to 1, for a
 * suture `width` wide (both in degrees of arc): broad, keeping more than half
 * its height half a width out, and nothing beyond `CUTOFF` of its reach.
 */
export function sutureProfile(distance: number, width: number): number {
	const reach = 0.85 * width;
	if (!(reach > 0) || distance > CUTOFF * reach) return 0;
	return Math.exp(-((distance / reach) ** 2));
}

/** A hotspot's track: positions its plate carried away from it, with their ages. */
export interface Track {
	points: Position[];
	/** Age of each point, in millions of years: 0 at the hotspot. */
	ages: number[];
}

/**
 * Where a plate has carried what formed over a hotspot, back to `trackAge`
 * million years: turning the hotspot about the plate's pole by
 * `rotationRate * t`, sampled every `step` degrees of arc, until the track
 * leaves the plate (or the world).
 */
export function traceTrack(
	hotspot: Position,
	plate: Pick<PlateAttributes, 'pole' | 'rotationRate'>,
	trackAge: number,
	step: number,
	onPlate: (lon: number, lat: number) => boolean
): Track {
	const points: Position[] = [hotspot];
	const ages = [0];
	const total = Math.max(0, plate.rotationRate * trackAge);
	if (total <= 0 || plate.rotationRate <= 0) return { points, ages };
	const radius = arc(plate.pole[0], plate.pole[1], hotspot[0], hotspot[1]);
	// Degrees of arc travelled per degree turned.
	const perDegree = Math.max(Math.sin((radius * Math.PI) / 180), 1e-3);
	const turn = Math.max(step, 1e-3) / perDegree;
	const samples = Math.min(Math.ceil(total / turn), 20000);
	for (let k = 1; k <= samples; k++) {
		const angle = Math.min(k * turn, total);
		const [lon, lat] = rotateAboutPole(plate.pole, angle, hotspot[0], hotspot[1]);
		if (!onPlate(lon, lat)) break;
		points.push([lon, lat]);
		ages.push(angle / plate.rotationRate);
	}
	return { points, ages };
}

/**
 * Extinct volcanoes along a track, past the active one: spaced at random
 * gaps, each lower the older it is - the floor beneath it has cooled and sunk,
 * and it has worn down - with some scatter.
 */
export function placeVolcanoes(
	track: Track,
	trackAge: number,
	coneRadius: number,
	random: Rng
): { position: Position; age: number; height: number }[] {
	const volcanoes: { position: Position; age: number; height: number }[] = [];
	let next = random.range(GAP_MIN, GAP_MAX) * coneRadius;
	let travelled = 0;
	for (let i = 1; i < track.points.length; i++) {
		const [ax, ay] = track.points[i - 1]!;
		const [bx, by] = track.points[i]!;
		const segment = arc(ax, ay, bx, by);
		while (segment > 0 && travelled + segment >= next) {
			const t = (next - travelled) / segment;
			let dx = bx - ax;
			if (dx > 180) dx -= 360;
			if (dx < -180) dx += 360;
			const position: Position = [ax + t * dx, ay + t * (by - ay)];
			const age = track.ages[i - 1]! + t * (track.ages[i]! - track.ages[i - 1]!);
			const decay = 1 - AGE_DECAY * Math.sqrt(Math.min(age / Math.max(trackAge, 1e-6), 1));
			volcanoes.push({ position, age, height: decay * random.range(0.7, 1) });
			next += random.range(GAP_MIN, GAP_MAX) * coneRadius;
		}
		travelled += segment;
	}
	return volcanoes;
}

/** Total length of a polyline, in degrees of arc. */
export function trackLength(points: Position[]): number {
	let total = 0;
	for (let i = 1; i < points.length; i++) {
		total += arc(points[i - 1]![0], points[i - 1]![1], points[i]![0], points[i]![1]);
	}
	return total;
}

/** A polyline as lines that never jump across the antimeridian. */
function splitAtAntimeridian(points: Position[], wrapX: boolean): Position[][] {
	if (!wrapX) return [points];
	const lines: Position[][] = [[points[0]!]];
	for (let i = 1; i < points.length; i++) {
		if (Math.abs(points[i]![0] - points[i - 1]![0]) > 180) lines.push([]);
		lines[lines.length - 1]!.push(points[i]!);
	}
	return lines.filter((line) => line.length > 1);
}

function midpoint(line: Position[]): Position {
	if (line.length > 2) return line[Math.floor(line.length / 2)]!;
	const [a, b] = [line[0]!, line[line.length - 1]!];
	return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
