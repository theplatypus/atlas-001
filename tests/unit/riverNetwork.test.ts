import { describe, expect, it } from 'vitest';
import type { World } from '../../src/lib/world/model/types.js';
import { FIELD_HEIGHT } from '../../src/lib/world/model/types.js';
import {
	expectSoundNetwork,
	generatePreset,
	riversOf,
	tinyReaches
} from './helpers/riverNetwork.js';
import { reachLines } from './helpers/riverMeetings.js';

const worlds = new Map<string, Promise<World>>();
/** Each world once, however many tests read it. */
function world(preset: string, seed: string): Promise<World> {
	const key = `${preset} ${seed}`;
	if (!worlds.has(key)) worlds.set(key, generatePreset(preset, seed));
	return worlds.get(key)!;
}
const cellOf = (w: World): number =>
	(w.metadata.extent.maxY - w.metadata.extent.minY) / w.fields.require(FIELD_HEIGHT).height;

describe('river networks', () => {
	it.each([
		['region', 'bench-1'],
		['region', 'zoom-detail'],
		['continent', 'bench-1'],
		['continent', 'bench-2'],
		['continent', 'bench-3']
	])(
		'meet only at nodes and run downhill (%s %s)',
		async (preset, seed) => {
			const w = await world(preset, seed);
			expectSoundNetwork(w);
			// As many as before rivers were joined where they meet.
			expect(tinyReaches(w, cellOf(w))).toBeLessThanOrEqual(3);
		},
		60_000
	);

	it('joins rivers that share their last cell before the shore', async () => {
		const rivers = riversOf(await world('continent', 'bench-1'));
		const junctions = rivers.filterNodes((node) => /^rv_r\d+c\d+_c$/.test(node));
		expect(junctions.length).toBeGreaterThan(20);
		for (const node of junctions) {
			expect(rivers.getNodeAttribute(node, 'kind')).toBe('junction');
			expect(rivers.inDegree(node)).toBeGreaterThanOrEqual(2);
			expect(rivers.outDegree(node)).toBe(1);
		}
	});

	it('swings no meander into another river', async () => {
		const confluences = (w: World) =>
			riversOf(w).filterNodes((node) => riversOf(w).inDegree(node) > 1);
		const straight = await generatePreset('region', 'bench-1', [['rivers', 'meander', 0]]);
		const without = new Set(confluences(straight));
		const met = confluences(await world('region', 'bench-1')).filter((node) => !without.has(node));
		expect(met).toEqual([]);
	}, 30_000);

	it.each(['bench-1', 'bench-3'])(
		'keeps delta branches clear of rivers, one delta to a mouth (%s)',
		async (seed) => {
			// That no branch meets a river is part of the networks' own test.
			const w = await world('continent', seed);
			const rivers = riversOf(w);
			const lines = new Map(reachLines(w).map((reach) => [reach.id, reach.line]));
			const mouths = new Set<string>();
			let branches = 0;
			rivers.forEachNode((apex, { kind }) => {
				if (kind !== 'delta') return;
				for (const edge of rivers.outEdges(apex)) {
					expect(rivers.getEdgeAttribute(edge, 'distributary')).toBe(true);
					let end = rivers.target(edge);
					while (rivers.outDegree(end) > 0) end = rivers.target(rivers.outEdges(end)[0]!);
					expect(rivers.getNodeAttribute(end, 'into')).toBe('sea');
					expect(mouths.has(end)).toBe(false);
					mouths.add(end);
					if (/_d\d+$/.test(end)) {
						branches += 1;
						expect(lines.get(edge)!.length).toBeGreaterThan(2);
					}
				}
			});
			expect(branches).toBeGreaterThan(3);
		},
		60_000
	);
});
