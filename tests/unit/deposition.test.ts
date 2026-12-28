import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { orderedSteps, runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_BIOME,
	FIELD_DELTA_LAND,
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	FIELD_PRECLIMATE_RUNOFF,
	FIELD_SEDIMENT,
	FIELD_SKELETON_SHARE,
	FIELD_SKELETON_TARGET,
	GRAPH_COASTLINE,
	GRAPH_REGIONS,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { createWorldDetail, snapshotForDetail } from '../../src/lib/world/detail/index.js';
import { biomeByIndex } from '../../src/lib/world/biome/biomes.js';
import type { FieldGrid } from '../../src/lib/world/fields/grid.js';
import { LonLatGrid } from '../../src/lib/world/fields/lonLatGrid.js';
import {
	DELIVERY,
	deposit,
	findBasins,
	LOBE_DEPTH,
	LOBE_REACH,
	routeSediment
} from '../../src/lib/world/generation/height/deposition.js';
import type { DepositionInput } from '../../src/lib/world/generation/height/deposition.js';
import type { CoastlineNodeAttributes } from '../../src/lib/world/generation/steps/coastline.js';
import { pointInRing } from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { cross, dot, lonLatOf } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import type { Vector } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import { placeOf } from '../../src/lib/world/skeleton/space.js';
import { burnValleys } from '../../src/lib/world/skeleton/burn.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import { riversOf } from './helpers/riverNetwork.js';

/** A world up to its height stage, with "Deposition" at `deposition`. */
async function raised(preset: string, seed: string, deposition?: number): Promise<World> {
	const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
	const world = createWorld({ seed, extent });
	if (deposition !== undefined) setStepParameter(world, 'height', 'deposition', deposition);
	for (const step of orderedSteps()) {
		await runStep(world, step.id);
		if (step.id === 'height') break;
	}
	return world;
}

/** What the kernel reads, from a world whose height took no sediment. */
function inputOf(world: World, deposition = 1): DepositionInput {
	const height = world.fields.require(FIELD_HEIGHT);
	const runoff = world.fields.require(FIELD_PRECLIMATE_RUNOFF);
	const data = (id: string) => world.fields.require(id).data as Float32Array;
	return {
		grid: height.grid,
		elevation: height.data as Float32Array,
		mask: data(FIELD_LAND_MASK),
		target: data(FIELD_SKELETON_TARGET),
		share: data(FIELD_SKELETON_SHARE),
		curves: skeletonCurves(
			world.graphs.require(GRAPH_SKELETON_VALLEYS),
			world.graphs.require(GRAPH_SKELETON_RIDGES)
		),
		runoff: { data: runoff.data as Float32Array, grid: runoff.grid },
		deposition
	};
}

const areaIn =
	({ grid }: DepositionInput) =>
	(i: number): number =>
		grid.areaKm2(i);

/** 8-connected groups of the cells set in `cells`. */
function groups(cells: ArrayLike<number>, grid: FieldGrid): number[][] {
	const seen = new Set<number>();
	const found: number[][] = [];
	for (let start = 0; start < cells.length; start++) {
		if (!cells[start] || seen.has(start)) continue;
		const group = [start];
		seen.add(start);
		for (let k = 0; k < group.length; k++) {
			for (const j of around(group[k]!, 1, grid)) {
				if (!cells[j] || seen.has(j)) continue;
				seen.add(j);
				group.push(j);
			}
		}
		found.push(group);
	}
	return found;
}

/** The cells within `reach` steps of one, itself included: on a raster, within as many rows and columns. */
function around(i: number, reach: number, grid: FieldGrid): number[] {
	const found = new Set([i]);
	let last = [i];
	for (let step = 0; step < reach; step++) {
		const next: number[] = [];
		for (const from of last) {
			for (let d = 1; d <= 8; d++) {
				const j = grid.neighbour(from, d);
				if (j < 0 || found.has(j)) continue;
				found.add(j);
				next.push(j);
			}
		}
		last = next;
	}
	return [...found];
}

const WORLDS = [
	['region', 'bench-1'],
	['region', 'bench-3'],
	['continent', 'bench-1'],
	['planet', 'bench-1']
] as const;

describe.each(WORLDS)('sediment (%s %s)', (preset, seed) => {
	let bare: World;
	let input: DepositionInput;
	let filled: World;
	let sediment: Float32Array;
	let lobes: ArrayLike<number>;

	beforeAll(async () => {
		[bare, filled] = [await raised(preset, seed, 0), await raised(preset, seed)];
		input = inputOf(bare);
		sediment = filled.fields.require(FIELD_SEDIMENT).data as Float32Array;
		lobes = filled.fields.require(FIELD_DELTA_LAND).data;
	});

	it('is on by default, and accounted for', () => {
		const { budget, sediment: laid } = deposit(input);
		expect(laid).toEqual(sediment);
		const area = areaIn(input);
		let supplied = 0;
		let settled = 0;
		let built = 0;
		for (let i = 0; i < laid.length; i++) {
			if (input.elevation[i]! > 0) {
				supplied += DELIVERY * Math.max(0, input.target[i]! - input.elevation[i]!) * area(i);
			}
			if (lobes[i]! > 0) built += laid[i]! * area(i);
			else settled += laid[i]! * area(i);
		}
		expect(supplied).toBeGreaterThan(0);
		expect(budget.supplied / supplied).toBeCloseTo(1, 5);
		expect(budget.settled / settled).toBeCloseTo(1, 4);
		expect(budget.lobes / built).toBeCloseTo(1, 4);
		const out = settled + built + budget.exported;
		expect(Math.abs(out / supplied - 1)).toBeLessThan(0.01);
		expect(budget.exported).toBeGreaterThan(0);
	});

	it('only raises the ground, by the thickness it stores, and no sea but its lobes', () => {
		const after = filled.fields.require(FIELD_HEIGHT).data;
		let most = 0;
		for (let i = 0; i < after.length; i++) {
			expect(sediment[i]!).toBeGreaterThanOrEqual(0);
			most = Math.max(most, Math.abs(after[i]! - sediment[i]! - input.elevation[i]!));
			if (input.elevation[i]! <= 0 && !(lobes[i]! > 0)) expect(sediment[i]).toBe(0);
		}
		// Rounding of the stored 32-bit heights.
		expect(most).toBeLessThan(0.01);
	});

	it('follows the rivers’ valleys', () => {
		const { receiver } = routeSediment(input);
		const { curves, grid } = input;
		const { valleys } = curves;
		const { cells } = burnValleys(curves, grid);
		const area = areaIn(input);
		const byValley = new Map<number, Set<number>>();
		cells.forEach((path, c) => byValley.set(c, new Set(path)));
		// The valley another runs into: the one that crosses its last cell.
		const parentAt = (c: number, i: number): boolean =>
			cells.some((_path, other) => other !== c && byValley.get(other)!.has(i));
		let kept = 0;
		let count = 0;
		cells.forEach((path, c) => {
			const mouth = valleys.offsets[c]!;
			if (path.length < 2 || valleys.area[mouth]! < 20 * area(path[0]!)) return;
			const own = byValley.get(c)!;
			for (const i of path.slice(0, -1)) {
				if (input.elevation[i]! <= 0) continue;
				count += 1;
				const j = receiver[i]!;
				if (j >= 0 && (own.has(j) || parentAt(c, j))) kept += 1;
			}
		});
		expect(count).toBeGreaterThan(50);
		expect(kept / count).toBeGreaterThanOrEqual(0.9);
	});

	it('fills no hollow above its rim', () => {
		const { basins } = findBasins(routeSediment(input), input.elevation);
		const after = filled.fields.require(FIELD_HEIGHT).data;
		expect(basins.length).toBeGreaterThan(0);
		for (const { cells, spill } of basins) {
			for (const i of cells) {
				if (sediment[i]! > 0) expect(after[i]!).toBeLessThanOrEqual(spill + 0.01);
			}
		}
	});

	it('fills each hollow to its rim, or lets nothing past it', () => {
		const routing = routeSediment(input);
		const { basins } = findBasins(routing, input.elevation);
		const after = filled.fields.require(FIELD_HEIGHT).data;
		const open = basins.filter(({ cells, spill }) => after[cells[0]!]! < spill - 0.05);
		expect(open.length).toBeGreaterThan(0);
		// With rock worn only from the ground above the hollows still open,
		// all of it must come to rest on the way there or in them.
		const above = new Uint8Array(input.elevation.length);
		for (const { exit } of open) above[exit] = 1;
		for (let k = 0; k < routing.reached; k++) {
			const i = routing.order[k]!;
			const j = routing.receiver[i]!;
			if (j >= 0 && above[j]) above[i] = 1;
		}
		const target = input.target.map((t, i) => (above[i] ? t : 0));
		const { budget } = deposit({ ...input, target });
		expect(budget.supplied).toBeGreaterThan(0);
		expect(budget.settled / budget.supplied).toBeCloseTo(1, 6);
		expect(budget.exported / budget.supplied).toBeCloseTo(0, 6);
	});

	it('leaves the regions and the land mask alone', () => {
		expect(filled.fields.require(FIELD_LAND_MASK).data).toEqual(input.mask);
		const landOf = (world: World) =>
			new Map(world.graphs.require(GRAPH_REGIONS).mapNodes((id, a) => [id, a.land] as const));
		expect(landOf(filled)).toEqual(landOf(bare));
	});

	it('builds lobes off the coast, of two cells or more, above the sea', () => {
		const after = filled.fields.require(FIELD_HEIGHT).data;
		const { mask } = input;
		const { grid } = input;
		// Counted on the ground on a planet, where cells are narrower in places.
		const reach = grid instanceof LonLatGrid ? LOBE_REACH : 1.5 * LOBE_REACH;
		const found = groups(lobes, grid);
		expect(found.length).toBeGreaterThan(0);
		for (const cells of found) {
			expect(cells.length).toBeGreaterThanOrEqual(2);
			for (const i of cells) {
				expect(after[i]!).toBeGreaterThan(0);
				expect(input.elevation[i]!).toBeLessThanOrEqual(0);
				expect(input.elevation[i]!).toBeGreaterThanOrEqual(-LOBE_DEPTH);
				// Islands keep their channel.
				for (const j of around(i, 1, grid)) {
					if (input.elevation[j]! > 0) expect(mask[j]!).toBeGreaterThanOrEqual(0.5);
				}
				const coast = around(i, reach, grid).filter((j) => mask[j]! >= 0.5);
				expect(coast.some((j) => grid.cellsApart(i, j) <= Math.SQRT2 * LOBE_REACH)).toBe(true);
			}
		}
	});

	it('builds each lobe with no more than its drainage brought to the sea', () => {
		const { receiver, order, reached } = routeSediment(input);
		const { elevation, target } = input;
		const { grid } = input;
		const area = areaIn(input);
		const load = new Float64Array(elevation.length);
		for (let k = reached - 1; k >= 0; k--) {
			const i = order[k]!;
			if (elevation[i]! <= 0) continue;
			const own = DELIVERY * Math.max(0, target[i]! - elevation[i]!) * area(i);
			load[i] = load[i]! + own;
			if (receiver[i]! >= 0) load[receiver[i]!] = load[receiver[i]!]! + load[i]!;
		}
		for (const cells of groups(lobes, grid)) {
			let volume = 0;
			const feeding = new Set<number>();
			for (const i of cells) {
				volume += sediment[i]! * area(i);
				for (const j of around(i, 1, grid)) if (elevation[j]! <= 0) feeding.add(j);
			}
			let brought = 0;
			for (const j of feeding) brought += load[j]!;
			expect(volume).toBeLessThanOrEqual(brought);
		}
	});

	it('builds none where the sea is too deep', () => {
		const deep = Float32Array.from(input.elevation, (e) => (e <= 0 ? Math.min(e, -130) : e));
		const { deltaLand, budget } = deposit({ ...input, elevation: deep });
		expect(deltaLand.every((v) => v === 0)).toBe(true);
		expect(budget.lobes).toBe(0);
	});

	it('is nothing at 0', () => {
		expect(bare.fields.require(FIELD_SEDIMENT).data.every((v) => v === 0)).toBe(true);
		expect(bare.fields.get(FIELD_DELTA_LAND)).toBeUndefined();
	});
});

/** The cell three cells to one side of a line from one cell towards another, or -1 off the grid. */
function threeAside(grid: FieldGrid, at: number, far: number, side: number): number {
	if (grid instanceof LonLatGrid) {
		const { columns: width, rows: height } = grid;
		const dx = (far % width) - (at % width);
		const dy = ((far / width) | 0) - ((at / width) | 0);
		const length = Math.hypot(dx, dy) || 1;
		const col = Math.round((at % width) - (side * 3 * dy) / length);
		const row = Math.round(((at / width) | 0) + (side * 3 * dx) / length);
		return col < 0 || row < 0 || col >= width || row >= height ? -1 : row * width + col;
	}
	const towards = (i: number): Vector => {
		const [lon, lat] = grid.lonLatOf(i, [0, 0]);
		return [...placeOf(lon, lat, [0, 0, 0])] as Vector;
	};
	const [from, to] = [towards(at), towards(far)];
	const square = cross(from, to);
	const length = Math.sqrt(dot(square, square)) || 1;
	const step = (side * 3 * grid.cellSize * Math.PI * Math.sqrt(dot(from, from))) / (180 * length);
	return grid.cellAt(
		...lonLatOf([
			from[0] + square[0] * step,
			from[1] + square[1] * step,
			from[2] + square[2] * step
		])
	);
}

/** Of the big valleys leaving the mountains onto open land, how many lay a fan there. */
function fans(world: World, input: DepositionInput): { fans: number; valleys: number } {
	const { grid, elevation, target, share, curves } = input;
	const sediment = world.fields.require(FIELD_SEDIMENT).data;
	const { receiver, order, reached } = routeSediment(input);
	const { cells } = burnValleys(curves, grid);
	const { valleys } = curves;
	const area = areaIn(input);
	const outlets = new Set<string>();
	world.graphs.require(GRAPH_SKELETON_VALLEYS).forEachNode((_id, a) => {
		if (a.outlet) outlets.add(`${a.x},${a.y}`);
	});
	// What was cut above each cell, on average, m.
	const cut = Float64Array.from(target, (t, i) => Math.max(0, t - elevation[i]!));
	const count = new Float64Array(cut.length).fill(1);
	for (let k = reached - 1; k >= 0; k--) {
		const i = order[k]!;
		const j = receiver[i]!;
		if (j < 0) continue;
		cut[j] = cut[j]! + cut[i]!;
		count[j] = count[j]! + count[i]!;
	}
	const seen = new Set<number>();
	const result = { fans: 0, valleys: 0 };
	cells.forEach((path, c) => {
		const mouth = valleys.offsets[c]!;
		const exit = path.at(-1);
		if (exit === undefined || seen.has(exit) || elevation[exit]! <= 0) return;
		if (!outlets.has(`${valleys.x[mouth]},${valleys.y[mouth]}`)) return;
		if (valleys.area[mouth]! < 50 * area(exit)) return;
		seen.add(exit);
		if (cut[exit]! / count[exit]! < 100) return;
		const run = [exit];
		for (let j = receiver[exit]!; run.length < 7 && j >= 0 && elevation[j]! > 0; j = receiver[j]!)
			run.push(j);
		if (run.length < 7 || run.slice(1).some((i) => share[i]! > 0)) return;
		result.valleys += 1;
		const isFan = (k: number): boolean => {
			const [at, far] = [run[k]!, run[k + 5]!];
			const beside = (side: number): number => {
				const j = threeAside(grid, at, far, side);
				// The plain alone: a mountainside is not across its path.
				return j < 0 || share[j]! > 0 ? 0 : sediment[j]!;
			};
			return (
				sediment[at]! > sediment[far]! && sediment[at]! > beside(1) && sediment[at]! > beside(-1)
			);
		};
		if (isFan(0) || isFan(1)) result.fans += 1;
	});
	return result;
}

describe('fans at the mountain front', () => {
	it.each([
		['region', ['bench-1', 'bench-2', 'bench-3']],
		['continent', ['bench-1', 'bench-2', 'bench-3']],
		// Apart, not together: a planet has valleys enough to be judged alone.
		['planet', ['bench-1']],
		['planet', ['bench-2']]
	] as const)(
		'stand where many big valleys leave the mountains (%s, %j)',
		async (preset, seeds) => {
			const total = { fans: 0, valleys: 0 };
			for (const seed of seeds) {
				const found = fans(await raised(preset, seed), inputOf(await raised(preset, seed, 0)));
				total.fans += found.fans;
				total.valleys += found.valleys;
			}
			expect(total.valleys).toBeGreaterThan(10);
			expect(total.fans / total.valleys).toBeGreaterThanOrEqual(0.4);
		},
		240_000
	);
});

describe('sediment cover', () => {
	it('lies over less than a tenth of a planet’s land', async () => {
		const world = await raised('planet', 'bench-1');
		const elevation = world.fields.require(FIELD_HEIGHT).data;
		const sediment = world.fields.require(FIELD_SEDIMENT).data;
		let land = 0;
		let covered = 0;
		for (let i = 0; i < elevation.length; i++) {
			if (elevation[i]! <= 0) continue;
			land += 1;
			if (sediment[i]! > 1) covered += 1;
		}
		expect(covered / land).toBeGreaterThan(0.01);
		expect(covered / land).toBeLessThan(0.1);
	});
});

describe('a delta lobe downstream', () => {
	let world: World;
	let width: number;
	let height: number;
	let grid: FieldGrid;
	let lobes: ArrayLike<number>;
	const cellOf = ({ x, y }: { x: number; y: number }): number => {
		const { minX, minY, maxX, maxY } = world.metadata.extent;
		const row = Math.min(height - 1, Math.floor(((y - minY) / (maxY - minY)) * height));
		return row * width + Math.min(width - 1, Math.floor(((x - minX) / (maxX - minX)) * width));
	};

	beforeAll(async () => {
		const extent = WORLD_PRESETS.find((p) => p.id === 'region')!.extent;
		world = createWorld({ seed: 'bench-2', extent });
		await runStale(world);
		const field = world.fields.require(FIELD_DELTA_LAND);
		({ width, height, grid } = field);
		lobes = field.data;
	});

	it('lies inside the coastline, with a land biome', () => {
		const { extent } = world.metadata;
		const land = world.graphs
			.require(GRAPH_COASTLINE)
			.mapNodes((_id, a) => a as unknown as CoastlineNodeAttributes)
			.filter((a) => a.kind === 'land')
			.map((a) => world.geometries.require(a.geometryId).coordinates as Position[][]);
		const biomes = world.fields.require(FIELD_BIOME);
		expect([biomes.width, biomes.height]).toEqual([width, height]);
		let count = 0;
		for (let i = 0; i < lobes.length; i++) {
			if (!(lobes[i]! > 0)) continue;
			count += 1;
			const x = extent.minX + (((i % width) + 0.5) / width) * (extent.maxX - extent.minX);
			const y = extent.minY + ((((i / width) | 0) + 0.5) / height) * (extent.maxY - extent.minY);
			const inside = land.some(
				([outer, ...holes]) =>
					pointInRing(outer!, x, y) && !holes.some((hole) => pointInRing(hole, x, y))
			);
			expect(inside, `lobe cell at ${x}, ${y}`).toBe(true);
			expect(['ocean', 'seaIce']).not.toContain(biomeByIndex(biomes.data[i]!).id);
		}
		expect(count).toBeGreaterThan(20);
	});

	it('carries the rivers that reach it on to its own shore', () => {
		const rivers = riversOf(world);
		const elevation = world.fields.require(FIELD_HEIGHT).data;
		let crossing = 0;
		rivers.forEachNode((id, node) => {
			if (node.kind !== 'mouth' || node.into !== 'sea') return;
			const m = /^rv_r(\d+)c(\d+)$/.exec(id);
			const own = m ? Number(m[1]) * width + Number(m[2]) : cellOf(node);
			if (!(lobes[own]! > 0)) return;
			crossing += 1;
			// Drawn where the ground meets the sea: a sea cell touches the mouth's.
			const shore = around(cellOf(node), 1, grid);
			expect(shore.some((j) => elevation[j]! <= 0)).toBe(true);
			expect(shore.some((j) => lobes[j]! > 0)).toBe(true);
		});
		expect(crossing).toBeGreaterThan(5);
	});

	it('meets the mountains without a step at close zoom', () => {
		const detail = createWorldDetail(snapshotForDetail(world));
		const sediment = world.fields.require(FIELD_SEDIMENT).data;
		const share = world.fields.require(FIELD_SKELETON_SHARE).data;
		const { minX, minY, maxX, maxY } = world.metadata.extent;
		const at = (i: number): Position => [
			minX + (((i % width) + 0.5) / width) * (maxX - minX),
			minY + ((((i / width) | 0) + 0.5) / height) * (maxY - minY)
		];
		let edges = 0;
		for (let i = 0; i < sediment.length && edges < 40; i++) {
			if (sediment[i]! < 40 || share[i]! > 0 || lobes[i]! > 0) continue;
			for (const j of [i - 2, i + 2, i - 2 * width, i + 2 * width]) {
				if (!(share[j]! > 0) || !(world.fields.require(FIELD_HEIGHT).data[j]! > 50)) continue;
				edges += 1;
				const [ax, ay] = at(i);
				const [bx, by] = at(j);
				let last = detail.elevation(ax, ay, 3);
				// Some tens of metres a step: a valley wall climbs under 20 over that,
				// where a ledge of the sediment here is 40 or more.
				for (let k = 1; k <= 2000; k++) {
					const t = k / 2000;
					const e = detail.elevation(ax + (bx - ax) * t, ay + (by - ay) * t, 3);
					expect(Math.abs(e - last), `cell ${i} to ${j}`).toBeLessThan(25);
					last = e;
				}
			}
		}
		expect(edges).toBeGreaterThan(10);
	});
});
