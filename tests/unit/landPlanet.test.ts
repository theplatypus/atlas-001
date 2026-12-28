import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import { GLOBE_EXTENT } from '../../src/lib/world/model/planetGrid.js';
import { runStep } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	FIELD_REGION_CELLS,
	FIELD_TECTONICS,
	GRAPH_PLATES,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { CubeSphereGrid } from '../../src/lib/world/fields/cubeSphere.js';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import { cellsInRing, regionOrder } from '../../src/lib/world/generation/regionRaster.js';
import { SIDES } from '../../src/lib/world/fields/directions.js';
import {
	cutsFor,
	openStraits,
	straitDistance,
	straitReach
} from '../../src/lib/world/generation/continentalIslands.js';
import { acrossBoundary, CUTOFF, Lattice } from '../../src/lib/world/generation/lattice.js';
import { arc, plateMotion } from '../../src/lib/world/generation/steps/plates.js';
import type { PlateAttributes } from '../../src/lib/world/generation/steps/plates.js';
import { applyEditToWorld } from '../../src/lib/world/model/applyEdit.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
const place = (grid: CubeSphereGrid, i: number) => grid.lonLatOf(i, [0, 0]) as Position;
/** Degrees over the ground from the north pole. */
const fromPole = (grid: CubeSphereGrid, i: number) => 90 - place(grid, i)[1];

async function planet(
	seed: string,
	resolution: number,
	upTo: string[],
	seaLevel?: number
): Promise<World> {
	const world = createWorld({ seed, extent: { ...GLOBE_EXTENT } });
	setStepParameter(world, 'height', 'resolution', resolution);
	if (seaLevel !== undefined) setStepParameter(world, 'landMask', 'seaLevel', seaLevel);
	for (const step of ['controlPoints', 'regions', ...upTo]) await runStep(world, step as never);
	return world;
}

function gridOf(world: World): CubeSphereGrid {
	const { grid } = world.fields.require(FIELD_LAND_MASK);
	if (!(grid instanceof CubeSphereGrid)) throw new Error('not on the cube-sphere');
	return grid;
}

describe('the land of a planet', () => {
	let worlds: World[];
	beforeAll(async () => {
		worlds = await Promise.all(
			['pole-1', 'pole-2', 'pole-3', 'pole-4', 'pole-5', 'pole-6'].map((seed) =>
				// Low seas, so some of so few planets have land all round a pole.
				planet(seed, 256, ['landMask'], 0.2)
			)
		);
	});

	it('has continents over a pole', () => {
		// The regions round the pole decide: where all are land, so is the pole.
		let polar = 0;
		for (const world of worlds) {
			const near: boolean[] = [];
			world.graphs.require(GRAPH_REGIONS).forEachNode((_id, a) => {
				if ((a as { site: Position }).site[1] > 74) near.push((a as { land: boolean }).land);
			});
			if (!near.every(Boolean)) continue;
			polar += 1;
			const grid = gridOf(world);
			const mask = world.fields.require(FIELD_LAND_MASK).data;
			for (let i = 0; i < grid.cellCount; i++)
				if (fromPole(grid, i) < 5) expect(mask[i], `${world.metadata.seed} ${i}`).toBe(1);
		}
		expect(polar).toBeGreaterThan(0);
	});

	it('steps no more across the edge of a face than within one', () => {
		for (const world of worlds) {
			const grid = gridOf(world);
			const potential = world.fields.require(FIELD_LAND_POTENTIAL).data;
			const perFace = grid.size * grid.size;
			let within = 0;
			let across = 0;
			for (let i = 0; i < grid.cellCount; i++)
				for (const d of SIDES) {
					const j = grid.neighbour(i, d);
					const step = Math.abs(potential[i]! - potential[j]!);
					if (Math.floor(i / perFace) === Math.floor(j / perFace)) within = Math.max(within, step);
					else across = Math.max(across, step);
				}
			expect(across).toBeGreaterThan(0);
			expect(across).toBeLessThanOrEqual(within);
		}
	});

	it('takes a land edit by hand on the region holding the pole', async () => {
		const world = await planet('pole-1', 256, ['landMask']);
		const grid = gridOf(world);
		const { data } = world.fields.require(FIELD_LAND_MASK);
		const graph = world.graphs.require(GRAPH_REGIONS);
		const ringOf = (id: string) =>
			(
				world.geometries.require(graph.getNodeAttribute(id, 'geometryId')) as {
					coordinates: Position[][];
				}
			).coordinates[0]!;
		const id = graph.findNode((node) => ringOf(node).some(([, y]) => y === 90))!;
		const cells: number[] = [];
		cellsInRing(grid, ringOf(id), (i) => cells.push(i));
		expect(cells.length).toBeGreaterThan(0);
		for (const i of cells) expect(fromPole(grid, i)).toBeLessThan(10);
		for (const land of [false, true, false]) {
			applyEditToWorld(world, { kind: 'overrideRegionLandState', regionId: id, land } as never);
			for (const i of cells) expect(data[i]).toBe(land ? 1 : 0);
		}
	});
});

