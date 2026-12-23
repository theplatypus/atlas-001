import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_FLOW_ACCUMULATION,
	ARTIFACT_FLOW_DIRECTION,
	ARTIFACT_HEIGHT,
	ARTIFACT_MOISTURE,
	ARTIFACT_TEMPERATURE,
	ARTIFACT_WATER,
	FIELD_DISCHARGE,
	FIELD_EVAPORATION,
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_DIFFUSE,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	FIELD_LAKES,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	GRAPH_LAKES
} from '../../model/types.js';
import type { WorldExtent } from '../../model/types.js';
import { quantize } from '../../geometry/simplify.js';
import { gridGeometry } from '../gridGeometry.js';
import { resampleBilinear } from '../resample.js';
import { traceAreas } from '../vector/contour.js';
import { gaussianBlur } from '../vector/smooth.js';
import { computeWater } from '../water/computeWater.js';
import type { LakeKind, WaterParams } from '../water/computeWater.js';
import { potentialEvaporation } from '../climate/evaporation.js';
import { landFromElevation } from '../land.js';

const STEP_ID = 'water';
export const LAKE_GEOMETRY_PREFIX = 'lakes/';

/** How far a lake's outline is rounded, in grid cells. */
const LAKE_SMOOTHING = 0.6;
/** Where the rounded outline is drawn: a little under half, so a lake of three cells still shows. */
const LAKE_OUTLINE = 0.4;

export type WaterStepParams = WaterParams & Record<string, unknown>;

export interface LakeAttributes {
	kind: LakeKind;
	/** The lake's number in the lake field, which stores it plus one. */
	index: number;
	/** Surface elevation, and the deepest point below it, in metres. */
	level: number;
	depth: number;
	cells: number;
	/** Surface area in square degrees, corrected for latitude. */
	area: number;
	/** Water reaching the lake and leaving it, in cells of reference runoff. */
	inflow: number;
	outflow: number;
	/** Where the lake drains, as [x, y]; for a closed lake, its lowest cell. */
	x: number;
	y: number;
	geometryId: string;
}

/**
 * Phase 7b - water balance.
 *
 * Between flow routing, which only knows the shape of the ground, and the
 * rivers: decides how much water the climate puts into each cell, how much
 * dry ground takes back, and where it pools. Its discharge is what the river
 * stage thresholds, and its lakes are where rivers end or pass through.
 */
export const waterStep: GenerationStep<WaterStepParams> = {
	id: STEP_ID,
	label: 'Lakes & discharge',
	description: 'Runoff from the climate, losses to dry ground, and lakes in the basins.',
	inputs: [
		ARTIFACT_FLOW_DIRECTION,
		ARTIFACT_FLOW_ACCUMULATION,
		ARTIFACT_HEIGHT,
		ARTIFACT_TEMPERATURE,
		ARTIFACT_MOISTURE
	],
	outputs: [ARTIFACT_WATER],
	contents: {
		[ARTIFACT_WATER]: {
			fields: [FIELD_DISCHARGE, FIELD_LAKES],
			graphs: [GRAPH_LAKES],
			geometryPrefixes: [LAKE_GEOMETRY_PREFIX]
		}
	},

	defaultParams: { climateInfluence: 1, channelLoss: 0.4, sillErosion: 40 },

	paramSpecs: [
		{
			key: 'climateInfluence',
			label: 'Climate influence',
			summary: 'How much rainfall and heat decide where water runs and evaporates.',
			kind: 'number',
			min: 0,
			max: 1,
			step: 0.05
		},
		{
			key: 'channelLoss',
			label: 'Channel loss',
			summary: 'How fast rivers lose water to dry ground; higher dries more rivers.',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05
		},
		{
			key: 'sillErosion',
			label: 'Sill erosion',
			summary: "How deep overflow cuts a basin's rim; lower keeps more and larger lakes.",
			unit: 'm',
			kind: 'number',
			min: 0,
			max: 300,
			step: 5
		}
	],

	run(world, params): WorldPatch {
		const direction = world.fields.get(FIELD_FLOW_DIRECTION);
		const filled = world.fields.get(FIELD_FILLED_HEIGHT);
		const elevation = world.fields.get(FIELD_HEIGHT);
		const temperature = world.fields.get(FIELD_TEMPERATURE);
		const moisture = world.fields.get(FIELD_MOISTURE);
		const evaporation = world.fields.get(FIELD_EVAPORATION);
		const removeAll: GeometryPatch = { kind: 'removeGeometryPrefix', prefix: LAKE_GEOMETRY_PREFIX };
		if (!direction || !filled || !elevation || !temperature || !moisture) {
			return {
				fieldChanges: [
					{ kind: 'removeField', fieldId: FIELD_DISCHARGE },
					{ kind: 'removeField', fieldId: FIELD_LAKES }
				],
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_LAKES }],
				geometryChanges: [removeAll],
				counts: { lakes: 0 }
			};
		}

		const { width, height } = direction;
		const extent = world.metadata.extent;
		const geometry = gridGeometry(extent, width, height);
		const { wrapX } = geometry;
		const spread = world.fields.get(FIELD_FLOW_DIFFUSE);
		const onGrid = (field: { data: Float32Array | Float64Array; width: number; height: number }) =>
			resampleBilinear(field.data as Float32Array, field.width, field.height, width, height);
		const output = computeWater({
			width,
			height,
			wrapX,
			direction: direction.data as Float32Array,
			...(spread ? { diffuse: { spread: spread.data as Float32Array, geometry } } : {}),
			elevation: elevation.data as Float32Array,
			filled: filled.data as Float32Array,
			landMask: landFromElevation(world, width, height),
			precipitation: onGrid(moisture),
			evaporation: evaporationOf(
				onGrid(temperature),
				evaporation ? onGrid(evaporation) : undefined
			),
			params
		});

		const cellX = (extent.maxX - extent.minX) / width;
		const cellY = (extent.maxY - extent.minY) / height;
		const graph = new Graph({ type: 'undirected' });
		const geometryChanges: GeometryPatch[] = [removeAll];
		const lakeField = new Float32Array(width * height);
		const members: number[][] = output.lakes.map(() => []);
		for (let i = 0; i < output.lake.length; i++) {
			const id = output.lake[i]!;
			if (id < 0) continue;
			members[id]!.push(i);
			lakeField[i] = id + 1;
		}
		const tally: Record<LakeKind, number> = { fresh: 0, saline: 0, playa: 0 };
		output.lakes.forEach((lake, index) => {
			const cells = members[index]!;
			const exitRow = (lake.exit / width) | 0;
			const lakeId = `lk_r${exitRow}c${lake.exit % width}`;
			const geometryId = `${LAKE_GEOMETRY_PREFIX}${lakeId}`;
			const polygons = outline(cells, width, height, extent, wrapX);
			if (polygons.length === 0) return;
			geometryChanges.push({
				kind: 'setGeometry',
				geometryId,
				geometry: { type: 'MultiPolygon', coordinates: polygons }
			});
			let area = 0;
			for (const i of cells) {
				const latitude = extent.minY + (((i / width) | 0) + 0.5) * cellY;
				area += cellX * cellY * Math.cos((latitude * Math.PI) / 180);
			}
			// A lake that drains is placed at its outlet; a closed one at its
			// deepest cell, which is where its rivers end up.
			const anchor = lake.outflow > 0 ? lake.exit : cells[0]!;
			const attributes: LakeAttributes = {
				kind: lake.kind,
				index,
				level: lake.level,
				depth: lake.depth,
				cells: lake.cells,
				area,
				inflow: lake.inflow,
				outflow: lake.outflow,
				x: extent.minX + ((anchor % width) + 0.5) * cellX,
				y: extent.minY + (((anchor / width) | 0) + 0.5) * cellY,
				geometryId
			};
			graph.addNode(lakeId, attributes);
			tally[lake.kind] += 1;
		});

		return {
			fieldChanges: [
				{
					kind: 'setField',
					fieldId: FIELD_DISCHARGE,
					width,
					height,
					extent,
					data: output.discharge
				},
				{ kind: 'setField', fieldId: FIELD_LAKES, width, height, extent, data: lakeField }
			],
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_LAKES, graph: graph.export() }],
			geometryChanges,
			counts: { lakes: graph.order, ...tally },
			notes: [`balanced in ${output.computeMs} ms`]
		};
	}
};

