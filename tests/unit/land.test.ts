import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import {
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	ISLAND_ARC,
	ISLAND_COASTAL,
	ISLAND_HOTSPOT
} from '../../src/lib/world/model/types.js';
import type { IslandOrigin, World } from '../../src/lib/world/model/types.js';
import { ScalarField } from '../../src/lib/world/fields/scalarField.js';
import {
	islandAt,
	islandOriginAt,
	landMaskWithIslands,
	signedLandWithIslands
} from '../../src/lib/world/generation/land.js';
import { signedLandField } from '../../src/lib/world/generation/steps/coastline.js';

const MASK_W = 12;
const MASK_H = 8;

/**
 * A small world: a continent over the western third of the mask, with its
 * potential, and islands at twice the mask's resolution, as the height grid
 * may be.
 */
function worldWith(
	islandCells: [number, number][],
	islandScale = 2,
	origin: number = ISLAND_HOTSPOT
): World {
	const world = createWorld({ seed: 'land-helper' });
	const extent = world.metadata.extent;
	const mask = new Float32Array(MASK_W * MASK_H);
	const potential = new Float32Array(MASK_W * MASK_H);
	for (let row = 0; row < MASK_H; row++) {
		for (let col = 0; col < MASK_W; col++) {
			const value = (3.5 - col) / 10;
			potential[row * MASK_W + col] = value;
			mask[row * MASK_W + col] = value > 0 ? 1 : 0;
		}
	}
	world.fields.set(
		FIELD_LAND_MASK,
		new ScalarField({ width: MASK_W, height: MASK_H, extent, data: mask })
	);
	world.fields.set(
		FIELD_LAND_POTENTIAL,
		new ScalarField({ width: MASK_W, height: MASK_H, extent, data: potential })
	);
	const width = MASK_W * islandScale;
	const height = MASK_H * islandScale;
	const islands = new Float32Array(width * height);
	for (const [row, col] of islandCells) islands[row * width + col] = origin;
	world.fields.set(FIELD_ISLANDS, new ScalarField({ width, height, extent, data: islands }));
	return world;
}

/** An island of 2 x 2 mask cells, well out to sea: 4 x 4 cells at twice the resolution. */
const ISLAND: [number, number][] = [];
for (let row = 6; row < 10; row++) for (let col = 16; col < 20; col++) ISLAND.push([row, col]);

describe('land with islands', () => {
	it('is the land mask, copied, where there is no island', () => {
		const world = worldWith([]);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const land = landMaskWithIslands(world, MASK_W, MASK_H);
		expect(Array.from(land)).toEqual(Array.from(mask.data));
		land[MASK_W - 1] = 1;
		expect(mask.data[MASK_W - 1]).toBe(0);
		expect(Array.from(signedLandWithIslands(world))).toEqual(
			Array.from(signedLandField(mask, world.fields.get(FIELD_LAND_POTENTIAL)))
		);
		// And when no islands field is stored at all.
		world.fields.delete(FIELD_ISLANDS);
		expect(Array.from(landMaskWithIslands(world, MASK_W, MASK_H))).toEqual(Array.from(mask.data));
	});

	it('marks island cells as land at the mask and the height resolutions', () => {
		const world = worldWith(ISLAND);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const fine = landMaskWithIslands(world, MASK_W * 2, MASK_H * 2);
		for (const [row, col] of ISLAND) expect(fine[row * MASK_W * 2 + col]).toBe(1);
		const coarse = landMaskWithIslands(world, MASK_W, MASK_H);
		for (let row = 0; row < MASK_H; row++) {
			for (let col = 0; col < MASK_W; col++) {
				const i = row * MASK_W + col;
				const island = row >= 3 && row < 5 && col >= 8 && col < 10;
				expect(coarse[i], `${row},${col}`).toBe(mask.data[i]! >= 0.5 || island ? 1 : 0);
			}
		}
	});

	it('gives a coast field positive exactly on land, leaving the continent’s coast as it was', () => {
		const world = worldWith(ISLAND);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const land = landMaskWithIslands(world, MASK_W, MASK_H);
		const signed = signedLandWithIslands(world);
		const plain = signedLandField(mask, world.fields.get(FIELD_LAND_POTENTIAL));
		for (let i = 0; i < signed.length; i++) {
			expect(signed[i]! > 0, `cell ${i}`).toBe(land[i] === 1);
			// The continent's shore, columns 3 and 4, is the mask's.
			if (i % MASK_W <= 5) expect(signed[i]).toBe(plain[i]);
		}
	});

	it('finds an island at a place on it or a cell away, and none farther out', () => {
		const world = worldWith(ISLAND);
		const { extent } = world.metadata;
		const at = (row: number, col: number): [number, number] => [
			extent.minX + ((col + 0.5) / (MASK_W * 2)) * (extent.maxX - extent.minX),
			extent.minY + ((row + 0.5) / (MASK_H * 2)) * (extent.maxY - extent.minY)
		];
		expect(islandAt(world, ...at(7, 17))).toBe(true);
		expect(islandAt(world, ...at(5, 15))).toBe(true);
		expect(islandAt(world, ...at(4, 17))).toBe(false);
		expect(islandAt(world, ...at(7, 21))).toBe(false);
		expect(islandAt(worldWith([]), ...at(7, 17))).toBe(false);
	});

	it('keeps each island’s origin and treats every origin as land', () => {
		const { extent } = createWorld({ seed: 'land-helper' }).metadata;
		const at = (row: number, col: number): [number, number] => [
			extent.minX + ((col + 0.5) / (MASK_W * 2)) * (extent.maxX - extent.minX),
			extent.minY + ((row + 0.5) / (MASK_H * 2)) * (extent.maxY - extent.minY)
		];
		for (const origin of [ISLAND_HOTSPOT, ISLAND_ARC, ISLAND_COASTAL] as IslandOrigin[]) {
			const world = worldWith(ISLAND, 2, origin);
			expect(islandOriginAt(world, ...at(7, 17))).toBe(origin);
			expect(islandOriginAt(world, ...at(4, 17))).toBeUndefined();
			expect(islandAt(world, ...at(7, 17))).toBe(true);
			expect(islandAt(world, ...at(5, 15), origin)).toBe(true);
			for (const other of [ISLAND_HOTSPOT, ISLAND_ARC, ISLAND_COASTAL] as IslandOrigin[]) {
				if (other !== origin) expect(islandAt(world, ...at(7, 17), other)).toBe(false);
			}
			const land = landMaskWithIslands(world, MASK_W, MASK_H);
			expect(land[3 * MASK_W + 8]).toBe(1);
			expect(signedLandWithIslands(world)[3 * MASK_W + 8]!).toBeGreaterThan(0);
		}
	});
});