describe('a strait at high latitude', () => {
	it('is as wide north to south as east to west', () => {
		const grid = cubeSphereGrid(256);
		// An island from 75 to 82 degrees, 0 to 50 east, in land from 70 to 88.
		const cells = new Int32Array(grid.cellCount);
		for (let i = 0; i < cells.length; i++) {
			const [lon, lat] = place(grid, i);
			if (lat < 70 || lat > 88) cells[i] = 0;
			else cells[i] = lat > 75 && lat < 82 && lon > 0 && lon < 50 ? 1 : 2;
		}
		const cuts = cutsFor([{ regions: [1], neck: 1, outline: 9 }], new Int32Array([-1, 0, 0]));
		const land = Float32Array.from(cells, (r) => (r > 0 ? 1 : 0));
		const raster = { cells, grid };
		const wanted = 2.4;
		const distance = straitDistance(raster, cuts);
		openStraits(land, raster, cuts, distance, straitReach(wanted, grid.cellSize));
		/** How far sea reaches either side of a place on the border, stepping along the ground. */
		const width = (lon: number, lat: number, east: number, north: number) => {
			const step = 0.02;
			let total = 0;
			for (const way of [1, -1])
				for (let d = step / 2; d < 5; d += step) {
					const y = lat + way * north * d;
					const x = lon + (way * east * d) / Math.cos((lat * Math.PI) / 180);
					if (land[grid.cellAt(x, y)]! > 0) break;
					total += step;
				}
			return total;
		};
		const eastWest: number[] = [];
		const northSouth: number[] = [];
		for (let lon = 15; lon <= 35; lon += 0.5) northSouth.push(width(lon, 75, 0, 1));
		for (let lat = 77; lat <= 80; lat += 0.1) eastWest.push(width(0, lat, 1, 0));
		const [a, b] = [median(eastWest), median(northSouth)];
		expect(Math.abs(a / b - 1)).toBeLessThan(0.2);
		expect(Math.abs(a / wanted - 1)).toBeLessThan(0.2);
	});
});

/**
 * A planet all land whose two plates meet along the meridians `lon` and
 * `lon + 180`, over both poles, and close on each other.
 */
async function collision(pole: Position): Promise<World> {
	const world = await planet('collision', 512, ['landMask', 'plates']);
	const regions = world.graphs.require(GRAPH_REGIONS);
	const plates = world.graphs.require(GRAPH_PLATES);
	const [east, west] = plates.nodes().sort() as [string, string];
	for (const id of plates.nodes()) if (id !== east && id !== west) plates.dropNode(id);
	regions.forEachNode((id, a) =>
		regions.mergeNodeAttributes(id, {
			land: true,
			plate: (a as { site: Position }).site[0] > 0 ? east : west
		})
	);
	const turning = { rotationRate: 2, density: 0.5 };
	plates.mergeNodeAttributes(east, { ...turning, pole });
	plates.mergeNodeAttributes(west, { ...turning, pole: [pole[0] + 180, -pole[1]] });
	await runStep(world, 'tectonics');
	return world;
}

function boundaryOf(world: World): number[] {
	const grid = gridOf(world);
	const cells = world.fields.require(FIELD_REGION_CELLS).data;
	const regions = world.graphs.require(GRAPH_REGIONS);
	const plateOf = regionOrder(regions).map((id) => regions.getNodeAttribute(id, 'plate') as string);
	const names = [...new Set(plateOf)];
	const plateAt = Int32Array.from(cells, (r) => (r < 0 ? -1 : names.indexOf(plateOf[r]!)));
	return [...acrossBoundary(grid, plateAt).entries()].filter(([, j]) => j >= 0).map(([i]) => i);
}

