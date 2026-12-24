import { beforeAll, describe, expect, it } from 'vitest';
import {
	FIELD_HEIGHT,
	FIELD_LAND_POTENTIAL,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import { prepareSkeleton, valleyPlace } from '../../src/lib/world/skeleton/evaluate.js';
import { KM_PER_DEGREE } from '../../src/lib/world/fields/lonLatGrid.js';
import { DEFAULT_SKELETON_PARAMS } from '../../src/lib/world/skeleton/types.js';
import { expectSoundNetwork, generatePreset, riversOf } from './helpers/riverNetwork.js';

/**
 * Regions whose rivers once joined far up the trunk from their valley's
 * mouth, or ran back up their own valley:
 * - `s1`, `s8` and `s10`: two valleys that only meet under the sea;
 * - `s10`: a river that went on past the coast and came back to it;
 * - `s23`: side valleys that join in another order than flow routing has them;
 */
const SEEDS = ['s1', 's8', 's10', 's23'];

const lineOf = (world: World, geometryId: string): Position[] =>
	(world.geometries.get(geometryId) as { coordinates: Position[] }).coordinates;

/** The valleys as the rivers stage sees them, and places on them. */
function valleysOf(world: World) {
	const curves = skeletonCurves(
		world.graphs.require(GRAPH_SKELETON_VALLEYS),
		world.graphs.require(GRAPH_SKELETON_RIDGES)
	);
	const prepared = prepareSkeleton(curves, {
		extent: world.metadata.extent,
		seed: world.metadata.seed,
		variation: DEFAULT_SKELETON_PARAMS.variation
	});
	const index = new Map<string | undefined, number>(
		(curves.valleys.ids ?? []).map((id, c) => [id, c])
	);
	const { x, y, offsets } = curves.valleys;
	return {
		index,
		place: (c: number, p: Position) => valleyPlace(prepared, c, p[0], p[1]),
		mouth: (c: number): Position => [x[offsets[c]!]!, y[offsets[c]!]!]
	};
}

describe('confluences of rivers down skeleton valleys', () => {
	const worlds = new Map<string, World>();

	beforeAll(async () => {
		for (const seed of SEEDS) worlds.set(seed, await generatePreset('region', seed));
	}, 120_000);

	it.each(SEEDS)('lie where the side valley comes in, not up the trunk (%s)', (seed) => {
		const world = worlds.get(seed)!;
		const rivers = riversOf(world);
		const { index, place, mouth } = valleysOf(world);
		const wrong: string[] = [];
		let checked = 0;
		rivers.forEachEdge((edge, { valley }, _source, target) => {
			const out = rivers.outEdges(target)[0];
			const side = index.get(valley);
			const trunk = out ? index.get(rivers.getEdgeAttribute(out, 'valley')) : undefined;
			if (side === undefined || trunk === undefined || side === trunk) return;
			const { x, y } = rivers.getNodeAttributes(target);
			const from = place(trunk, mouth(side));
			const node = place(trunk, [x, y]);
			if (from.distance > from.floor || node.distance > node.floor) return;
			checked++;
			// Two valleys may run down one floor for some way above the mouth:
			// their rivers then join there, on the floor of both.
			const own = place(side, [x, y]);
			if (node.along > from.along + 2 * node.floor && own.distance > own.floor) {
				wrong.push(`${edge}: ${node.along} above ${from.along}`);
			}
		});
		expect(checked).toBeGreaterThan(3);
		expect(wrong).toEqual([]);
	});

	it.each(SEEDS)('leave no two reaches side by side in one valley (%s)', (seed) => {
		const world = worlds.get(seed)!;
		const { index, place } = valleysOf(world);
		const { minX, maxX } = world.metadata.extent;
		const cellKm = ((maxX - minX) / world.fields.require(FIELD_HEIGHT).width) * KM_PER_DEGREE;
		const runs = new Map<string, { edge: string; low: number; high: number }[]>();
		riversOf(world).forEachEdge((edge, { valley, geometryId }) => {
			if (!valley) return;
			const along = lineOf(world, geometryId)
				.map((p) => place(index.get(valley)!, p))
				.filter((p) => p.distance <= p.floor)
				.map((p) => p.along);
			const run = { edge, low: Math.min(...along), high: Math.max(...along) };
			runs.set(valley, [...(runs.get(valley) ?? []), run]);
		});
		const overlaps: string[] = [];
		for (const reaches of runs.values()) {
			reaches.sort((a, b) => b.high - a.high);
			for (let n = 1; n < reaches.length; n++) {
				const [above, below] = [reaches[n - 1]!, reaches[n]!];
				if (below.high - above.low >= 0.05 * cellKm) overlaps.push(`${above.edge} ${below.edge}`);
			}
		}
		expect(overlaps).toEqual([]);
	});

	it.each(['s1', 's8', 's10'])(
		'give a river its own mouth where its valley only meets the other under the sea (%s)',
		(seed) => {
			const world = worlds.get(seed)!;
			const rivers = riversOf(world);
			const potential = world.fields.require(FIELD_LAND_POTENTIAL);
			const own = rivers.filterNodes((node) => node.endsWith('_m'));
			expect(own.length).toBeGreaterThan(0);
			for (const node of own) {
				const { kind, into, x, y } = rivers.getNodeAttributes(node);
				expect([kind, into], node).toEqual(['mouth', 'sea']);
				expect(rivers.inDegree(node), node).toBe(1);
				// On the coast: the land potential crosses zero there.
				expect(Math.abs(potential.sample(x, y)), node).toBeLessThan(0.02);
			}
		}
	);

	it.each(SEEDS)('keep the network sound (%s)', (seed) => {
		expectSoundNetwork(worlds.get(seed)!);
	});
});
