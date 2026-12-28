import Graph from 'graphology';
import { cellName } from '../../fields/grid.js';
import type { FieldGrid } from '../../fields/grid.js';
import type { Position } from '../../geometry/geometry.js';
import { CubeSphereGrid } from '../../fields/cubeSphere.js';
import { KM_PER_DEGREE, LonLatGrid } from '../../fields/lonLatGrid.js';
import type { ScalarField } from '../../fields/scalarField.js';
import type { GenerationStep } from '../../pipeline/step.js';
import { setField } from '../../pipeline/patch.js';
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
import { quantize } from '../../geometry/simplify.js';
import { resampleBilinear } from '../resample.js';
import { traceAreas } from '../vector/contour.js';
import type { TracedPolygon } from '../vector/contour.js';
import { traceAreasOnSphere } from '../vector/meshContour.js';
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
		const { grid } = direction;
		const spread = world.fields.get(FIELD_FLOW_DIFFUSE);
		const onGrid = (field: ScalarField) =>
			resampleBilinear(field.data as Float32Array, field.grid, grid);
		const output = computeWater({
			grid: grid.spec,
			direction: direction.data as Float32Array,
			...(spread ? { diffuse: spread.data as Float32Array } : {}),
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

		const place: Position = [0, 0];
		const centre = (i: number): Position =>
			grid instanceof LonLatGrid ? grid.lonLatByCells(i, place) : grid.lonLatOf(i, place);
		const outline = outliner(grid);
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
			const lakeId = `lk_${cellName(grid, lake.key)}`;
			const geometryId = `${LAKE_GEOMETRY_PREFIX}${lakeId}`;
			const polygons = outline(cells);
			if (polygons.length === 0) return;
			geometryChanges.push({
				kind: 'setGeometry',
				geometryId,
				geometry: { type: 'MultiPolygon', coordinates: polygons }
			});
			let area = 0;
			for (const i of cells) {
				if (grid instanceof LonLatGrid) {
					const latitude = centre(i)[1];
					area += grid.columnDegrees * grid.cellHeight * Math.cos((latitude * Math.PI) / 180);
				} else area += grid.areaKm2(i) / KM_PER_DEGREE ** 2;
			}
			// A lake that drains is placed at its outlet; a closed one at its
			// deepest cell, which is where its rivers end up.
			const anchor = lake.outflow > 0 ? lake.key : cells[0]!;
			const [x, y] = centre(anchor);
			const attributes: LakeAttributes = {
				kind: lake.kind,
				index,
				level: lake.level,
				depth: lake.depth,
				cells: lake.cells,
				area,
				inflow: lake.inflow,
				outflow: lake.outflow,
				x,
				y,
				geometryId
			};
			graph.addNode(lakeId, attributes);
			tally[lake.kind] += 1;
		});

		return {
			fieldChanges: [
				setField(FIELD_DISCHARGE, grid, extent, output.discharge),
				setField(FIELD_LAKES, grid, extent, lakeField)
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

type Outline = [number, number][][][];

const stored = (polygons: TracedPolygon[]): Outline =>
	polygons.map((polygon) => polygon.rings.map(quantize)) as Outline;

/** Draws the cells of a lake as smooth polygons. */
function outliner(grid: FieldGrid): (cells: number[]) => Outline {
	if (grid instanceof LonLatGrid) return (cells) => outlineInWindow(cells, grid);
	if (grid instanceof CubeSphereGrid) return outlinerOnCube(grid);
	throw new Error(`No way to outline lakes on a "${grid.spec.kind}" grid`);
}

/**
 * On a cube-sphere there is no window to blur: a lake may lie on two or three
 * faces. The cells near it are weighed one by one instead, by how far from
 * each other they lie on the ground, and its outline is traced on the mesh.
 */
function outlinerOnCube(grid: CubeSphereGrid): (cells: number[]) => Outline {
	const values = new Float32Array(grid.cellCount);
	const wet = new Uint8Array(grid.cellCount);
	const at = grid.directions();
	/** Two cells further out than the lake, the outermost dry: the outline closes inside them. */
	const reach = Math.ceil(3 * LAKE_SMOOTHING);
	/** The last search that found each cell. */
	const foundBy = new Int32Array(grid.cellCount);
	let search = 0;
	const { offsets } = grid;
	const around = (cells: readonly number[], steps: number): number[] => {
		search++;
		const found = cells.slice();
		for (const i of found) foundBy[i] = search;
		let from = 0;
		for (let k = 0; k < steps; k++) {
			const to = found.length;
			for (; from < to; from++) {
				const i = found[from]!;
				const edge = grid.onEdge(i);
				for (let d = 1; d <= 8; d++) {
					const j = edge ? grid.edgeNeighbour(i, d) : i + offsets[d]!;
					if (j < 0 || foundBy[j] === search) continue;
					foundBy[j] = search;
					found.push(j);
				}
			}
		}
		return found;
	};
	return (cells) => {
		for (const i of cells) wet[i] = 1;
		const touched = around(cells, reach + 1);
		for (const i of touched) {
			// The cells here are this wide, in radians.
			const cell = Math.sqrt(grid.areaKm2(i)) / KM_PER_DEGREE / (180 / Math.PI);
			const spread = 2 * (LAKE_SMOOTHING * cell) ** 2;
			let sum = 0;
			let total = 0;
			for (const j of around([i], reach)) {
				const dx = at[3 * j]! - at[3 * i]!;
				const dy = at[3 * j + 1]! - at[3 * i + 1]!;
				const dz = at[3 * j + 2]! - at[3 * i + 2]!;
				const weight = Math.exp(-(dx * dx + dy * dy + dz * dz) / spread);
				total += weight;
				if (wet[j]) sum += weight;
			}
			values[i] = sum / total;
		}
		const touchedCells = touched.slice().sort((a, b) => a - b);
		const polygons = traceAreasOnSphere(
			grid,
			values,
			LAKE_OUTLINE,
			0.1 * grid.cellSize,
			touchedCells
		);
		for (const i of cells) wet[i] = 0;
		for (const i of touched) values[i] = 0;
		return stored(polygons);
	};
}

/**
 * A lake's cells as smooth polygons, traced over just the window around them.
 * A lake running across the antimeridian on a planet keeps the whole width,
 * so its outline is not cut at the seam.
 */
function outlineInWindow(cells: number[], grid: LonLatGrid): Outline {
	const { columns: width, rows: height } = grid;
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
	const wraps = grid.wrapX && right - left > width / 2;
	const r0 = Math.max(0, top - margin);
	const r1 = Math.min(height - 1, bottom + margin);
	const c0 = wraps ? 0 : Math.max(0, left - margin);
	const c1 = wraps ? width - 1 : Math.min(width - 1, right + margin);
	const window = { ...grid.window(r0, r1, c0, c1), wrapX: wraps };
	const mask = new Float32Array(window.width * window.height);
	for (const i of cells) {
		mask[(((i / width) | 0) - r0) * window.width + ((i % width) - c0)] = 1;
	}
	const values = gaussianBlur(mask, window, LAKE_SMOOTHING);
	return stored(traceAreas({ ...window, values }, LAKE_OUTLINE, 0.1 * grid.cellSize));
}