/**
 * The potential evaporation to balance the water with, at full precision.
 *
 * The field holds 32 bits a value. That is enough for the seasonal model,
 * which it is the only record of, but the "Mean temperature" one was worked
 * out here at 64 before the field existed, and rounding it moves the last
 * bits of every river of a world saved then. So where the field holds that
 * model's value, it is worked out again; and where a world has no field yet,
 * that model is the one it was made with.
 */
function evaporationOf(temperature: Float32Array, field?: Float32Array): Float64Array {
	const out = new Float64Array(temperature.length);
	for (let i = 0; i < out.length; i++) {
		const mean = potentialEvaporation(temperature[i]!);
		out[i] = field && field[i] !== Math.fround(mean) ? field[i]! : mean;
	}
	return out;
}

/**
 * A lake's cells as smooth polygons, traced over just the window around them.
 * A lake running across the antimeridian on a planet keeps the whole width,
 * so its outline is not cut at the seam.
 */
function outline(
	cells: number[],
	width: number,
	height: number,
	extent: WorldExtent,
	wrapX: boolean
): [number, number][][][] {
	const margin = 3;
	let top = height;
	let bottom = -1;
	let left = width;
	let right = -1;
	for (const i of cells) {
		const r = (i / width) | 0;
		const c = i % width;
		if (r < top) top = r;
		if (r > bottom) bottom = r;
		if (c < left) left = c;
		if (c > right) right = c;
	}
	const wraps = wrapX && right - left > width / 2;
	const r0 = Math.max(0, top - margin);
	const r1 = Math.min(height - 1, bottom + margin);
	const c0 = wraps ? 0 : Math.max(0, left - margin);
	const c1 = wraps ? width - 1 : Math.min(width - 1, right + margin);
	const w = c1 - c0 + 1;
	const h = r1 - r0 + 1;
	const mask = new Float32Array(w * h);
	for (const i of cells) mask[(((i / width) | 0) - r0) * w + ((i % width) - c0)] = 1;
	const smooth = gaussianBlur(mask, w, h, LAKE_SMOOTHING, wraps);
	const cellX = (extent.maxX - extent.minX) / width;
	const cellY = (extent.maxY - extent.minY) / height;
	const polygons = traceAreas(
		{
			values: smooth,
			width: w,
			height: h,
			extent: {
				minX: extent.minX + c0 * cellX,
				maxX: extent.minX + (c1 + 1) * cellX,
				minY: extent.minY + r0 * cellY,
				maxY: extent.minY + (r1 + 1) * cellY
			},
			wrapX: wraps
		},
		LAKE_OUTLINE,
		0.1 * Math.max(cellX, cellY)
	);
	return polygons.map((polygon) => polygon.rings.map(quantize)) as [number, number][][][];
}
