import Graph from 'graphology';
import { Delaunay } from 'd3-delaunay';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_REGIONS,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS
} from '../../model/types.js';
import type { ReadonlyWorld } from '../../model/types.js';
import type { ControlPointId, RegionId } from '../../model/ids.js';
import {
	REGION_GEOMETRY_PREFIX,
	regionEdgeId,
	regionGeometryId,
	regionIdForControlPoint
} from '../../model/ids.js';
import type { Position } from '../../geometry/geometry.js';
import {
	closeRing,
	polygonArea,
	ringCentroid,
	ringSphericalArea
} from '../../geometry/geometry.js';
import { arcDistance, extentWidth, spansGlobe, wrapLongitude } from '../../model/types.js';
import { rngFromString } from '../rng.js';
import { quantize } from '../../geometry/simplify.js';
import { hypot } from '../../geometry/hypot.js';
import {
	ringSphericalCentroid,
	sphericalCells,
	sphericalDelaunay,
	unitVectors
} from '../../geometry/sphericalVoronoi.js';
import type { BorderShape, SphericalDiagram } from '../../geometry/sphericalVoronoi.js';

const STEP_ID = 'regions';

export interface RegionParams extends Record<string, unknown> {
	/** Lloyd relaxation iterations applied to the generating points. */
	relaxation: number;
	/** Clip the diagram to the world extent shrunk by this margin. */
	clipMargin: number;
	/**
	 * How far shared borders bow away from the straight Voronoi edge, as a
	 * share of the room each border has. 0 keeps the straight diagram.
	 */
	curvature: number;
	/** Points along each curved border, counting both ends: how finely it is drawn. */
	borderPoints: number;
	/**
	 * Irregular wiggle laid along each border, from 0 to 1, as a share of the
	 * room the border has. 0 keeps the smooth curves.
	 */
	borderNoise: number;
	/**
	 * What a planet's cells are built on: the sphere, or the Mercator plane as
	 * for planets saved before the sphere. No effect on a bounded world.
	 */
	diagram: 'sphere' | 'mercator';
}

export interface RegionAttributes {
	sourceControlPointId: ControlPointId;
	geometryId: string;
	/** Polygon centroid. */
	centroid: Position;
	/**
	 * Cell area as square degrees of the lon/lat plane. Useful as a geometric
	 * property of the polygon, but not a real measure of ground covered.
	 */
	/**
	 * The point the cell was actually generated from. Equal to the control
	 * point unless Lloyd relaxation moved it, which is why downstream stages
	 * must map a position to a region through this and not through the control
	 * point or the centroid.
	 */
	site: Position;
	area: number;
	/**
	 * Area on the sphere, in square degrees of arc. This is the one to use for
	 * anything physical: at 60 degrees of latitude it is half the planar area.
	 */
	surfaceArea: number;
	/** Set by the land mask stage. */
	land?: boolean;
	landOverridden?: boolean;
	/**
	 * Set by the land mask stage on the regions of a continental island: the
	 * number of the group cut off with this region. Absent elsewhere.
	 */
	continentalIsland?: number;
	/** Set by the plates stage: the plate this region rides on. */
	plate?: string;
	/** Set by the height stage. */
	elevation?: { min: number; mean: number; max: number };
	/** Set by the climate stage. */
	temperatureMean?: number;
	moistureMean?: number;
	/** Set by the biome stage. */
	biome?: string;
	/** The biome most of the region's land is, wherever it has land; set by the biome stage. */
	landBiome?: string | null;
}

export interface RegionEdgeAttributes {
	/** Great-circle distance between the two region centroids, in degrees of arc. */
	length: number;
}

/**
 * Phase 2 — Voronoi regions.
 *
 * Built on the sphere for a planet, in the Mercator plane for a bounded world
 * (and for a planet saved before the sphere, see `diagram`).
 *
 * Produces the `regions` graph (one node per Voronoi cell, one edge per pair of
 * cells sharing a boundary) plus one polygon geometry per region.
 *
 * Adjacency comes from the Delaunay triangulation rather than from comparing
 * clipped polygon vertices: it is symmetric by construction and free of
 * floating-point tie-breaking. The two definitions differ only for cells whose
 * shared Voronoi edge falls entirely outside the world.
 */
