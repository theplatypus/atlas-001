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

const STEP_ID = 'regions';

export interface RegionParams extends Record<string, unknown> {
	/** Lloyd relaxation iterations applied to the generating points. */
	relaxation: number;
	/** Clip the diagram to the world extent shrunk by this margin. */
	clipMargin: number;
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
	/** Set by the height stage. */
	elevation?: { min: number; mean: number; max: number };
	/** Set by the climate stage. */
	temperatureMean?: number;
	moistureMean?: number;
	/** Set by the biome stage. */
	biome?: string;
}

export interface RegionEdgeAttributes {
	/** Great-circle distance between the two region centroids, in degrees of arc. */
	length: number;
}

/**
 * Phase 2 — Voronoi regions.
 *
 * Produces the `regions` graph (one node per Voronoi cell, one edge per pair of
 * cells sharing a boundary) plus one polygon geometry per region.
 *
 * Adjacency comes from the Delaunay triangulation rather than from comparing
 * clipped polygon vertices: it is symmetric by construction and free of
 * floating-point tie-breaking. The two definitions differ only for cells whose
 * shared Voronoi edge falls entirely outside the clip box.
 */
export const regionsStep: GenerationStep<RegionParams> = {
	id: STEP_ID,
	label: 'Voronoi regions',
	description: 'Builds Voronoi cells and the region adjacency graph from the control points.',
	inputs: [ARTIFACT_CONTROL_POINTS],
	outputs: [ARTIFACT_REGIONS],

	defaultParams: { relaxation: 0, clipMargin: 0 },

	paramSpecs: [
		{
			key: 'relaxation',
			label: 'Lloyd relaxation',
			kind: 'number',
			min: 0,
			max: 8,
			step: 1,
			help: 'Iterations of centroidal relaxation; higher values give more even cells.'
		},
		{ key: 'clipMargin', label: 'Clip margin', kind: 'number', min: 0, max: 5, step: 0.1 }
	],

	run(world, params): WorldPatch {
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

		/**
		 * On a planet the diagram has to join up across the antimeridian. Copies
		 * of every generator are placed one world to the left and one to the
		 * right, so a cell at the edge is bounded by its true neighbour rather
		 * than by the edge of the map. Only the middle copy is kept; the clip box
		 * is widened so the copies have room to form.
		 */
		const build = (sites: Float64Array) => {
			const source = wraps ? replicate(sites, span) : sites;
			const delaunay = new Delaunay(source);
			const bounds: [number, number, number, number] = wraps
				? [e.minX - span, e.minY + m, e.maxX + span, e.maxY - m]
				: [e.minX + m, e.minY + m, e.maxX - m, e.maxY - m];
			return { delaunay, voronoi: delaunay.voronoi(bounds) };
		};
		// Index of the primary (middle) copy of point i.
		const primary = (i: number): number => (wraps ? count + i : i);

		let { delaunay, voronoi } = build(coords);

		for (let iteration = 0; iteration < Math.floor(params.relaxation); iteration++) {
			for (let i = 0; i < count; i++) {
				const cell = voronoi.cellPolygon(primary(i));
				if (!cell) continue;
				const [cx, cy] = ringCentroid(cell as Position[]);
				coords[i * 2] = wraps ? wrapLongitude(cx, e) : cx;
				coords[i * 2 + 1] = cy;
			}
			({ delaunay, voronoi } = build(coords));
		}

		const graph = new Graph({ type: 'undirected' });
		const geometryChanges: GeometryPatch[] = [
			{ kind: 'removeGeometryPrefix', prefix: REGION_GEOMETRY_PREFIX }
		];
		const regionIds: (RegionId | null)[] = [];
		const centroids: Position[] = [];

		pointIds.forEach((cpId, i) => {
			const cell = voronoi.cellPolygon(primary(i));
			if (!cell || cell.length < 4) {
				regionIds.push(null);
				centroids.push([0, 0]);
				return;
			}
			const ring = closeRing(cell.map((p) => [p[0], p[1]] as Position));
			const regionId = regionIdForControlPoint(cpId);
			const geometryId = regionGeometryId(regionId);
			const polygon = { type: 'Polygon' as const, coordinates: [ring] };
			const centroid = ringCentroid(ring);

			geometryChanges.push({ kind: 'setGeometry', geometryId, geometry: polygon });
			const attributes: RegionAttributes = {
				sourceControlPointId: cpId,
				geometryId,
				// Rings stay continuous across the antimeridian, so the centroid can
				// land outside the extent; bring just that back into range.
				centroid: wraps ? [wrapLongitude(centroid[0], e), centroid[1]] : centroid,
				site: [coords[i * 2]!, coords[i * 2 + 1]!],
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
			// Neighbours are found over the replicated point set, so fold each one
			// back onto the generator it is a copy of.
			for (const raw of delaunay.neighbors(primary(i))) {
				const j = wraps ? raw % count : raw;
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
