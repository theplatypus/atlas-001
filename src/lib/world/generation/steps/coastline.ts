import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_COASTLINE,
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	FIELD_LAND_MASK,
	GRAPH_COASTLINE,
	arcDistance
} from '../../model/types.js';
import { ringSphericalArea } from '../../geometry/geometry.js';
import type { Position } from '../../geometry/geometry.js';
import { quantize } from '../../geometry/simplify.js';
import type { ScalarField } from '../../fields/scalarField.js';
import { cellName } from '../../fields/grid.js';
import type { FieldGrid } from '../../fields/grid.js';
import { LonLatGrid } from '../../fields/lonLatGrid.js';
import { traceAreasOn } from '../vector/traceOn.js';
import { signedLand } from '../land.js';

const STEP_ID = 'coastline';
export const COASTLINE_GEOMETRY_PREFIX = 'coastline/';

export interface CoastlineParams extends Record<string, unknown> {
	/** How far the outline may move to drop a vertex, in grid cells. */
	simplify: number;
}

/** A body of land or water: what the coastline separates. */
export interface CoastlineNodeAttributes {
	kind: 'land' | 'water';
	/** The body, as a polygon with whatever it encloses cut out. */
	geometryId: string;
	/**
	 * Land only: its shoreline, without the stretches closed along the edge of
	 * the world. Water's shore is the same line, so it is not stored twice.
	 */
	shoreGeometryId?: string;
	/** Surface area on the sphere, in square degrees of arc. */
	area: number;
	/** Shoreline length, in degrees of arc; 0 for water. */
	shoreLength: number;
	/** What is cut out of it: lakes in land, islands in water. */
	holes: number;
	vertices: number;
}

/**
 * How far from zero a cell's value is pushed when it has to be made to agree
 * with the mask. Tiny against the potential's range, so it never visibly moves
 * a natural shore; there only so every cell's side is unambiguous.
 */
export const AGREEMENT_MARGIN = 1e-6;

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
 * On a raster, a landmass that crosses the antimeridian is split there, as
 * GeoJSON asks, and the pieces are joined by a `seam` edge so it is still one
 * place. On a cube-sphere it is one polygon, its longitudes running on.
 */
