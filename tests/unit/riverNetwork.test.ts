import { describe, expect, it } from 'vitest';
import type { World } from '../../src/lib/world/model/types.js';
import {
	FIELD_DELTA_LAND,
	FIELD_HEIGHT,
	FIELD_LAND_MASK
} from '../../src/lib/world/model/types.js';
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
						// It bends off the channel, but where a lobe is too short for it.
						const line = lines.get(edge)!;
						const [a, b] = [line[0]!, line[line.length - 1]!];
						if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 3 * cellOf(w)) {
							expect(line.length).toBeGreaterThan(2);
						}
					}
				}
			});
			expect(branches).toBeGreaterThan(3);
		},
		60_000
	);

	it('splits rivers where they enter a lobe, into branches that end on its shore', async () => {
		let splits = 0;
		let crossing = 0;
		for (const seed of ['bench-1', 'bench-2', 'bench-3']) {
			const w = await world('continent', seed);
			const rivers = riversOf(w);
			const { data: lobes, width, height } = w.fields.require(FIELD_DELTA_LAND);
			const mask = w.fields.require(FIELD_LAND_MASK).data;
			const { minX, minY, maxX, maxY } = w.metadata.extent;
			const beside = (field: ArrayLike<number>, { x, y }: { x: number; y: number }) => {
				const row = Math.floor(((y - minY) / (maxY - minY)) * height);
				const col = Math.floor(((x - minX) / (maxX - minX)) * width);
				for (let r = Math.max(0, row - 1); r <= Math.min(height - 1, row + 1); r++) {
					for (let c = Math.max(0, col - 1); c <= Math.min(width - 1, col + 1); c++) {
						if (field[r * width + c]! >= 0.5) return true;
					}
				}
				return false;
			};
			const ownMouth = (node: string): string => {
				let end = node;
				while (rivers.outDegree(end) > 0) {
					const on = rivers.outNeighbors(end).find((to) => !/_d\d+$/.test(to));
					end = on ?? rivers.outNeighbors(end)[0]!;
				}
				return end;
			};
			const onLobe = (mouth: string): boolean => {
				const m = /^rv_r(\d+)c(\d+)$/.exec(mouth);
				return m !== null && lobes[Number(m[1]) * width + Number(m[2])]! > 0;
			};
			crossing += rivers.filterNodes((id, a) => a.kind === 'mouth' && onLobe(id)).length;
			for (const apex of rivers.filterNodes((_id, a) => a.kind === 'delta')) {
				if (!onLobe(ownMouth(apex))) continue;
				splits += 1;
				expect(beside(mask, rivers.getNodeAttributes(apex))).toBe(true);
				for (const next of rivers.outNeighbors(apex)) {
					const end = ownMouth(next);
					expect(beside(lobes, rivers.getNodeAttributes(end)), `${seed} ${end}`).toBe(true);
				}
			}
		}
		// Most rivers that cross a lobe split on it.
		expect(splits).toBeGreaterThan(crossing / 2);
	}, 120_000);

	it('crosses lobes as single channels with the delta catchment at 0', async () => {
		const w = await generatePreset('region', 'bench-2', [['rivers', 'deltaCatchment', 0]]);
		const rivers = riversOf(w);
		const { data: lobes, width } = w.fields.require(FIELD_DELTA_LAND);
		expect(rivers.filterNodes((_id, a) => a.kind === 'delta')).toEqual([]);
		const across = rivers.filterNodes((id, a) => {
			const m = /^rv_r(\d+)c(\d+)$/.exec(id);
			return a.into === 'sea' && m !== null && lobes[Number(m[1]) * width + Number(m[2])]! > 0;
		});
		expect(across.length).toBeGreaterThan(5);
	}, 60_000);
});
