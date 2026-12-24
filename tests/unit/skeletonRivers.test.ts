import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_HEIGHT,
	GRAPH_RIVERS,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import { prepareSkeleton, valleyPlace } from '../../src/lib/world/skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import { validateRiverDag } from '../../src/lib/world/graph/riverDag.js';
import { KM_PER_DEGREE } from '../../src/lib/world/fields/lonLatGrid.js';
import { DEFAULT_SKELETON_PARAMS } from '../../src/lib/world/skeleton/types.js';

const SEEDS = ['bench-1', 'zoom-detail'];

interface Sample {
	world: World;
	prepared: PreparedSkeleton;
	/** Valley index by id. */
	index: Map<string, number>;
	/** A stored height cell, in degrees. */
	cell: number;
}

function lineOf(world: World, geometryId: string): Position[] {
	return (world.geometries.get(geometryId) as { coordinates: Position[] }).coordinates;
}

describe('rivers down the relief skeleton', () => {
	const samples = new Map<string, Sample>();

	beforeAll(async () => {
		const extent = WORLD_PRESETS.find((preset) => preset.id === 'region')!.extent;
		for (const seed of SEEDS) {
			const world = createWorld({ seed, extent });
			await runStale(world);
			const curves = skeletonCurves(
				world.graphs.require(GRAPH_SKELETON_VALLEYS),
				world.graphs.require(GRAPH_SKELETON_RIDGES)
			);
			const prepared = prepareSkeleton(curves, {
				extent,
				seed,
				variation: DEFAULT_SKELETON_PARAMS.variation
			});
			const height = world.fields.require(FIELD_HEIGHT);
			samples.set(seed, {
				world,
				prepared,
				index: new Map((curves.valleys.ids ?? []).map((id, c) => [id, c])),
				cell: Math.min(
					(extent.maxX - extent.minX) / height.width,
					(extent.maxY - extent.minY) / height.height
				)
			});
		}
	}, 120_000);

	it.each(SEEDS)('keeps mountain rivers to their valley floor (%s)', (seed) => {
		const { world, prepared, index } = samples.get(seed)!;
		const rivers = world.graphs.require(GRAPH_RIVERS);
		let reaches = 0;
		let points = 0;
		let inside = 0;
		rivers.forEachEdge((_edge, attributes) => {
			if (!attributes.valley) return;
			const c = index.get(attributes.valley as string);
			expect(c).toBeDefined();
			const line = lineOf(world, attributes.geometryId as string);
			const onFloor = line.map(([x, y]) => {
				const place = valleyPlace(prepared, c!, x, y);
				return place.distance <= place.floor;
			});
			// From where it enters the valley to where it leaves, every point.
			const first = onFloor.indexOf(true);
			const last = onFloor.lastIndexOf(true);
			expect(first).toBeGreaterThanOrEqual(0);
			for (let k = first; k <= last; k++) expect(onFloor[k]).toBe(true);
			reaches += 1;
			points += line.length;
			inside += last - first + 1;
		});
		expect(reaches).toBeGreaterThan(50);
		// Nearly all of each such reach runs in its valley.
		expect(inside / points).toBeGreaterThan(0.9);
	});

	it.each(SEEDS)('makes one river of those running down one valley (%s)', (seed) => {
		const { world, prepared, index, cell } = samples.get(seed)!;
		const rivers = world.graphs.require(GRAPH_RIVERS);
		// How far up its valley each reach runs, from where to where, on its floor.
		const runs = new Map<string, { edge: string; low: number; high: number }[]>();
		rivers.forEachEdge((edge, attributes) => {
			const valley = attributes.valley as string | undefined;
			if (!valley) return;
			let low = Infinity;
			let high = -Infinity;
			for (const [x, y] of lineOf(world, attributes.geometryId as string)) {
				const place = valleyPlace(prepared, index.get(valley)!, x, y);
				if (place.distance > place.floor) continue;
				low = Math.min(low, place.along);
				high = Math.max(high, place.along);
			}
			runs.set(valley, [...(runs.get(valley) ?? []), { edge, low, high }]);
		});
		let joined = 0;
		for (const reaches of runs.values()) {
			reaches.sort((a, b) => b.high - a.high);
			for (let n = 1; n < reaches.length; n++) {
				const above = reaches[n - 1]!;
				const below = reaches[n]!;
				// Never two side by side: each starts where the one above it ends.
				expect(below.high - above.low).toBeLessThan(0.05 * cell * KM_PER_DEGREE);
				const node = rivers.source(below.edge);
				if (rivers.target(above.edge) !== node) continue;
				joined += 1;
				// Or where it splits on a delta lobe.
				if (rivers.getNodeAttribute(node, 'kind') === 'delta') continue;
				expect(rivers.getNodeAttribute(node, 'kind')).toBe('junction');
				expect(rivers.inDegree(node)).toBeGreaterThan(1);
			}
		}
		expect(joined).toBeGreaterThan(10);
	});

	it.each(SEEDS)('lets rivers leave the mountains without a jump (%s)', (seed) => {
		const { world, cell } = samples.get(seed)!;
		const rivers = world.graphs.require(GRAPH_RIVERS);
		const isValley = (edge: string) => Boolean(rivers.getEdgeAttribute(edge, 'valley'));
		const segments = (edge: string) => {
			const line = lineOf(world, rivers.getEdgeAttribute(edge, 'geometryId') as string);
			let longest = 0;
			for (let i = 1; i < line.length; i++) {
				const [ax, ay] = line[i - 1]!;
				const [bx, by] = line[i]!;
				longest = Math.max(longest, Math.hypot(bx - ax, by - ay));
			}
			return { line, longest };
		};
		let exits = 0;
		rivers.forEachNode((node) => {
			const down = rivers.outEdges(node).filter((edge) => !isValley(edge));
			const up = rivers.inEdges(node).filter(isValley);
			if (down.length === 0 || up.length === 0) return;
			exits += 1;
			for (const edge of [...up, ...down]) {
				expect(segments(edge).longest).toBeLessThanOrEqual(cell);
			}
			const arrival = segments(up[0]!).line.at(-1)!;
			for (const edge of down) {
				const start = segments(edge).line[0]!;
				expect(Math.hypot(start[0] - arrival[0], start[1] - arrival[1])).toBeLessThan(1e-5);
			}
		});
		expect(exits).toBeGreaterThan(0);
	});

	it.each(SEEDS)('still makes a valid river network (%s)', (seed) => {
		const { world } = samples.get(seed)!;
		expect(validateRiverDag(world.graphs.require(GRAPH_RIVERS)).errors).toEqual([]);
	});
});