export const regionsStep: GenerationStep<RegionParams> = {
	id: STEP_ID,
	label: 'Voronoi regions',
	description: 'Builds Voronoi cells and the region adjacency graph from the control points.',
	inputs: [ARTIFACT_CONTROL_POINTS],
	outputs: [ARTIFACT_REGIONS],
	contents: {
		[ARTIFACT_REGIONS]: {
			graphs: [GRAPH_REGIONS],
			geometryPrefixes: [REGION_GEOMETRY_PREFIX]
		}
	},

	defaultParams: {
		relaxation: 0,
		clipMargin: 0,
		curvature: 0.45,
		borderPoints: 8,
		borderNoise: 0.35,
		diagram: 'sphere'
	},

	paramSpecs: [
		{
			key: 'relaxation',
			label: 'Lloyd relaxation',
			summary: 'Passes that even out region sizes; 0 keeps the raw random cells.',
			kind: 'number',
			min: 0,
			max: 8,
			step: 1
		},
		{
			key: 'clipMargin',
			label: 'Clip margin',
			summary: 'Room around the world kept when cutting the region cells, in world units.',
			kind: 'number',
			min: 0,
			max: 5,
			step: 0.1
		},
		{
			key: 'curvature',
			label: 'Border curvature',
			summary: 'How far region borders bow away from straight lines.',
			kind: 'number',
			min: 0,
			max: 0.9,
			step: 0.05
		},
		{
			key: 'borderNoise',
			label: 'Border noise',
			summary: 'Small irregular wiggle along region borders, so they look less ruled.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'borderPoints',
			label: 'Border points',
			summary: 'Points along each curved border; more is smoother. Reruns nearly every stage.',
			kind: 'number',
			min: 2,
			max: 16,
			step: 1
		},
		{
			key: 'diagram',
			label: 'Planet borders',
			summary: "How a planet's regions are cut; on the flat map is how planets saved earlier were.",
			kind: 'choice',
			options: [
				{ value: 'sphere', label: 'On the sphere' },
				{ value: 'mercator', label: 'On the flat map' }
			]
		}
	],

	run(world, params, context): WorldPatch {
		const source = world.graphs.get(GRAPH_CONTROL_POINTS);
		if (!source || source.order === 0) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_REGIONS }],
				geometryChanges: [{ kind: 'removeGeometryPrefix', prefix: REGION_GEOMETRY_PREFIX }],
				counts: { regions: 0, adjacencies: 0 }
			};
		}

		// Sorted for determinism: graphology preserves insertion order, but the
		// diagram must not depend on the order edits happened to arrive in.
		const pointIds = (source.nodes() as ControlPointId[]).slice().sort();
		const coords = new Float64Array(pointIds.length * 2);
		pointIds.forEach((id, i) => {
			coords[i * 2] = source.getNodeAttribute(id, 'x') as number;
			coords[i * 2 + 1] = source.getNodeAttribute(id, 'y') as number;
		});

		const e = world.metadata.extent;
		const m = Math.max(0, params.clipMargin);
		const wraps = spansGlobe(e);
		const span = extentWidth(e);
		const count = pointIds.length;

		const curvature = Math.max(0, params.curvature);
		const noise = Math.min(1, Math.max(0, params.borderNoise ?? 0));
		const samples = Math.max(2, Math.round(params.borderPoints));
		const relaxation = Math.floor(params.relaxation);
		const regionOf = (i: number): RegionId => regionIdForControlPoint(pointIds[i]!);
		const flatCells = (): Cells => {
			/**
			 * On a planet the diagram has to join up across the antimeridian. Copies
			 * of every generator are placed one world to the left and one to the
			 * right, so a cell at the edge is bounded by its true neighbour rather
			 * than by the edge of the map. Only the middle copy is kept; the clip box
			 * is widened so the copies have room to form.
			 */
			const build = (sites: Float64Array) => {
				const working = toWorkingPlane(sites);
				const source = wraps ? replicate(working, span) : working;
				const delaunay = new Delaunay(source);
				const bottom = mercatorY(e.minY + m);
				const top = mercatorY(e.maxY - m);
				const bounds: [number, number, number, number] = wraps
					? [e.minX - span, bottom, e.maxX + span, top]
					: [e.minX + m, bottom, e.maxX - m, top];
				return { delaunay, voronoi: delaunay.voronoi(bounds) };
			};
			// Index of the primary (middle) copy of point i.
			const primary = (i: number): number => (wraps ? count + i : i);

			let { delaunay, voronoi } = build(coords);

			for (let iteration = 0; iteration < relaxation; iteration++) {
				for (let i = 0; i < count; i++) {
					const cell = voronoi.cellPolygon(primary(i));
					if (!cell) continue;
					const [cx, cy] = ringCentroid(cell as Position[]);
					coords[i * 2] = wraps ? wrapLongitude(cx, e) : cx;
					coords[i * 2 + 1] = latitudeOf(cy);
				}
				({ delaunay, voronoi } = build(coords));
			}

			return {
				site: (i) => [coords[i * 2]!, coords[i * 2 + 1]!],
				ring: (i) => {
					const cell = voronoi.cellPolygon(primary(i));
					if (!cell || cell.length < 4) return null;
					// Rounded like all stored geometry. A border point is computed the
					// same way in both cells it belongs to, so it rounds the same way in
					// both, and neighbours still meet exactly.
					return closeRing(
						quantize(
							fromWorkingPlane(
								curveBorders(
									cell as Position[],
									primary(i),
									delaunay,
									(raw) => {
										const j = wraps ? raw % count : raw;
										return j === i ? null : regionOf(j);
									},
									regionOf(i),
									curvature,
									noise,
									samples,
									context.seedNamespace
								)
							)
						)
					);
				},
				centroid: ringCentroid,
				// Neighbours are found over the replicated point set, so fold each one
				// back onto the generator it is a copy of.
				neighbours: (i) =>
					[...delaunay.neighbors(primary(i))].map((raw) => (wraps ? raw % count : raw))
			};
		};

		const curved: BorderShape | undefined =
			curvature > 0 || noise > 0
				? (p, q, i, siteI, j, siteJ) =>
						hypot(q[0] - p[0], q[1] - p[1]) < MIN_CURVED_EDGE
							? []
							: borderCurve(
									p,
									q,
									regionOf(i),
									siteI,
									regionOf(j),
									siteJ,
									curvature,
									noise,
									samples,
									context.seedNamespace
								)
				: undefined;
		const cells =
			(wraps && params.diagram === 'sphere'
				? sphereCells(coords, relaxation, e.minY + m, e.maxY - m, curved)
				: undefined) ?? flatCells();

		const graph = new Graph({ type: 'undirected' });
		const geometryChanges: GeometryPatch[] = [
			{ kind: 'removeGeometryPrefix', prefix: REGION_GEOMETRY_PREFIX }
		];
		const regionIds: (RegionId | null)[] = [];
		const centroids: Position[] = [];

		pointIds.forEach((cpId, i) => {
			const ring = cells.ring(i);
			if (!ring) {
				regionIds.push(null);
				centroids.push([0, 0]);
				return;
			}
			const regionId = regionIdForControlPoint(cpId);
			const geometryId = regionGeometryId(regionId);
			const polygon = { type: 'Polygon' as const, coordinates: [ring] };
			const centroid = cells.centroid(ring);

			geometryChanges.push({ kind: 'setGeometry', geometryId, geometry: polygon });
			const attributes: RegionAttributes = {
				sourceControlPointId: cpId,
				geometryId,
				// Rings stay continuous across the antimeridian, so the centroid can
				// land outside the extent; bring just that back into range.
				centroid: wraps ? [wrapLongitude(centroid[0], e), centroid[1]] : centroid,
				site: cells.site(i),
				area: polygonArea(polygon),
				surfaceArea: ringSphericalArea(ring)
			};
			graph.addNode(regionId, attributes);
			regionIds.push(regionId);
			centroids.push(centroid);
		});

		let adjacencies = 0;
		for (let i = 0; i < count; i++) {
			const a = regionIds[i];
			if (!a) continue;
			for (const j of cells.neighbours(i)) {
				if (j <= i) continue;
				const b = regionIds[j];
				if (!b) continue;
				const key = regionEdgeId(a, b);
				if (graph.hasEdge(key)) continue;
				const ca = centroids[i]!;
				const cb = centroids[j]!;
				const edgeAttributes: RegionEdgeAttributes = {
					length: arcDistance(ca[0], ca[1], cb[0], cb[1])
				};
				graph.addEdgeWithKey(key, a, b, edgeAttributes);
				adjacencies += 1;
			}
		}

		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_REGIONS, graph: graph.export() }],
			geometryChanges,
			counts: { regions: graph.order, adjacencies }
		};
	}
};