export const coastlineStep: GenerationStep<CoastlineParams> = {
	id: STEP_ID,
	label: 'Coastline',
	description:
		'Traces the land as vector polygons and its shoreline, between the cells of the mask.',
	// The coast is traced on the land mask's grid, around the ground above the
	// sea: the elevation decides which side of it a cell is on.
	inputs: [ARTIFACT_LAND_MASK, ARTIFACT_HEIGHT],
	outputs: [ARTIFACT_COASTLINE],
	contents: {
		[ARTIFACT_COASTLINE]: {
			graphs: [GRAPH_COASTLINE],
			geometryPrefixes: [COASTLINE_GEOMETRY_PREFIX]
		}
	},

	defaultParams: { simplify: 0.25 },

	paramSpecs: [
		{
			key: 'simplify',
			label: 'Coast simplification',
			summary: 'How far the coast may move to drop a vertex; 0 keeps every crossing.',
			unit: 'cells',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05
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

		const extent = world.metadata.extent;
		const { grid } = landMask;
		const signed = signedLand(world);
		const tolerance = Math.max(0, params.simplify) * grid.cellSize;
		// Water is traced from the same values with the sign turned over, which
		// puts every crossing in exactly the same place: the two sets of polygons
		// meet along the coast with no gap and no overlap, so either can be drawn
		// over the other and the shore stays where it is.
		const negated = signed.map((value) => -value);
		const bodies = [
			{
				kind: 'land' as const,
				prefix: 'lm',
				polygons: traceAreasOn(grid, signed, 0, tolerance)
			},
			{
				kind: 'water' as const,
				prefix: 'wb',
				polygons: traceAreasOn(grid, negated, 0, tolerance)
			}
		];

		const graph = new Graph({ type: 'undirected' });
		const geometryChanges: GeometryPatch[] = [removeAll];
		const taken = new Set<string>();
		const seamLatitudes = new Map<string, { kind: string; west: Set<number>; east: Set<number> }>();
		let lakes = 0;
		let vertices = 0;

		for (const { kind, prefix, polygons } of bodies) {
			for (const polygon of polygons) {
				// Named after the cell holding its southernmost point, which moves
				// only if that stretch of coast does. A point on the world's far
				// edge lies past the last cell, and a second name there says so.
				const [name, again] = anchorNames(grid, polygon.anchor);
				let id = `${prefix}_${name}`;
				for (let n = 2; taken.has(id); n++) id = `${prefix}_${again}_${n}`;
				taken.add(id);

				const geometryId = `${COASTLINE_GEOMETRY_PREFIX}${kind}/${id}`;
				geometryChanges.push({
					kind: 'setGeometry',
					geometryId,
					geometry: { type: 'Polygon', coordinates: polygon.rings.map(quantize) }
				});
				const [outer, ...holes] = polygon.rings;
				const attributes: CoastlineNodeAttributes = {
					kind,
					geometryId,
					area:
						ringSphericalArea(outer!) -
						holes.reduce((sum, hole) => sum + ringSphericalArea(hole), 0),
					shoreLength: 0,
					holes: holes.length,
					vertices: polygon.rings.reduce((n, ring) => n + ring.length, 0)
				};
				if (kind === 'land') {
					attributes.shoreGeometryId = `${COASTLINE_GEOMETRY_PREFIX}shore/${id}`;
					attributes.shoreLength = polygon.shores.reduce((sum, line) => sum + lineLength(line), 0);
					geometryChanges.push({
						kind: 'setGeometry',
						geometryId: attributes.shoreGeometryId,
						geometry: { type: 'MultiLineString', coordinates: polygon.shores.map(quantize) }
					});
					lakes += holes.length;
				}
				graph.addNode(id, attributes);
				vertices += attributes.vertices;

				if (!(grid instanceof LonLatGrid)) continue;
				seamLatitudes.set(id, {
					kind,
					west: new Set(outer!.filter(([x]) => x === extent.minX).map(([, y]) => y)),
					east: new Set(outer!.filter(([x]) => x === extent.maxX).map(([, y]) => y))
				});
			}
		}

		// Pieces of one body meet at the seam at exactly the same latitudes,
		// because both sides are traced from the same values there. Only like
		// with like: a land piece and the sea beside it share those latitudes
		// too, since the coast crosses the seam between them.
		const pieces = [...seamLatitudes];
		for (const [westId, { kind, west }] of pieces) {
			if (west.size === 0) continue;
			for (const [eastId, other] of pieces) {
				if (eastId === westId || other.kind !== kind || graph.hasEdge(westId, eastId)) continue;
				if ([...west].some((y) => other.east.has(y))) {
					graph.addEdgeWithKey(`${westId}__${eastId}`, westId, eastId, { kind: 'seam' });
				}
			}
		}

		const count = graph.filterNodes((_id, a) => a.kind === 'land').length;
		const waters = graph.order - count;
		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_COASTLINE, graph: graph.export() }],
			geometryChanges,
			counts: { landmasses: count, waterBodies: waters, lakes, vertices },
			notes: [
				`${count} landmass${count === 1 ? '' : 'es'}, ${lakes} lake${lakes === 1 ? '' : 's'}, ${vertices} vertices`
			]
		};
	}
};

/** What a body is named after its anchor, and what it is if that name is taken. */
function anchorNames(grid: FieldGrid, [x, y]: Position): [string, string] {
	if (!(grid instanceof LonLatGrid)) {
		const name = cellName(grid, grid.cellAt(x, y));
		return [name, name];
	}
	const { extent, columns, rows } = grid;
	const col = Math.floor(((x - extent.minX) / (extent.maxX - extent.minX)) * columns);
	const row = Math.floor(((y - extent.minY) / (extent.maxY - extent.minY)) * rows);
	return [`r${Math.min(row, rows - 1)}c${Math.min(col, columns - 1)}`, `r${row}c${col}`];
}

/**
 * The field the coast is traced from: positive on land, negative at sea, its
 * sign the mask's in every cell, its zero where the land potential crosses
 * sea level.
 *
 * Exported because anything that must meet the coast exactly - biome fills,
 * sea ice - has to be cut along this same field, or it will miss the coast by
 * the width of the disagreement.
 *
 * A world saved before the potential was kept has only the mask; its coast is
 * traced between cell centres instead, which is correct if blockier.
 */
export function signedLandField(landMask: ScalarField, potential?: ScalarField): Float32Array {
	const usable =
		potential && potential.width === landMask.width && potential.height === landMask.height;
	const signed = new Float32Array(landMask.data.length);
	for (let i = 0; i < signed.length; i++) {
		const value = usable ? potential.data[i]! : landMask.data[i]! - 0.5;
		signed[i] =
			landMask.data[i]! >= 0.5
				? Math.max(value, AGREEMENT_MARGIN)
				: Math.min(value, -AGREEMENT_MARGIN);
	}
	return signed;
}

function lineLength(line: Position[]): number {
	let length = 0;
	for (let i = 1; i < line.length; i++) {
		length += arcDistance(line[i - 1]![0], line[i - 1]![1], line[i]![0], line[i]![1]);
	}
	return length;
}
