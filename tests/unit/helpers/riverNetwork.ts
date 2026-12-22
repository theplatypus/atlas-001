import { expect } from 'vitest';
import type Graph from 'graphology';
import type { World } from '../../../src/lib/world/model/types.js';
import { GRAPH_RIVERS } from '../../../src/lib/world/model/types.js';
import {
	createWorld,
	setStepParameter,
	WORLD_PRESETS
} from '../../../src/lib/world/model/world.js';
import { runStale } from '../../../src/lib/world/pipeline/pipeline.js';
import { validateRiverDag } from '../../../src/lib/world/graph/riverDag.js';
import type {
	RiverEdgeAttributes,
	RiverNodeAttributes
} from '../../../src/lib/world/generation/steps/rivers.js';
import { reachLines, riverMeetings } from './riverMeetings.js';

export type RiverGraph = Graph<RiverNodeAttributes, RiverEdgeAttributes>;

export async function generatePreset(
	preset: string,
	seed: string,
	tune: Array<[string, string, unknown]> = []
): Promise<World> {
	const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
	const world = createWorld({ seed, extent });
	for (const [step, key, value] of tune) setStepParameter(world, step, key, value);
	await runStale(world);
	return world;
}

export const riversOf = (world: World): RiverGraph =>
	world.graphs.require(GRAPH_RIVERS) as unknown as RiverGraph;

/** Checks what holds of every generated river network, whatever its size. */
export function expectSoundNetwork(world: World): void {
	expect(riverMeetings(world)).toEqual([]);

	const rivers = riversOf(world);
	expect(validateRiverDag(world.graphs.require(GRAPH_RIVERS)).errors).toEqual([]);

	const uphill: string[] = [];
	const drier: string[] = [];
	rivers.forEachEdge((id, reach, _from, _to, from, to) => {
		if (to.elevation > from.elevation) uphill.push(id);
		// Branches of a delta share the water out.
		if (!reach.distributary && to.accumulation < from.accumulation * (1 - 1e-6)) drier.push(id);
	});
	expect(uphill).toEqual([]);
	expect(drier).toEqual([]);

	// Rivers reach their mouth as one.
	const crowded = rivers.filterNodes((node, a) => a.kind === 'mouth' && rivers.inDegree(node) > 1);
	expect(crowded.filter((node) => rivers.getNodeAttribute(node, 'into') !== 'edge')).toEqual([]);
}

/** How many reaches are shorter than a twentieth of a grid cell. */
export function tinyReaches(world: World, cell: number): number {
	return reachLines(world).filter(({ line }) => {
		let length = 0;
		for (let i = 1; i < line.length; i++) {
			length += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
		}
		return length < 0.05 * cell;
	}).length;
}