/** A Voronoi diagram cut to the world, whatever it was built on. Cells are numbered as the points. */
interface Cells {
	/** Where a cell was generated from, relaxation included. */
	site(i: number): Position;
	/** A cell's closed ring as it is stored, or null where nothing is left of it. */
	ring(i: number): Position[] | null;
	centroid(ring: Position[]): Position;
	neighbours(i: number): Iterable<number>;
}

/**
 * A planet's cells on the sphere: borders along the great circles halfway
 * between two sites, then curved. Undefined where too few points stand apart
 * for a triangulation of the sphere.
 */
function sphereCells(
	points: Float64Array,
	relaxation: number,
	south: number,
	north: number,
	curved: BorderShape | undefined
): Cells | undefined {
	const sites = points.slice();
	let diagram: SphericalDiagram | undefined = sphericalDelaunay(unitVectors(sites));
	const centroid = (ring: Position[]): Position => {
		const [x, y] = ringSphericalCentroid(ring);
		// Of a cell round a pole, it is up at the pole, past the limit.
		return [x, Math.min(north, Math.max(south, y))];
	};
	for (let iteration = 0; diagram && iteration < relaxation; iteration++) {
		sphericalCells(diagram, south, north).forEach((ring, i) => {
			if (ring) sites.set(centroid(ring), i * 2);
		});
		diagram = sphericalDelaunay(unitVectors(sites));
	}
	if (!diagram) return undefined;
	const { starts, neighbours } = diagram;
	const rings = sphericalCells(diagram, south, north, curved);
	return {
		site: (i) => [sites[i * 2]!, sites[i * 2 + 1]!],
		ring: (i) => rings[i]!,
		centroid,
		neighbours: (i) => neighbours.subarray(starts[i], starts[i + 1])
	};
}

