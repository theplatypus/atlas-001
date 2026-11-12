import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_COASTLINE,
	ARTIFACT_LAND_MASK,
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	GRAPH_COASTLINE,
	arcDistance
} from '../../model/types.js';
import { ringSphericalArea } from '../../geometry/geometry.js';
import type { Position } from '../../geometry/geometry.js';
import { gridGeometry } from '../gridGeometry.js';
import { traceAreas } from '../vector/contour.js';

const STEP_ID = 'coastline';
export const COASTLINE_GEOMETRY_PREFIX = 'coastline/';

export interface CoastlineParams extends Record<string, unknown> {
	/** How far the outline may move to drop a vertex, in grid cells. */
	simplify: number;
}

export interface LandmassAttributes {
	/** The land, as a polygon with its lakes cut out. */
	geometryId: string;
	/** Its shoreline, without the stretches closed along the edge of the world. */
	shoreGeometryId: string;
	/** Surface area on the sphere, in square degrees of arc. */
	area: number;
	/** Shoreline length, in degrees of arc. */
	shoreLength: number;
	lakes: number;
	vertices: number;
}

/**
 * How far from zero a cell's value is pushed when it has to be made to agree
 * with the mask. Tiny against the potential's range, so it never visibly moves
 * a natural shore; there only so every cell's side is unambiguous.
 */
const AGREEMENT_MARGIN = 1e-6;

/**
 * Coastline: the land as vector polygons, with its shoreline.
 *
 * Derived, never canonical - the land mask remains the world, and this is
 * redrawn whenever it changes. What it adds is precision the raster cannot
 * show. The mask is a threshold of a smooth field, and that field is traced
 * here rather than the mask itself: the shore is placed where the field
 * actually crosses sea level between two cells, so it comes out as a curve
 * instead of a staircase round blocks of the mask.
 *
 * Traced from the height field, as a first version did, the coast was faceted:
 * the terrain near the shore is built from a distance to the mask's blocks, so
 * it carries their shape. The field the mask was cut from does not.
 *
 * The field's sign is forced to agree with the mask cell for cell. Natural
 * coast is untouched by that, since the mask was made from the same field, but
 * a region the user has forced to land or sea keeps the shape they painted -
 * and every other stage reads the mask, so the coast must agree with it
 * exactly.
 *
 * Landmasses become graph nodes, ready for the human world to name and settle.
 * A landmass that crosses the antimeridian is split there, as GeoJSON asks, and
 * the pieces are joined by a `seam` edge so it is still one place.
 */
