import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { GRAPH_CONTROL_POINTS, GRAPH_REGIONS } from '../../src/lib/world/model/types.js';
import { regionIdForControlPoint } from '../../src/lib/world/model/ids.js';
import { polygonArea } from '../../src/lib/world/geometry/geometry.js';
import { extentArea } from '../../src/lib/world/model/types.js';
import type { PolygonGeometry } from '../../src/lib/world/geometry/geometry.js';

async function buildWorld(seed = 'regions-test', count = 80) {
	const world = createWorld({ seed, createdAt: '2026-01-01T00:00:00.000Z' });
	world.pipeline.stepParams.controlPoints = { ...world.pipeline.stepParams.controlPoints, count };
	await runStale(world);
	return world;
}

describe('Voronoi regions', () => {
	it('creates one region node per control point', async () => {
		const world = await buildWorld();
		const points = world.graphs.require(GRAPH_CONTROL_POINTS);
		const regions = world.graphs.require(GRAPH_REGIONS);
		expect(regions.order).toBe(points.order);
		points.forEachNode((id) => {
			expect(regions.hasNode(regionIdForControlPoint(id as `cp_${string}`))).toBe(true);
		});
	});

	it('gives every region a geometry present in the geometry store', async () => {
		const world = await buildWorld();
		const regions = world.graphs.require(GRAPH_REGIONS);
		regions.forEachNode((_id, attributes) => {
			expect(world.geometries.has(attributes.geometryId as string)).toBe(true);
		});
	});

	it('has a symmetric adjacency relation between existing regions', async () => {
		const world = await buildWorld();
		const regions = world.graphs.require(GRAPH_REGIONS);
		expect(regions.size).toBeGreaterThan(0);
		regions.forEachEdge((_edge, _attributes, source, target) => {
			expect(regions.hasNode(source)).toBe(true);
			expect(regions.hasNode(target)).toBe(true);
			// graphology undirected edges are symmetric by construction; assert it
			// holds through the neighbour API too.
			expect(regions.neighbors(source)).toContain(target);
			expect(regions.neighbors(target)).toContain(source);
		});
		regions.forEachNode((id) => expect(regions.degree(id)).toBeGreaterThan(0));
	});

	it('has no self loops and no duplicate edges', async () => {
		const world = await buildWorld();
		const regions = world.graphs.require(GRAPH_REGIONS);
		const seen = new Set<string>();
		regions.forEachEdge((_edge, _attributes, source, target) => {
			expect(source).not.toBe(target);
			const key = [source, target].sort().join('|');
			expect(seen.has(key)).toBe(false);
			seen.add(key);
		});
	});

	it('tiles the world extent: cell areas sum to the extent area', async () => {
		const world = await buildWorld();
		const regions = world.graphs.require(GRAPH_REGIONS);
		let total = 0;
		regions.forEachNode((_id, attributes) => {
			total += attributes.area as number;
			const polygon = world.geometries.require(attributes.geometryId as string) as PolygonGeometry;
			expect(polygonArea(polygon)).toBeCloseTo(attributes.area as number, 6);
		});
		expect(total).toBeCloseTo(extentArea(world.metadata.extent), 4);
	});

	it('is deterministic for the same seed', async () => {
		const a = await buildWorld('same-seed');
		const b = await buildWorld('same-seed');
		expect(a.graphs.require(GRAPH_REGIONS).export()).toEqual(
			b.graphs.require(GRAPH_REGIONS).export()
		);
		expect(a.geometries.export()).toEqual(b.geometries.export());
	});

	it('drops the region graph when there are no control points', async () => {
		const world = await buildWorld('empty', 0);
		expect(world.graphs.get(GRAPH_REGIONS)).toBeUndefined();
		expect(world.geometries.size).toBe(0);
	});
});
