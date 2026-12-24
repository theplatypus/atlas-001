import { describe, expect, it } from 'vitest';
import { createWorld, GLOBE_EXTENT, setStepParameter } from '../../src/lib/world/model/world.js';
import { runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import { arcDistance, GRAPH_REGIONS } from '../../src/lib/world/model/types.js';
import type { World, WorldExtent } from '../../src/lib/world/model/types.js';
import type { PolygonGeometry, Position } from '../../src/lib/world/geometry/geometry.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';

async function regions(extent?: WorldExtent, curvature?: number, noise?: number): Promise<World> {
	const world = createWorld(extent ? { seed: 'borders', extent } : { seed: 'borders' });
	if (curvature !== undefined) setStepParameter(world, 'regions', 'curvature', curvature);
	if (noise !== undefined) setStepParameter(world, 'regions', 'borderNoise', noise);
	await runStep(world, 'controlPoints');
	await runStep(world, 'regions');
	return world;
}

function ring(world: World, id: string): Position[] {
	const a = world.graphs.get(GRAPH_REGIONS)!.getNodeAttributes(id) as RegionAttributes;
	return (world.geometries.get(a.geometryId) as PolygonGeometry).coordinates[0]!;
}

/** Positions as keys, longitudes folded so a planet's two sides of the seam agree. */
function keys(points: Position[], span: number): Set<string> {
	return new Set(
		points.map(([x, y]) => `${(((x % span) + span) % span).toFixed(7)},${y.toFixed(7)}`)
	);
}

function segmentsCross(a: Position, b: Position, c: Position, d: Position): boolean {
	const cross = (p: Position, q: Position, r: Position) =>
		(q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
	const d1 = cross(c, d, a);
	const d2 = cross(c, d, b);
	const d3 = cross(a, b, c);
	const d4 = cross(a, b, d);
	return d1 * d2 < 0 && d3 * d4 < 0;
}

describe('curved region borders', () => {
	for (const [label, extent] of [
		['a region', undefined],
		['a planet', GLOBE_EXTENT]
	] as const) {
		it(`gives two neighbours exactly the same border on ${label}`, async () => {
			const world = await regions(extent);
			const graph = world.graphs.get(GRAPH_REGIONS)!;
			const span = world.metadata.extent.maxX - world.metadata.extent.minX;
			// Regions are adjacent in the Delaunay sense, so a pair whose border
			// falls outside the map shares no points at all. Every other pair
			// must share the whole curve - and none may share only its two ends,
			// which is what a mismatched curve would look like.
			let curved = 0;
			graph.forEachEdge((_edge, _attributes, a, b) => {
				const other = keys(ring(world, b), span);
				const common = [...keys(ring(world, a), span)].filter((k) => other.has(k));
				const shared = common.length;
				// Edges a couple of hundred metres long are left straight on
				// purpose, so those may share just their two ends. So may one that
				// a planet's limit of latitude cuts off just past its end.
				const tiny =
					shared === 2 &&
					(() => {
						const [p, q] = common.map((k) => k.split(',').map(Number));
						return (
							arcDistance(p![0]!, p![1]!, q![0]!, q![1]!) < 2.5e-3 ||
							[p, q].some((c) => Math.abs(c![1]!) === GLOBE_EXTENT.maxY)
						);
					})();
				expect(
					[0, 1, 2].includes(shared) && shared !== 0 && !tiny,
					`${a} | ${b} share ${shared}`
				).toBe(false);
				if (shared > 2) curved += 1;
			});
			expect(curved / graph.size).toBeGreaterThan(0.9);
		}, 60000);
	}

	it('never makes a cell cross itself', async () => {
		const world = await regions();
		world.graphs.get(GRAPH_REGIONS)!.forEachNode((id) => {
			const points = ring(world, id);
			const n = points.length - 1;
			for (let i = 0; i < n; i++) {
				for (let j = i + 2; j < n; j++) {
					if (i === 0 && j === n - 1) continue;
					expect(
						segmentsCross(points[i]!, points[i + 1]!, points[j]!, points[j + 1]!),
						`${id} segments ${i} and ${j}`
					).toBe(false);
				}
			}
		});
	});

	it('still tiles the world: no gaps and no overlaps', async () => {
		const world = await regions();
		const { extent } = world.metadata;
		let total = 0;
		world.graphs
			.get(GRAPH_REGIONS)!
			.forEachNode((_id, raw) => (total += (raw as RegionAttributes).area));
		expect(total / ((extent.maxX - extent.minX) * (extent.maxY - extent.minY))).toBeCloseTo(1, 9);
	});

	it('wiggles borders more as border noise rises', async () => {
		// Length of every ring, summed: a wiggling border is a longer one.
		const perimeter = (world: World) => {
			let total = 0;
			world.graphs.get(GRAPH_REGIONS)!.forEachNode((id) => {
				const r = ring(world, id);
				for (let i = 1; i < r.length; i++)
					total += Math.hypot(r[i]![0] - r[i - 1]![0], r[i]![1] - r[i - 1]![1]);
			});
			return total;
		};
		const smooth = perimeter(await regions(undefined, undefined, 0));
		const noisy = perimeter(await regions(undefined, undefined, 1));
		expect(noisy).toBeGreaterThan(smooth * 1.03);
	});

	it.each([
		['a region', undefined],
		['a planet', GLOBE_EXTENT]
	])(
		'never makes a cell cross itself at full noise and curvature on %s',
		async (_on, extent) => {
			const world = await regions(extent, 0.9, 1);
			world.graphs.get(GRAPH_REGIONS)!.forEachNode((id) => {
				const points = ring(world, id);
				const n = points.length - 1;
				for (let i = 0; i < n; i++) {
					for (let j = i + 2; j < n; j++) {
						if (i === 0 && j === n - 1) continue;
						if (segmentsCross(points[i]!, points[i + 1]!, points[j]!, points[j + 1]!))
							expect.fail(`${id} segments ${i} and ${j} cross`);
					}
				}
			});
		},
		20_000
	);

	it('keeps the straight Voronoi cells at zero curvature and noise', async () => {
		const world = await regions(undefined, 0, 0);
		world.graphs.get(GRAPH_REGIONS)!.forEachNode((id) => {
			// A convex Voronoi cell has a handful of corners, not dozens of points.
			expect(ring(world, id).length).toBeLessThan(16);
		});
	});

	it('draws the same borders every time', async () => {
		const a = await regions();
		const b = await regions();
		const id = a.graphs.get(GRAPH_REGIONS)!.nodes()[7]!;
		expect(ring(a, id)).toEqual(ring(b, id));
	});

	it('stamps a land override in the shape that is drawn', async () => {
		// The curved ring is the region's geometry, not a drawing of it, so an
		// override paints exactly what the user sees.
		const world = createWorld({ seed: 'borders' });
		await runStale(world);
		const graph = world.graphs.get(GRAPH_REGIONS)!;
		const id = graph.nodes()[3]!;
		const a = graph.getNodeAttributes(id) as RegionAttributes;
		expect(
			(world.geometries.get(a.geometryId) as PolygonGeometry).coordinates[0]!.length
		).toBeGreaterThan(16);
	});
});
