import { describe, expect, it } from 'vitest';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import {
	cellsInRing,
	rasterizeRegions,
	regionOrder
} from '../../src/lib/world/generation/regionRaster.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';
import { pointInRing } from '../../src/lib/world/geometry/geometry.js';
import type { PolygonGeometry, Position } from '../../src/lib/world/geometry/geometry.js';
import { GRAPH_REGIONS } from '../../src/lib/world/model/types.js';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import { runStep } from '../../src/lib/world/pipeline/pipeline.js';

const PLANET = { minX: -180, minY: -90, maxX: 180, maxY: 90 };

describe('regions drawn on the faces of a cube-sphere', () => {
	it.each([
		['usual', {}, 4000],
		['wildest', { curvature: 0.9, borderNoise: 1 }, 400],
		['very few', {}, 6]
	])('gives each cell the region its centre lies in (%s)', async (_name, params, count) => {
		const world = createWorld({ seed: 'faces', extent: PLANET });
		setStepParameter(world, 'controlPoints', 'count', count);
		for (const [key, value] of Object.entries(params))
			setStepParameter(world, 'regions', key, value);
		await runStep(world, 'controlPoints');
		await runStep(world, 'regions');
		const regions = world.graphs.require(GRAPH_REGIONS);
		const grid = cubeSphereGrid(96);
		const owner = rasterizeRegions(world, regions, grid);
		expect(owner.every((r) => r >= 0)).toBe(true);

		const boxes = regionOrder(regions).map((id) => {
			const { geometryId } = regions.getNodeAttributes(id) as unknown as RegionAttributes;
			const ring = (world.geometries.require(geometryId) as PolygonGeometry).coordinates[0]!;
			const xs = ring.map((p) => p[0]);
			const ys = ring.map((p) => p[1]);
			return {
				ring,
				minX: xs.reduce((a, b) => Math.min(a, b)),
				maxX: xs.reduce((a, b) => Math.max(a, b)),
				minY: ys.reduce((a, b) => Math.min(a, b)),
				maxY: ys.reduce((a, b) => Math.max(a, b))
			};
		});
		const holds = (r: number, [lon, lat]: Position): boolean => {
			const { ring, minX, maxX, minY, maxY } = boxes[r]!;
			if (lat < minY || lat > maxY) return false;
			return [lon - 360, lon, lon + 360].some(
				(x) => x >= minX && x <= maxX && pointInRing(ring, x, lat)
			);
		};
		const at: Position = [0, 0];
		const wrong: number[] = [];
		for (let i = 0; i < grid.cellCount; i++)
			if (!holds(owner[i]!, grid.lonLatOf(i, at))) wrong.push(i);
		expect(wrong.length / grid.cellCount).toBeLessThan(0.001);
		for (const i of wrong) {
			const beside = Array.from({ length: 8 }, (_, d) => grid.neighbour(i, d + 1));
			expect(beside.some((j) => j >= 0 && owner[j] !== owner[i])).toBe(true);
		}
	});

	it('fills a ring round a pole, and one over the antimeridian', () => {
		const grid = cubeSphereGrid(48);
		const at: Position = [0, 0];
		const cap: Position[] = Array.from({ length: 73 }, (_, k) => [-180 + 5 * k, 80]);
		cap.push([180, 90], [-180, 90], [-180, 80]);
		const inCap = new Set<number>();
		cellsInRing(grid, cap, (i) => inCap.add(i));
		const box: Position[] = [
			[170, -5],
			[195, -5],
			[195, 5],
			[170, 5],
			[170, -5]
		];
		const inBox = new Set<number>();
		cellsInRing(grid, box, (i) => inBox.add(i));
		for (let i = 0; i < grid.cellCount; i++) {
			const [lon, lat] = grid.lonLatOf(i, at);
			// The ring's sides are great circles, a little poleward of the parallel.
			if (Math.abs(lat - 80) > 0.05) expect(inCap.has(i), `${lon} ${lat}`).toBe(lat > 80);
			const turned = lon < 0 ? lon + 360 : lon;
			if (Math.abs(Math.abs(lat) - 5) > 0.2)
				expect(inBox.has(i), `${lon} ${lat}`).toBe(
					Math.abs(lat) < 5 && turned > 170 && turned < 195
				);
		}
	});
});