/**
 * Whether a world's regions are cells of the sphere, and its ground to be
 * counted in the region nearest along the surface.
 */
export function regionsOnSphere(world: ReadonlyWorld): boolean {
	const params = { ...regionsStep.defaultParams, ...world.pipeline.stepParams[STEP_ID] };
	return spansGlobe(world.metadata.extent) && params.diagram === 'sphere';
}

/**
 * The plane the flat diagram is built in: longitude across, Mercator latitude up,
 * both in degrees.
 *
 * A Voronoi diagram is only as good as the distances it is built from, and in
 * plain longitude and latitude a degree east is a shorter step on the ground
 * than a degree north - by half at 60 degrees, by ten times near the pole.
 * Built there, cells at high latitude come out narrow and tall on the ground,
 * and anything drawn from them, a coast in particular, grows into a comb of
 * north-south teeth. Mercator stretches latitude by exactly as much as it
 * stretches longitude at every point, so the diagram is the right shape
 * locally everywhere; its vertices are mapped back to latitude afterwards.
 */
const DEGREES = 180 / Math.PI;

function mercatorY(latitude: number): number {
	const clamped = Math.max(-89.5, Math.min(89.5, latitude));
	return DEGREES * Math.log(Math.tan(Math.PI / 4 + clamped / DEGREES / 2));
}

function latitudeOf(y: number): number {
	return DEGREES * (2 * Math.atan(Math.exp(y / DEGREES)) - Math.PI / 2);
}

function toWorkingPlane(sites: Float64Array): Float64Array {
	const out = new Float64Array(sites.length);
	for (let i = 0; i < sites.length; i += 2) {
		out[i] = sites[i]!;
		out[i + 1] = mercatorY(sites[i + 1]!);
	}
	return out;
}

function fromWorkingPlane(ring: Position[]): Position[] {
	return ring.map(([x, y]) => [x, latitudeOf(y)]);
}

/** Three copies of the generators: one world left, the originals, one right. */
function replicate(sites: Float64Array, span: number): Float64Array {
	const count = sites.length / 2;
	const out = new Float64Array(sites.length * 3);
	for (let copy = 0; copy < 3; copy++) {
		const shift = (copy - 1) * span;
		for (let i = 0; i < count; i++) {
			out[(copy * count + i) * 2] = sites[i * 2]! + shift;
			out[(copy * count + i) * 2 + 1] = sites[i * 2 + 1]!;
		}
	}
	return out;
}

