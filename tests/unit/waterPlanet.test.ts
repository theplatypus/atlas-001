import { beforeAll, describe, expect, it } from 'vitest';
import { FIELD_LAKES, GRAPH_LAKES } from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { KM_PER_DEGREE } from '../../src/lib/world/fields/lonLatGrid.js';
import type { LakeAttributes } from '../../src/lib/world/generation/steps/water.js';
import { pointInRing, ringSphericalArea } from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { GLOBE_EXTENT } from '../../src/lib/world/model/world.js';
import { createWorld } from '../../src/lib/world/model/world.js';
import { orderedSteps, runStep } from '../../src/lib/world/pipeline/pipeline.js';

describe('lakes of a planet', () => {
	const worlds: World[] = [];
	beforeAll(async () => {
		for (const seed of ['bench-1', 'bench-2']) {
			const world = createWorld({ seed, extent: GLOBE_EXTENT });
			for (const step of orderedSteps()) {
				await runStep(world, step.id);
				if (step.id === 'water') break;
			}
			worlds.push(world);
		}
	});

	const lakes = () =>
		worlds.flatMap((world) => {
			const field = world.fields.require(FIELD_LAKES);
			const { grid } = field;
			const cells = new Map<number, number[]>();
			field.data.forEach((v, i) => {
				if (v > 0) cells.set(v - 1, [...(cells.get(v - 1) ?? []), i]);
			});
			const graph = world.graphs.require(GRAPH_LAKES);
			return graph.mapNodes((id) => {
				const lake = graph.getNodeAttributes(id) as unknown as LakeAttributes;
				const { coordinates } = world.geometries.get(lake.geometryId) as {
					coordinates: Position[][][];
				};
				return { id, lake, grid, cells: cells.get(lake.index)!, polygons: coordinates };
			});
		});
	const covers = (polygons: Position[][][], x: number, y: number): boolean =>
		polygons.some(([outer, ...holes]) =>
			[-360, 0, 360].some(
				(by) => pointInRing(outer!, x + by, y) && !holes.some((h) => pointInRing(h, x + by, y))
			)
		);

	it('draws each round its own cells and no others', () => {
		let dry = 0;
		let missed = 0;
		let total = 0;
		for (const { id, lake, grid, cells, polygons } of lakes()) {
			let area = 0;
			for (const i of cells) area += grid.areaKm2(i) / KM_PER_DEGREE ** 2;
			expect(lake.area, id).toBeCloseTo(area, 6);
			const own = new Set(cells);
			for (const i of cells) {
				const beside = [1, 2, 3, 4, 5, 6, 7, 8].map((d) => grid.neighbour(i, d));
				const [x, y] = grid.lonLatOf(i, [0, 0]);
				total++;
				if (!covers(polygons, x, y)) missed++;
				if (beside.every((j) => own.has(j))) expect(covers(polygons, x, y), id).toBe(true);
				for (const j of beside) {
					if (own.has(j)) continue;
					const [u, v] = grid.lonLatOf(j, [0, 0]);
					if (covers(polygons, u, v)) dry++;
				}
			}
			let drawn = 0;
			for (const [outer, ...holes] of polygons) {
				drawn += ringSphericalArea(outer!);
				for (const hole of holes) drawn -= ringSphericalArea(hole);
			}
			if (cells.length > 30) expect(Math.abs(drawn / area - 1), id).toBeLessThan(0.25);
		}
		expect(total).toBeGreaterThan(5000);
		// Only a cell that sticks out on its own, or a dry one in a nook, may fall on the wrong side.
		expect(missed / total).toBeLessThan(0.05);
		expect(dry / total).toBeLessThan(0.05);
	});

	it('draws one that lies over an edge between faces in one piece', () => {
		const over = lakes().filter(({ grid, cells }) => {
			const face = (i: number) => Math.floor(i / grid.columns ** 2);
			return cells.some((i) => face(i) !== face(cells[0]!));
		});
		expect(over.length).toBeGreaterThan(0);
		for (const { id, grid, cells, polygons } of over) {
			for (const ring of polygons.flat()) expect(ring[0], id).toEqual(ring.at(-1));
			// Beside the edge, the water runs on over it.
			for (const i of cells) {
				if (!grid.onEdge(i)) continue;
				for (const d of [2, 4, 5, 7]) {
					const j = grid.neighbour(i, d);
					if (
						!cells.includes(j) ||
						Math.floor(i / grid.columns ** 2) === Math.floor(j / grid.columns ** 2)
					)
						continue;
					const a = grid.lonLatOf(i, [0, 0]);
					const b = grid.lonLatOf(j, [0, 0]);
					const turned = b[0] + 360 * Math.round((a[0] - b[0]) / 360);
					expect(covers(polygons, (a[0] + turned) / 2, (a[1] + b[1]) / 2), id).toBe(true);
				}
			}
		}
	});
});