export const coastlineStep: GenerationStep<CoastlineParams> = {
	id: STEP_ID,
	label: 'Coastline',
	description:
		'Traces the land as vector polygons and its shoreline, between the cells of the mask.',
	inputs: [ARTIFACT_LAND_MASK],
	outputs: [ARTIFACT_COASTLINE],

	defaultParams: { simplify: 0.25 },

	paramSpecs: [
		{
			key: 'simplify',
			label: 'Simplify (cells)',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05,
			help: 'How far the outline may move to drop a vertex, in grid cells. 0 keeps every crossing.'
		}
	],

	run(world, params): WorldPatch {
		const landMask = world.fields.get(FIELD_LAND_MASK);
		const removeAll: GeometryPatch = {
			kind: 'removeGeometryPrefix',
			prefix: COASTLINE_GEOMETRY_PREFIX
		};
		if (!landMask) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_COASTLINE }],
				geometryChanges: [removeAll],
				counts: { landmasses: 0 }
			};
		}

		// A world saved before the potential was kept has only the mask; its
		// coast is traced between cell centres, which is correct if blockier.
		const extent = world.metadata.extent;
		const { width, height: rows } = landMask;
		const potential = world.fields.get(FIELD_LAND_POTENTIAL);
		const usable = potential && potential.width === width && potential.height === rows;
		const signed = new Float32Array(width * rows);
		for (let i = 0; i < signed.length; i++) {
			const value = usable ? potential.data[i]! : landMask.data[i]! - 0.5;
			signed[i] =
				landMask.data[i]! >= 0.5
					? Math.max(value, AGREEMENT_MARGIN)
					: Math.min(value, -AGREEMENT_MARGIN);
		}

		const cellSize = Math.max(
			(extent.maxX - extent.minX) / width,
			(extent.maxY - extent.minY) / rows
		);
		const polygons = traceAreas(
			{
				values: signed,
				width,
				height: rows,
				extent,
				wrapX: gridGeometry(extent, width, rows).wrapX
			},
			0,
			Math.max(0, params.simplify) * cellSize
		);

		const graph = new Graph({ type: 'undirected' });
		const geometryChanges: GeometryPatch[] = [removeAll];
		const taken = new Set<string>();
		const seamLatitudes = new Map<string, { west: Set<number>; east: Set<number> }>();
		let lakes = 0;
		let vertices = 0;

		for (const polygon of polygons) {
			// Named after the cell holding its southernmost point, which moves
			// only if that stretch of coast does.
			const col = Math.floor(
				((polygon.anchor[0] - extent.minX) / (extent.maxX - extent.minX)) * width
			);
			const row = Math.floor(
				((polygon.anchor[1] - extent.minY) / (extent.maxY - extent.minY)) * rows
			);
			let id = `lm_r${Math.min(row, rows - 1)}c${Math.min(col, width - 1)}`;
			for (let n = 2; taken.has(id); n++) id = `lm_r${row}c${col}_${n}`;
			taken.add(id);

			const geometryId = `${COASTLINE_GEOMETRY_PREFIX}land/${id}`;
			const shoreGeometryId = `${COASTLINE_GEOMETRY_PREFIX}shore/${id}`;
			geometryChanges.push(
				{
					kind: 'setGeometry',
					geometryId,
					geometry: { type: 'Polygon', coordinates: polygon.rings }
				},
				{
					kind: 'setGeometry',
					geometryId: shoreGeometryId,
					geometry: { type: 'MultiLineString', coordinates: polygon.shores }
				}
			);

			const [outer, ...holes] = polygon.rings;
			const area =
				ringSphericalArea(outer!) - holes.reduce((sum, hole) => sum + ringSphericalArea(hole), 0);
			const attributes: LandmassAttributes = {
				geometryId,
				shoreGeometryId,
				area,
				shoreLength: polygon.shores.reduce((sum, line) => sum + lineLength(line), 0),
				lakes: holes.length,
				vertices: polygon.rings.reduce((n, ring) => n + ring.length, 0)
			};
			graph.addNode(id, attributes);
			lakes += holes.length;
			vertices += attributes.vertices;

			seamLatitudes.set(id, {
				west: new Set(outer!.filter(([x]) => x === extent.minX).map(([, y]) => y)),
				east: new Set(outer!.filter(([x]) => x === extent.maxX).map(([, y]) => y))
			});
		}

		// Pieces of one landmass meet at the seam at exactly the same latitudes,
		// because both sides are traced from the same values there.
		const pieces = [...seamLatitudes];
		for (const [westId, { west }] of pieces) {
			if (west.size === 0) continue;
			for (const [eastId, { east }] of pieces) {
				if (eastId === westId || graph.hasEdge(westId, eastId)) continue;
				if ([...west].some((y) => east.has(y))) {
					graph.addEdgeWithKey(`${westId}__${eastId}`, westId, eastId, { kind: 'seam' });
				}
			}
		}

		const count = graph.order;
		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_COASTLINE, graph: graph.export() }],
			geometryChanges,
			counts: { landmasses: count, lakes, vertices },
			notes: [
				`${count} landmass${count === 1 ? '' : 'es'}, ${lakes} lake${lakes === 1 ? '' : 's'}, ${vertices} vertices`
			]
		};
	}
};

function lineLength(line: Position[]): number {
	let length = 0;
	for (let i = 1; i < line.length; i++) {
		length += arcDistance(line[i - 1]![0], line[i - 1]![1], line[i]![0], line[i]![1]);
	}
	return length;
}