/** Edges shorter than this, in degrees - a couple of hundred metres - stay straight. */
const MIN_CURVED_EDGE = 2e-3;

/**
 * A Voronoi cell with its shared borders bowed into gentle curves.
 *
 * Straight Voronoi edges read as a mesh laid over the world rather than as
 * borders on it. Each shared edge becomes a cubic curve, and the curve is a
 * function of that edge alone - its two ends, the two sites either side, and a
 * random draw keyed by the pair of regions - so both cells compute exactly
 * the same line and still meet with no gap or overlap.
 *
 * Every curve stays inside the two triangles its edge forms with the sites
 * either side, which belong wholly to those two cells: so no curve can reach
 * another border, and no cell can turn itself inside out. Edges along the edge
 * of the world have no neighbour and stay straight.
 */
function curveBorders(
	cell: Position[],
	self: number,
	delaunay: Delaunay<Float64Array>,
	regionOf: (raw: number) => RegionId | null,
	selfRegion: RegionId,
	curvature: number,
	noise: number,
	samples: number,
	seed: string
): Position[] {
	const points = delaunay.points;
	const site = (k: number): Position => [points[2 * k]!, points[2 * k + 1]!];
	const own = site(self);
	const neighbours = [...delaunay.neighbors(self)];
	const ring = cell.slice(0, -1);
	if (curvature <= 0 && noise <= 0) return ring;
	const out: Position[] = [];
	for (let k = 0; k < ring.length; k++) {
		const p = ring[k]!;
		const q = ring[(k + 1) % ring.length]!;
		out.push(p);
		const length = hypot(q[0] - p[0], q[1] - p[1]);
		// Too short to see, and too short to curve: its triangles are needles
		// whose room is set by the far sites, not by the edge, and a curve sized
		// to that would fold over itself once coordinates are rounded.
		if (length < MIN_CURVED_EDGE) continue;
		// The neighbour across this edge is the one the edge's midpoint is as
		// far from as it is from this cell's own site.
		const mid: Position = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
		const ownDistance = hypot(mid[0] - own[0], mid[1] - own[1]);
		let across = -1;
		let best = Infinity;
		for (const raw of neighbours) {
			const s = site(raw);
			const gap = Math.abs(hypot(mid[0] - s[0], mid[1] - s[1]) - ownDistance);
			if (gap < best) {
				best = gap;
				across = raw;
			}
		}
		if (across < 0 || best > 1e-6 * Math.max(1, ownDistance)) continue;
		const other = regionOf(across);
		if (!other) continue;
		const curve = borderCurve(
			p,
			q,
			selfRegion,
			own,
			other,
			site(across),
			curvature,
			noise,
			samples,
			seed
		);
		out.push(...curve);
	}
	return out;
}

/**
 * Interior points of the curve replacing the edge p-q, in p-to-q order.
 *
 * Built in an order fixed by the regions rather than by whichever cell is
 * asking - from the lower-named region's side - and then turned to match.
 */
