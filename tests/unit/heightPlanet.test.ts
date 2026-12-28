import { beforeAll, describe, expect, it } from 'vitest';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import type { FieldGrid } from '../../src/lib/world/fields/grid.js';
import { SIDES } from '../../src/lib/world/fields/directions.js';
import { computeHeight } from '../../src/lib/world/generation/height/computeHeight.js';
import type { HeightParams } from '../../src/lib/world/generation/height/types.js';
import { heightStep } from '../../src/lib/world/generation/steps/height.js';
import { GLOBE_EXTENT } from '../../src/lib/world/model/planetGrid.js';
import {
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	FIELD_SEDIMENT,
	FIELD_SKELETON_SHARE,
	ISLAND_COASTAL,
	ISLAND_HOTSPOT
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { createWorld } from '../../src/lib/world/model/world.js';
import { orderedSteps, runStep } from '../../src/lib/world/pipeline/pipeline.js';

const quantile = (values: number[], q: number): number =>
	values.slice().sort((a, b) => a - b)[Math.floor(q * (values.length - 1))]!;

/** Pairs of neighbours across each edge between two faces, and those within 5 cells of it, the same way round. */
function pairsAtEdges(size: number): Map<string, { across: number[][]; near: number[][] }> {
	const grid = cubeSphereGrid(size);
	const face = (i: number) => Math.floor(i / (size * size));
	const edges = new Map<string, { across: number[][]; near: number[][] }>();
	for (let i = 0; i < grid.cellCount; i++) {
		if (!grid.onEdge(i)) continue;
		for (const d of SIDES) {
			const j = grid.neighbour(i, d);
			if (face(j) === face(i)) continue;
			const key = [face(i), face(j)].sort().join('-');
			const edge = edges.get(key) ?? { across: [], near: [] };
			edges.set(key, edge);
			if (face(i) < face(j)) edge.across.push([i, j]);
			for (let k = 0; k < 5; k++)
				edge.near.push([i - k * grid.offsets[d]!, i - (k + 1) * grid.offsets[d]!]);
		}
	}
	return edges;
}

describe('the height of a planet', () => {
	let world: World;
	let grid: FieldGrid;
	let height: Float32Array;
	const data = (id: string) => world.fields.require(id).data as Float32Array;

	beforeAll(async () => {
		world = createWorld({ seed: 'bench-1', extent: GLOBE_EXTENT });
		for (const step of orderedSteps()) {
			await runStep(world, step.id);
			if (step.id === 'height') break;
		}
		({ grid } = world.fields.require(FIELD_HEIGHT));
		height = data(FIELD_HEIGHT);
	}, 240_000);

	const step = ([i, j]: number[]) => Math.abs(height[i!]! - height[j!]!);

	it('is continuous across every edge between faces', () => {
		expect(grid.spec).toEqual({ kind: 'cube', size: 384 });
		expect(height.every(Number.isFinite)).toBe(true);
		const edges = pairsAtEdges(384);
		expect(edges.size).toBe(12);
		for (const [name, { across, near }] of edges) {
			expect(across.length, name).toBe(384);
			const [over, beside] = [across.map(step), near.map(step)];
			for (const q of [0.5, 0.9])
				expect(quantile(over, q), `${name} at ${q}`).toBeLessThan(1.5 * quantile(beside, q) + 1);
		}
	});

	it('is continuous across the antimeridian and both poles', () => {
		const lon = (i: number) => grid.lonLatOf(i, [0, 0])[0];
		const lat = (i: number) => grid.lonLatOf(i, [0, 0])[1];
		const over: number[] = [];
		const beside: number[] = [];
		const atPoles = { over: [[], []] as number[][], beside: [[], []] as number[][] };
		for (let i = 0; i < grid.cellCount; i++) {
			const [x, y] = [lon(i), lat(i)];
			const pole = 90 - Math.abs(y) < 5;
			if (!pole && Math.abs(x) < 178) continue;
			for (const d of SIDES) {
				const j = grid.neighbour(i, d);
				if (j < i) continue;
				if (pole) {
					// Over the pole, longitude jumps by more than a quarter turn.
					const turn = Math.abs(((lon(j) - x + 540) % 360) - 180);
					atPoles[turn > 60 ? 'over' : 'beside'][y > 0 ? 0 : 1]!.push(step([i, j]));
				} else if (Math.abs(lat(j) - y) < 0.1) {
					(Math.sign(lon(j)) === Math.sign(x) ? beside : over).push(step([i, j]));
				}
			}
		}
		expect(over.length).toBeGreaterThan(300);
		for (const q of [0.5, 0.9])
			expect(quantile(over, q)).toBeLessThan(1.5 * quantile(beside, q) + 1);
		for (const end of [0, 1]) {
			expect(atPoles.over[end]!.length).toBeGreaterThan(3);
			expect(Math.max(...atPoles.over[end]!)).toBeLessThanOrEqual(
				Math.max(...atPoles.beside[end]!)
			);
		}
	});

	it('lets no coastal island touch the land mask’s land', () => {
		const islands = data(FIELD_ISLANDS);
		const mask = data(FIELD_LAND_MASK);
		let coastal = 0;
		let onEdges = 0;
		for (let i = 0; i < islands.length; i++) {
			if (islands[i] !== ISLAND_COASTAL) continue;
			coastal += 1;
			if (grid.onEdge(i)) onEdges += 1;
			for (let d = 1; d <= 8; d++) {
				const j = grid.neighbour(i, d);
				if (j >= 0) expect(mask[j]!, `cell ${i} beside ${j}`).toBeLessThan(0.5);
			}
			expect(SIDES.some((d) => islands[grid.neighbour(i, d)]! > 0)).toBe(true);
		}
		expect(coastal).toBeGreaterThan(100);
		expect(onEdges).toBeGreaterThan(0);
	});

	it('lays sediment across an edge between faces without a step', () => {
		const sediment = data(FIELD_SEDIMENT);
		const share = data(FIELD_SKELETON_SHARE);
		// Plains that sediment fills: off the mountains, with some on both cells.
		const filled = (pair: number[]) =>
			pair.every((i) => sediment[i]! > 0.1 && share[i] === 0 && height[i]! > 0);
		const thickness = ([i, j]: number[]) => Math.abs(sediment[i!]! - sediment[j!]!);
		const all = [...pairsAtEdges(384).values()];
		const over = all.flatMap(({ across }) => across.filter(filled).map(thickness));
		const beside = all.flatMap(({ near }) => near.filter(filled).map(thickness));
		expect(over.length).toBeGreaterThan(20);
		expect(quantile(over, 0.5)).toBeLessThanOrEqual(1.5 * quantile(beside, 0.5));
	});
});

describe('a small planet', () => {
	const size = 48;
	const grid = cubeSphereGrid(size);
	const sites = Float64Array.from([0, 0, 90, 10, 180, -20, -90, 5, 30, 70, -120, -65]);

	/** An ocean with volcanoes on the given cells. */
	function volcanoes(cells: number[], params: Partial<HeightParams> = {}, land: number[] = []) {
		const none = () => new Float32Array(grid.cellCount);
		const [hot, mask] = [none(), none()];
		for (const i of cells) hot[i] = 1;
		for (const i of land) mask[i] = 1;
		return computeHeight({
			seed: 'small-planet',
			extent: GLOBE_EXTENT,
			landMask: mask,
			landMaskWidth: grid.columns,
			landMaskHeight: grid.rows,
			params: {
				...(heightStep.defaultParams as HeightParams),
				resolution: 4 * size,
				maxDepth: 1000,
				hotspotRelief: 6000,
				hotspotIslands: true,
				coastalIslands: 0,
				...params
			},
			sites,
			regionsOnSphere: true,
			tectonics: none(),
			tectonicsWidth: grid.columns,
			tectonicsHeight: grid.rows,
			hotspotRelief: hot,
			sutureRelief: none(),
			intraplateWidth: grid.columns,
			intraplateHeight: grid.rows
		});
	}

	it('keeps an island on two faces, and drowns one of a single cell beside an edge', () => {
		// On the side of a face, away from its corners.
		const edges = Array.from({ length: grid.cellCount }, (_, i) => i).filter(
			(i) => grid.onEdge(i) && [1, 3, 6, 8].every((d) => grid.neighbour(i, d) >= 0)
		);
		const beyond = (i: number) =>
			SIDES.map((d) => grid.neighbour(i, d)).find(
				(j) => Math.floor(j / size ** 2) !== Math.floor(i / size ** 2)
			)!;
		for (const i of edges.filter((_, k) => k % 97 === 0)) {
			const both = volcanoes([i, beyond(i)]);
			expect([both.islands[i], both.islands[beyond(i)]]).toEqual([ISLAND_HOTSPOT, ISLAND_HOTSPOT]);
			expect(Math.min(both.data[i]!, both.data[beyond(i)]!)).toBeGreaterThan(0);
			const alone = volcanoes([i]);
			expect(alone.islands[i]).toBe(0);
			expect(alone.data[i]!).toBeLessThan(0);
		}
	});

	it('sums up each region over the cells nearest to its site, by their area', () => {
		const output = volcanoes([5, 6], {}, [100, 101, 102, 7000, 7001]);
		const towards = (lon: number, lat: number) => {
			const [l, p] = [(lon * Math.PI) / 180, (lat * Math.PI) / 180];
			return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
		};
		const at = Array.from({ length: sites.length / 2 }, (_, k) =>
			towards(sites[2 * k]!, sites[2 * k + 1]!)
		);
		const sums = at.map(() => ({ area: 0, sum: 0, min: Infinity, max: -Infinity }));
		for (let i = 0; i < grid.cellCount; i++) {
			const v = towards(...grid.lonLatOf(i, [0, 0]));
			const near = at.map((s) => s[0]! * v[0]! + s[1]! * v[1]! + s[2]! * v[2]!);
			const own = sums[near.indexOf(Math.max(...near))]!;
			own.area += grid.areaKm2(i);
			own.sum += output.data[i]! * grid.areaKm2(i);
			own.min = Math.min(own.min, output.data[i]!);
			own.max = Math.max(own.max, output.data[i]!);
		}
		sums.forEach(({ area, sum, min, max }, k) => {
			expect(output.regionMean[k]! / (sum / area)).toBeCloseTo(1, 4);
			expect(output.regionMin[k]).toBe(min);
			expect(output.regionMax[k]).toBe(max);
		});
	});
});