describe('plates on a planet', () => {
	it('raise one belt over a pole', async () => {
		// Turning about the place where the boundary meets the equator, they
		// close fastest at the poles.
		const world = await collision([0, 0]);
		const grid = gridOf(world);
		const uplift = world.fields.require(FIELD_TECTONICS).data;
		// Closer than a range's own massifs and passes lie to each other.
		const near = boundaryOf(world).filter((i) => fromPole(grid, i) < 5);
		expect(Math.min(...near.map((i) => fromPole(grid, i)))).toBeLessThan(3);
		expect(near.length).toBeGreaterThan(10);
		const total = near.reduce((sum, i) => sum + uplift[i]!, 0);
		for (const i of near) {
			const others = (total - uplift[i]!) / (near.length - 1);
			expect(uplift[i]!, `${place(grid, i)}`).toBeGreaterThan(0.8 * others);
		}
	});

	it('raise belts as wide at 75 degrees as at the equator', async () => {
		// Turning about the poles, they close all along the meridian.
		const world = await collision([0, -90]);
		const grid = gridOf(world);
		const uplift = world.fields.require(FIELD_TECTONICS).data;
		const boundary = boundaryOf(world).map((i) => place(grid, i));
		/** Ground distance at which the belt has fallen to half its height on the boundary. */
		const halfWidth = (from: number, to: number) => {
			const line = boundary.filter(([x, y]) => Math.abs(x) < 90 && y > from - 25 && y < to + 25);
			const bins = Array.from({ length: 60 }, () => ({ sum: 0, n: 0 }));
			for (let i = 0; i < grid.cellCount; i++) {
				const [x, y] = place(grid, i);
				if (y < from || y > to || Math.abs(x) * Math.cos((y * Math.PI) / 180) > 25) continue;
				if (Math.abs(x) > 90) continue;
				let d = Infinity;
				for (const [bx, by] of line) d = Math.min(d, arc(x, y, bx, by));
				const bin = bins[Math.floor(d / 0.5)];
				if (!bin) continue;
				bin.sum += uplift[i]!;
				bin.n += 1;
			}
			const profile = bins.map(({ sum, n }) => (n > 0 ? sum / n : NaN));
			const k = profile.findIndex((v) => v < profile[0]! / 2);
			expect(k).toBeGreaterThan(1);
			const [a, b] = [profile[k - 1]!, profile[k]!];
			return 0.5 * (k - 0.5 + (a - profile[0]! / 2) / (a - b));
		};
		const ratio = halfWidth(70, 80) / halfWidth(-5, 5);
		expect(Math.abs(ratio - 1)).toBeLessThan(0.15);
	});

	it('move by hand as they are told, a plate over a pole too', () => {
		const plate = { centroid: [40, 89.5] } as unknown as PlateAttributes;
		const moved = plateMotion(plate, 5, 90);
		expect(moved.speed).toBe(5);
		expect(arc(moved.pole[0], moved.pole[1], 40, 89.5)).toBeCloseTo(90, 2);
	});
});

describe('a volcano on a planet', () => {
	const grid = cubeSphereGrid(96);
	const corner = (Math.asin(1 / Math.sqrt(3)) * 180) / Math.PI;
	it.each([
		['on a corner of the cube', 45, corner],
		['on an edge between faces', 45, 10],
		['over a pole', 20, 89.8],
		['on the antimeridian', 179.9, -30]
	])('is round %s', (_where, lon, lat) => {
		const field = new Float32Array(grid.cellCount);
		const radius = 4;
		new Lattice(grid).splat(field, [lon, lat], radius, 1);
		let covered = 0;
		for (let i = 0; i < grid.cellCount; i++) {
			const d = arc(lon, lat, ...place(grid, i));
			const height = d <= CUTOFF * radius ? Math.exp(-((d / radius) ** 2)) : 0;
			expect(Math.abs(field[i]! - height)).toBeLessThan(2e-3);
			if (height > 0) covered += 1;
		}
		expect(covered).toBeGreaterThan(200);
	});
});
