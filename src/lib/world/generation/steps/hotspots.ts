import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { WorldPatch } from '../../pipeline/patch.js';
import {
	ARTIFACT_HOTSPOTS,
	ARTIFACT_REGIONS,
	FIELD_REGION_CELLS,
	GRAPH_HOTSPOTS,
	GRAPH_REGIONS,
	extentWidth
} from '../../model/types.js';
import type { WorldExtent } from '../../model/types.js';
import type { Position } from '../../geometry/geometry.js';
import type { Rng } from '../rng.js';
import { arc } from './plates.js';
import { Lattice } from '../lattice.js';

const STEP_ID = 'hotspots';
/**
 * The random stream hotspots are drawn from. It keeps the name it had when the
 * intra-plate stage placed them, so a world keeps its hotspots.
 */
const PLACEMENT_STREAM = 'intraplate::hotspots';

export interface HotspotsParams extends Record<string, unknown> {
	/** How many hotspots lie beneath the plates, before any edits. */
	count: number;
}

/** A hotspot: one node of the hotspots graph. */
export interface HotspotAttributes {
	/** Where it is, fixed beneath the plates, exactly as placed or edited. */
	position: Position;
	/** Whether it was added by hand. */
	manual: boolean;
	/** Whether a generated hotspot was moved by hand. */
	moved?: boolean;
}

/** The id of the `index`-th generated hotspot, counted from 0. */
export function generatedHotspotId(index: number): string {
	return `hs_g${String(index + 1).padStart(4, '0')}`;
}

/**
 * Hotspots, fixed beneath the plates.
 *
 * They are placed from the seed alone, spread over the world, and nothing the
 * plates do moves them. They are a stage of their own so hand edits - moving,
 * adding and removing hotspots - replay onto them before the intra-plate stage
 * traces their tracks and raises their volcanoes.
 */
export const hotspotsStep: GenerationStep<HotspotsParams> = {
	id: STEP_ID,
	label: 'Hotspots',
	description: 'Places hotspots beneath the plates; drag, add or remove them by hand.',
	inputs: [ARTIFACT_REGIONS],
	outputs: [ARTIFACT_HOTSPOTS],
	contents: {
		[ARTIFACT_HOTSPOTS]: { graphs: [GRAPH_HOTSPOTS] }
	},

	defaultParams: {
		count: 3
	},

	paramSpecs: [
		{
			key: 'count',
			label: 'Hotspots',
			summary: 'Volcanic hotspots under the plates, each leaving a track of older volcanoes.',
			kind: 'number',
			min: 0,
			max: 40,
			step: 1,
			help: 'Hotspots beneath the plates. Each raises a volcano and leaves a track of older ones as its plate moves on. Drag, add (shift-click) or remove them with the hotspot handles.'
		}
	],

	run(world, params, context): WorldPatch {
		const regions = world.graphs.get(GRAPH_REGIONS);
		const cellsField = world.fields.get(FIELD_REGION_CELLS);
		if (!regions || regions.order === 0 || !cellsField) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_HOTSPOTS }],
				counts: { hotspots: 0 }
			};
		}
		const { extent } = world.metadata;
		const lattice = new Lattice(extent, cellsField.width, cellsField.height);
		const positions = placeHotspots(
			extent,
			Math.max(0, Math.round(params.count)),
			context.rng.forStep(PLACEMENT_STREAM),
			(lon, lat) => {
				const cell = lattice.cellAt(lon, lat);
				return cell >= 0 && cellsField.data[cell]! >= 0;
			}
		);
		const graph = new Graph();
		positions.forEach((position, index) => {
			const node: HotspotAttributes = { position, manual: false };
			graph.addNode(generatedHotspotId(index), node);
		});
		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_HOTSPOTS, graph: graph.export() }],
			counts: { hotspots: graph.order },
			notes: [`${graph.order} hotspots placed`]
		};
	}
};

/**
 * Hotspots spread over the world, from the seed alone: drawn uniformly on the
 * sphere within the extent and kept apart. A draw too close to a hotspot
 * already taken is passed over; after enough tries the best-spread draw is
 * taken anyway, so the count is always met.
 */
export function placeHotspots(
	extent: WorldExtent,
	count: number,
	random: Rng,
	usable: (lon: number, lat: number) => boolean
): Position[] {
	const toRad = Math.PI / 180;
	const sinMin = Math.sin(extent.minY * toRad);
	const sinMax = Math.sin(extent.maxY * toRad);
	const area = extentWidth(extent) * (sinMax - sinMin) * (180 / Math.PI);
	const apart = count > 0 ? 0.5 * Math.sqrt(area / count) : 0;
	const taken: Position[] = [];
	const draw = (): Position => [
		extent.minX + random.next() * extentWidth(extent),
		Math.asin(sinMin + random.next() * (sinMax - sinMin)) / toRad
	];
	for (let n = 0; n < count; n++) {
		let best: Position | undefined;
		let bestGap = -1;
		for (let attempt = 0; attempt < 40; attempt++) {
			const candidate = draw();
			if (!usable(candidate[0], candidate[1])) continue;
			let gap = Infinity;
			for (const [x, y] of taken) gap = Math.min(gap, arc(candidate[0], candidate[1], x, y));
			if (gap >= apart) {
				best = candidate;
				break;
			}
			if (gap > bestGap) {
				best = candidate;
				bestGap = gap;
			}
		}
		if (!best) {
			// Nowhere usable came up: take the first usable draw, however long it takes.
			for (let attempt = 0; attempt < 10000 && !best; attempt++) {
				const candidate = draw();
				if (usable(candidate[0], candidate[1])) best = candidate;
			}
		}
		if (best) taken.push(best);
	}
	return taken;
}
