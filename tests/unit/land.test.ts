import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import {
	FIELD_HEIGHT,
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
	landFromElevation,
	potentialWithLand,
	signedLand
} from '../../src/lib/world/generation/land.js';
import { signedLandField } from '../../src/lib/world/generation/steps/coastline.js';

const MASK_W = 12;
const MASK_H = 8;

/** The island's cells on the mask's grid, which the elevation shares. */
const ISLAND_ON_MASK: [number, number][] = [
	[3, 8],
	[3, 9],
	[4, 8],
	[4, 9]
];

/**
 * A small world: a continent over the western third of the mask, with its
 * potential, and an elevation on the same grid, 100 m on the mask's land and
 * -100 m at sea, raised to 50 m over `raised` cells. The islands field, which
 * only records origins, is at twice the resolution.
 */
function worldWith(
	islandCells: [number, number][],
	islandScale = 2,
	origin: number = ISLAND_HOTSPOT,
	raised: [number, number][] = islandCells.length ? ISLAND_ON_MASK : []
): World {
	const world = createWorld({ seed: 'land-helper' });
	const extent = world.metadata.extent;
	const mask = new Float32Array(MASK_W * MASK_H);
	const potential = new Float32Array(MASK_W * MASK_H);
	const elevation = new Float32Array(MASK_W * MASK_H);
	for (let row = 0; row < MASK_H; row++) {
		for (let col = 0; col < MASK_W; col++) {
			const value = (3.5 - col) / 10;
			potential[row * MASK_W + col] = value;
			mask[row * MASK_W + col] = value > 0 ? 1 : 0;
			elevation[row * MASK_W + col] = value > 0 ? 100 : -100;
		}
	}
	for (const [row, col] of raised) elevation[row * MASK_W + col] = 50;
	const field = (data: Float32Array) =>
		new ScalarField({ width: MASK_W, height: MASK_H, extent, data });
	world.fields.set(FIELD_LAND_MASK, field(mask));
	world.fields.set(FIELD_LAND_POTENTIAL, field(potential));
	world.fields.set(FIELD_HEIGHT, field(elevation));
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

describe('land from the elevation', () => {
	it('is the land mask where nothing is raised out of the sea', () => {
		const world = worldWith([]);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const potential = world.fields.require(FIELD_LAND_POTENTIAL);
		expect(Array.from(landFromElevation(world, MASK_W, MASK_H))).toEqual(Array.from(mask.data));
		expect(Array.from(signedLand(world))).toEqual(Array.from(signedLandField(mask, potential)));
		expect(potentialWithLand(world)).toBe(potential.data);
	});

	it('marks raised cells as land on its own grid and on a finer one', () => {
		const world = worldWith(ISLAND);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const land = landFromElevation(world, MASK_W, MASK_H);
		for (let row = 0; row < MASK_H; row++) {
			for (let col = 0; col < MASK_W; col++) {
				const i = row * MASK_W + col;
				const island = row >= 3 && row < 5 && col >= 8 && col < 10;
				expect(land[i], `${row},${col}`).toBe(mask.data[i]! >= 0.5 || island ? 1 : 0);
			}
		}
		const fine = landFromElevation(world, MASK_W * 2, MASK_H * 2);
		for (const [row, col] of ISLAND) expect(fine[row * MASK_W * 2 + col]).toBe(1);
	});

	it('gives a coast field positive exactly on land, leaving the continent’s coast as it was', () => {
		const world = worldWith(ISLAND);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const land = landFromElevation(world, MASK_W, MASK_H);
		const signed = signedLand(world);
		const plain = signedLandField(mask, world.fields.get(FIELD_LAND_POTENTIAL));
		const potential = potentialWithLand(world)!;
		for (let i = 0; i < signed.length; i++) {
			expect(signed[i]! > 0, `cell ${i}`).toBe(land[i] === 1);
			expect(potential[i]! > 0, `potential at cell ${i}`).toBe(land[i] === 1);
			// The continent's shore, columns 3 and 4, is the mask's.
			if (i % MASK_W <= 5) expect(signed[i]).toBe(plain[i]);
		}
	});

	it('treats any ground above the sea as land, island or not', () => {
		// Raised by the height, but recorded as no island of any origin.
		const world = worldWith([], 2, ISLAND_HOTSPOT, ISLAND_ON_MASK);
		const land = landFromElevation(world, MASK_W, MASK_H);
		const signed = signedLand(world);
		for (const [row, col] of ISLAND_ON_MASK) {
			expect(land[row * MASK_W + col]).toBe(1);
			expect(signed[row * MASK_W + col]!).toBeGreaterThan(0);
		}
	});

	it('holds the coast field’s sign to the elevation', () => {
		const world = worldWith([]);
		const elevation = world.fields.require(FIELD_HEIGHT);
		// A mask land cell the elevation holds under the sea is sea.
		elevation.data[2 * MASK_W + 1] = -5;
		expect(landFromElevation(world, MASK_W, MASK_H)[2 * MASK_W + 1]).toBe(0);
		expect(signedLand(world)[2 * MASK_W + 1]!).toBeLessThan(0);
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
			const land = landFromElevation(world, MASK_W, MASK_H);
			expect(land[3 * MASK_W + 8]).toBe(1);
			expect(signedLand(world)[3 * MASK_W + 8]!).toBeGreaterThan(0);
		}
	});
});