function borderCurve(
	p: Position,
	q: Position,
	regionA: RegionId,
	siteA: Position,
	regionB: RegionId,
	siteB: Position,
	curvature: number,
	noise: number,
	pointCount: number,
	seed: string
): Position[] {
	const [first, firstSite, second, secondSite] =
		regionA < regionB ? [regionA, siteA, regionB, siteB] : [regionB, siteB, regionA, siteA];
	// Ends in a fixed order: the one for which the second site lies to the left.
	const forward =
		(q[0] - p[0]) * (secondSite[1] - firstSite[1]) -
			(q[1] - p[1]) * (secondSite[0] - firstSite[0]) >
		0;
	const [e1, e2] = forward ? [p, q] : [q, p];
	const axis = [secondSite[0] - firstSite[0], secondSite[1] - firstSite[1]];
	const axisLength = hypot(axis[0]!, axis[1]!) || 1;
	const normal: Position = [axis[0]! / axisLength, axis[1]! / axisLength];

	const random = rngFromString(`${seed}::border::${first}::${second}`);
	const control = (t: number): Position => {
		const draw = random.range(-1, 1);
		const toward = draw >= 0 ? secondSite : firstSite;
		const room = roomAt(e1, e2, toward, t);
		const offset = draw * curvature * room;
		return [
			e1[0] + (e2[0] - e1[0]) * t + normal[0] * offset,
			e1[1] + (e2[1] - e1[1]) * t + normal[1] * offset
		];
	};
	const c1 = control(1 / 3);
	const c2 = control(2 / 3);
	// A wiggle needs points to show in: a couple more per border at full noise.
	const count = pointCount + Math.ceil(4 * noise);
	// Drawn after the control points, so turning noise on leaves the curves
	// it is laid over where they were.
	const waves = [1, 2, 3].map((frequency, k) => ({
		frequency: frequency * random.range(0.8, 1.25),
		phase: random.range(0, 2 * Math.PI),
		amplitude: random.range(0.5, 1) / (k + 1)
	}));
	const samples: Position[] = [];
	for (let n = 1; n < count; n++) {
		const t = n / count;
		const u = 1 - t;
		const point: Position = [
			u * u * u * e1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * e2[0],
			u * u * u * e1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * e2[1]
		];
		samples.push(
			noise > 0 ? wiggle(point, e1, e2, normal, firstSite, secondSite, noise, waves) : point
		);
	}
	return forward ? samples : samples.reverse();
}

/**
 * A point of a border curve pushed sideways by a sum of a few sine waves.
 *
 * The waves are a function of the border alone, drawn from the same keyed
 * random stream as the curve, so both regions compute the same wiggle. They
 * fade to nothing at the ends, where the border meets others, and the total
 * offset is held inside the two triangles the edge makes with the sites
 * either side, the same room the curve itself keeps to - so a wiggling border
 * still cannot cross another.
 */
function wiggle(
	point: Position,
	e1: Position,
	e2: Position,
	normal: Position,
	firstSite: Position,
	secondSite: Position,
	noise: number,
	waves: { frequency: number; phase: number; amplitude: number }[]
): Position {
	const dx = e2[0] - e1[0];
	const dy = e2[1] - e1[1];
	const lengthSquared = dx * dx + dy * dy || 1;
	// Where along the edge the point sits, and how far off it already is.
	const s = Math.min(
		1,
		Math.max(0, ((point[0] - e1[0]) * dx + (point[1] - e1[1]) * dy) / lengthSquared)
	);
	const base: Position = [e1[0] + dx * s, e1[1] + dy * s];
	const offset = (point[0] - base[0]) * normal[0] + (point[1] - base[1]) * normal[1];
	let wave = 0;
	let total = 0;
	for (const w of waves) {
		wave += w.amplitude * Math.sin(2 * Math.PI * w.frequency * s + w.phase);
		total += w.amplitude;
	}
	wave /= total || 1;
	const towardSecond = roomAt(e1, e2, secondSite, s);
	const towardFirst = roomAt(e1, e2, firstSite, s);
	// Bounded by the border's own length as well as its room: a border a few
	// metres long next to a far site has a tall, needle-thin triangle, and a
	// wiggle sized to that would fold over itself once coordinates are rounded.
	const reach = Math.min(towardFirst, towardSecond, 0.5 * Math.sqrt(lengthSquared));
	const shifted = offset + noise * 0.5 * reach * Math.sin(Math.PI * s) * wave;
	const bounded = Math.max(-0.9 * towardFirst, Math.min(0.9 * towardSecond, shifted));
	return [base[0] + normal[0] * bounded, base[1] + normal[1] * bounded];
}

/**
 * How far a curve may bow from the edge at parameter t towards a site before
 * leaving the triangle the edge makes with it.
 */
function roomAt(e1: Position, e2: Position, apex: Position, t: number): number {
	const dx = e2[0] - e1[0];
	const dy = e2[1] - e1[1];
	const lengthSquared = dx * dx + dy * dy || 1;
	const along = ((apex[0] - e1[0]) * dx + (apex[1] - e1[1]) * dy) / lengthSquared;
	const height =
		Math.abs((apex[0] - e1[0]) * dy - (apex[1] - e1[1]) * dx) / Math.sqrt(lengthSquared);
	const fromStart = along > 0 ? (height * t) / along : Infinity;
	const fromEnd = along < 1 ? (height * (1 - t)) / (1 - along) : Infinity;
	return Math.min(fromStart, fromEnd);
}
