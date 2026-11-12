import { describe, expect, it } from 'vitest';
import { createWorld, GLOBE_EXTENT, setStepParameter } from '../../src/lib/world/model/world.js';
import { runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import { GRAPH_REGIONS } from '../../src/lib/world/model/types.js';
import type { World, WorldExtent } from '../../src/lib/world/model/types.js';
import type { PolygonGeometry, Position } from '../../src/lib/world/geometry/geometry.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';

async function regions(extent?: WorldExtent, curvature?: number): Promise<World> {
	const world = createWorld(extent ? { seed: 'borders', extent } : { seed: 'borders' });
	if (curvature !== undefined) setStepParameter(world, 'regions', 'curvature', curvature);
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
				const shared = [...keys(ring(world, a), span)].filter((k) => other.has(k)).length;
				expect([0, 1, 2].includes(shared) && shared !== 0, `${a} | ${b} share ${shared}`).toBe(
					false
				);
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

	it('keeps the straight Voronoi cells at zero curvature', async () => {
		const world = await regions(undefined, 0);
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
