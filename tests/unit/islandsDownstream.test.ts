import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, setStepParameter } from '../../src/lib/world/model/world.js';
import { runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_BIOME,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	FIELD_TEMPERATURE_SUMMER,
	GRAPH_COASTLINE,
	GRAPH_REGIONS,
	GRAPH_RIVERS,
	ISLAND_ARC,
	ISLAND_COASTAL,
	ISLAND_HOTSPOT
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';
import { resampleNearest } from '../../src/lib/world/generation/resample.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { DIRECTION_COL, DIRECTION_ROW } from '../../src/lib/world/generation/flow/types.js';
import { biomeByIndex } from '../../src/lib/world/biome/biomes.js';
import { pointInRing } from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import type { CoastlineNodeAttributes } from '../../src/lib/world/generation/steps/coastline.js';
import type { RiverNodeAttributes } from '../../src/lib/world/generation/steps/rivers.js';

/** 4-connected groups of the cells set in `cells`. */
function groups(cells: ArrayLike<number>, width: number, height: number, wrapX: boolean) {
	const seen = new Uint8Array(cells.length);
	const found: number[][] = [];
	for (let start = 0; start < cells.length; start++) {
		if (!cells[start] || seen[start]) continue;
		const group: number[] = [];
		const stack = [start];
		seen[start] = 1;
		while (stack.length > 0) {
			const i = stack.pop()!;
			group.push(i);
			const row = Math.floor(i / width);
			const col = i - row * width;
			for (const [dc, dr] of [
				[-1, 0],
				[1, 0],
				[0, -1],
				[0, 1]
			] as const) {
				let c = col + dc;
				const r = row + dr;
				if (r < 0 || r >= height) continue;
				if (c < 0 || c >= width) {
					if (!wrapX) continue;
					c = (c + width) % width;
				}
				const j = r * width + c;
				if (cells[j] && !seen[j]) {
					seen[j] = 1;
					stack.push(j);
				}
			}
		}
		found.push(group);
	}
	return found;
}

/** Cell centre in world coordinates. */
function centre(world: World, i: number, width: number, height: number): Position {
	const { extent } = world.metadata;
	return [
		extent.minX + (((i % width) + 0.5) / width) * (extent.maxX - extent.minX),
		extent.minY + ((Math.floor(i / width) + 0.5) / height) * (extent.maxY - extent.minY)
	];
}

/** Whether any of the 8 neighbours of a cell (or the cell) is set in `cells`. */
function touches(cells: ArrayLike<number>, i: number, width: number, height: number): boolean {
	const row = Math.floor(i / width);
	const col = i % width;
	for (let dr = -1; dr <= 1; dr++) {
		for (let dc = -1; dc <= 1; dc++) {
			const r = row + dr;
			const c = (col + dc + width) % width;
			if (r >= 0 && r < height && cells[r * width + c]! >= 0.5) return true;
		}
	}
	return false;
}

let world: World;
/** Islands on the height grid, not touching the land mask, each as its cells. */
let islands: number[][];
let gridWidth: number;
let gridHeight: number;
let mask: Float32Array;

beforeAll(async () => {
	world = createWorld({ seed: 'islands-downstream', createdAt: '2026-12-06T00:00:00.000Z' });
	setStepParameter(world, 'hotspots', 'count', 14);
	await runStale(world);
	const field = world.fields.require(FIELD_ISLANDS);
	gridWidth = field.width;
	gridHeight = field.height;
	const landMask = world.fields.require(FIELD_LAND_MASK);
	mask = resampleNearest(landMask.data, landMask.width, landMask.height, gridWidth, gridHeight);
	const wrapX = gridGeometry(world.metadata.extent, gridWidth, gridHeight).wrapX;
	islands = groups(field.data, gridWidth, gridHeight, wrapX).filter((cells) =>
		cells.every((i) => !touches(mask, i, gridWidth, gridHeight))
	);
}, 300_000);

describe('islands downstream', () => {
	it('has islands of every origin: hotspot, arc and coastal', () => {
		const origins = new Set(Array.from(world.fields.require(FIELD_ISLANDS).data, Math.round));
		for (const origin of [ISLAND_HOTSPOT, ISLAND_ARC, ISLAND_COASTAL]) {
			expect(origins.has(origin), `origin ${origin}`).toBe(true);
		}
	});

	it('has islands standing apart from the continents', () => {
		expect(islands.length).toBeGreaterThan(0);
		// The land mask and the height grid are the same grid in a new world.
		const landMask = world.fields.require(FIELD_LAND_MASK);
		expect([landMask.width, landMask.height]).toEqual([gridWidth, gridHeight]);
	});

	it('draws each island as a land polygon of its own, with a shoreline', () => {
		const graph = world.graphs.require(GRAPH_COASTLINE);
		const land = graph
			.filterNodes((_, a) => (a as CoastlineNodeAttributes).kind === 'land')
			.map((id) => graph.getNodeAttributes(id) as unknown as CoastlineNodeAttributes);
		for (const cells of islands) {
			const [x, y] = centre(world, cells[0]!, gridWidth, gridHeight);
			const owners = land.filter((a) => {
				const geometry = world.geometries.require(a.geometryId);
				if (geometry.type !== 'Polygon') return false;
				const [outer, ...holes] = geometry.coordinates as Position[][];
				return pointInRing(outer!, x, y) && !holes.some((hole) => pointInRing(hole, x, y));
			});
			expect(owners.length, `island at ${x}, ${y}`).toBe(1);
			const owner = owners[0]!;
			expect(owner.shoreLength).toBeGreaterThan(0);
			// Its own: no cell of the land mask lies inside it.
			const outer = (world.geometries.require(owner.geometryId).coordinates as Position[][])[0]!;
			for (let i = 0; i < mask.length; i++) {
				if (mask[i]! < 0.5) continue;
				const [cx, cy] = centre(world, i, gridWidth, gridHeight);
				expect(pointInRing(outer, cx, cy), `mask cell ${i}`).toBe(false);
			}
		}
	});

	it('gives island cells a land biome and a land climate', async () => {
		const biomes = world.fields.require(FIELD_BIOME);
		expect([biomes.width, biomes.height]).toEqual([gridWidth, gridHeight]);
		for (const cells of islands) {
			for (const i of cells) {
				expect(['ocean', 'seaIce'], `cell ${i}`).not.toContain(biomeByIndex(biomes.data[i]!).id);
			}
		}
		// The same cells just above and just below the sea: the land's seasons
		// and the sea's, from the elevation alone.
		const summer = Float32Array.from(world.fields.require(FIELD_TEMPERATURE_SUMMER).data);
		const stored = world.fields.require(FIELD_HEIGHT);
		const summerAt = async (metres: number) => {
			const data = Float32Array.from(stored.data);
			for (const cells of islands) for (const i of cells) data[i] = metres;
			world.fields.set(
				FIELD_HEIGHT,
				new ScalarField({ width: stored.width, height: stored.height, extent: stored.extent, data })
			);
			await runStep(world, 'climate');
			return Float32Array.from(world.fields.require(FIELD_TEMPERATURE_SUMMER).data);
		};
		const asLand = await summerAt(1);
		const asSea = await summerAt(-1);
		let difference = 0;
		let count = 0;
		for (const cells of islands) {
			for (const i of cells) {
				difference += Math.abs(asLand[i]! - asSea[i]!);
				count += 1;
			}
		}
		// Two metres of altitude make a hundredth of a degree; land and sea, far more.
		expect(difference / count).toBeGreaterThan(0.1);
		world.fields.set(FIELD_HEIGHT, stored);
		await runStep(world, 'climate');
		expect(world.fields.require(FIELD_TEMPERATURE_SUMMER).data).toEqual(summer);
	});

	it('drains every island to its own shore, and ends its rivers there', async () => {
		const direction = world.fields.require(FIELD_FLOW_DIRECTION);
		const { extent } = world.metadata;
		const cellSize = Math.max(
			(extent.maxX - extent.minX) / gridWidth,
			(extent.maxY - extent.minY) / gridHeight
		);
		const land = landFromElevation(world, gridWidth, gridHeight);
		const wrapX = gridGeometry(world.metadata.extent, gridWidth, gridHeight).wrapX;
		for (const cells of islands) {
			const own = new Set(cells);
			for (const start of cells) {
				// Downhill from any island cell, water stays on the island until it
				// reaches the sea.
				let i = start;
				for (let steps = 0; steps < cells.length + 1 && own.has(i); steps++) {
					const d = direction.data[i]!;
					expect(d, `cell ${i}`).toBeGreaterThan(0);
					const row = Math.floor(i / gridWidth) + DIRECTION_ROW[d]!;
					let col = (i % gridWidth) + DIRECTION_COL[d]!;
					if (wrapX) col = (col + gridWidth) % gridWidth;
					i = row * gridWidth + col;
				}
				expect(own.has(i), `cell ${start}`).toBe(false);
				expect(land[i], `cell ${start} drains to ${i}`).toBe(0);
			}
		}
		// Rivers: small catchments, so the islands carry some, and channels that
		// gather as soon; each ends at the sea, on its island's shore.
		const minCatchment = world.pipeline.stepParams.rivers!.minCatchment;
		const channelArea = world.pipeline.stepParams.flow!.channelArea;
		setStepParameter(world, 'rivers', 'minCatchment', 0.1);
		setStepParameter(world, 'flow', 'channelArea', 0.1);
		await runStale(world);
		const rivers = world.graphs.require(GRAPH_RIVERS);
		let islandRivers = 0;
		const islandCells = new Set(islands.flat());
		rivers.forEachNode((_, a) => {
			const node = a as unknown as RiverNodeAttributes;
			if (node.kind !== 'source') return;
			const col = Math.floor(
				((node.x - world.metadata.extent.minX) /
					(world.metadata.extent.maxX - world.metadata.extent.minX)) *
					gridWidth
			);
			const row = Math.floor(
				((node.y - world.metadata.extent.minY) /
					(world.metadata.extent.maxY - world.metadata.extent.minY)) *
					gridHeight
			);
			if (!islandCells.has(row * gridWidth + col)) return;
			islandRivers += 1;
			// Follow it down to its mouth.
			let id = _;
			for (let guard = 0; guard < 10000; guard++) {
				const out = rivers.outNeighbors(id);
				if (out.length === 0) break;
				id = out[0]!;
			}
			const mouth = rivers.getNodeAttributes(id) as unknown as RiverNodeAttributes;
			expect(mouth.into).toBe('sea');
			// At the shore: within a cell and a half of the island it rose on.
			const own = islands.find((cells) => cells.includes(row * gridWidth + col))!;
			const near = own.some((i) => {
				const [cx, cy] = centre(world, i, gridWidth, gridHeight);
				return Math.hypot(cx - mouth.x, cy - mouth.y) <= 1.5 * cellSize;
			});
			expect(near, `mouth ${id}`).toBe(true);
		});
		expect(islandRivers).toBeGreaterThan(0);
		setStepParameter(world, 'rivers', 'minCatchment', minCatchment);
		setStepParameter(world, 'flow', 'channelArea', channelArea);
		await runStale(world);
	});

	it('leaves the regions’ land and the land mask as they are with islands off', async () => {
		const landMask = Float32Array.from(world.fields.require(FIELD_LAND_MASK).data);
		const regions = world.graphs.require(GRAPH_REGIONS);
		const landOf = new Map(regions.mapNodes((id, a) => [id, a.land] as const));
		setStepParameter(world, 'height', 'hotspotIslands', false);
		await runStale(world);
		// Coastal islands do not hang on the switch: only they are left.
		expect(
			world.fields.require(FIELD_ISLANDS).data.every((v) => v === 0 || v === ISLAND_COASTAL)
		).toBe(true);
		setStepParameter(world, 'height', 'coastalIslands', 0);
		await runStale(world);
		expect(world.fields.require(FIELD_ISLANDS).data.every((v) => v === 0)).toBe(true);
		expect(world.fields.require(FIELD_LAND_MASK).data).toEqual(landMask);
		const after = world.graphs.require(GRAPH_REGIONS);
		expect(new Map(after.mapNodes((id, a) => [id, a.land] as const))).toEqual(landOf);
	}, 300_000);
});
