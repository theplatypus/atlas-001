import { beforeAll, describe, expect, it } from 'vitest';
import { en } from '../../src/lib/i18n/en.js';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_ISLANDS,
	FIELD_LAND_MASK,
	ISLAND_ARC,
	ISLAND_COASTAL,
	ISLAND_HOTSPOT
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { describePlace } from '../../src/lib/editor/describe.js';
import { islandOriginLabel } from '../../src/lib/editor/placeDetails.js';

let world: World;

beforeAll(async () => {
	world = createWorld({ seed: 'islands-downstream', createdAt: '2026-12-06T00:00:00.000Z' });
	await runStale(world);
});

/** The centre of an islands cell, in world coordinates. */
function centreOf(index: number): [number, number] {
	const field = world.fields.get(FIELD_ISLANDS)!;
	const { extent, width, height } = field;
	const row = Math.floor(index / width);
	const col = index - row * width;
	return [
		extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX),
		extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY)
	];
}

describe('place details on islands', () => {
	it('names the origin of the island under the point', () => {
		const data = world.fields.get(FIELD_ISLANDS)!.data;
		for (const origin of [ISLAND_HOTSPOT, ISLAND_ARC, ISLAND_COASTAL]) {
			const index = data.findIndex((v) => Math.round(v) === origin);
			expect(index, `an island of origin ${origin}`).toBeGreaterThanOrEqual(0);
			const [lon, lat] = centreOf(index);
			expect(describePlace(world, lon, lat).here.island).toBe(origin);
		}
	});

	it('names none at sea or on the mainland', () => {
		const islands = world.fields.get(FIELD_ISLANDS)!;
		const mask = world.fields.get(FIELD_LAND_MASK)!;
		const sea = islands.data.findIndex((v) => v < 0.5);
		const [seaLon, seaLat] = centreOf(sea);
		if (mask.sample(seaLon, seaLat) < 0.5) {
			expect(describePlace(world, seaLon, seaLat).here.island).toBeUndefined();
		}
		let mainland = -1;
		for (let i = 0; i < islands.data.length && mainland < 0; i++) {
			const [lon, lat] = centreOf(i);
			if (islands.data[i]! < 0.5 && mask.sample(lon, lat) > 0.99) mainland = i;
		}
		expect(mainland).toBeGreaterThanOrEqual(0);
		const [lon, lat] = centreOf(mainland);
		expect(describePlace(world, lon, lat).here.island).toBeUndefined();
	});

	it('labels each origin', () => {
		expect(islandOriginLabel(ISLAND_HOTSPOT, en)).toBe('Hotspot volcano');
		expect(islandOriginLabel(ISLAND_ARC, en)).toBe('Island-arc volcano');
		expect(islandOriginLabel(ISLAND_COASTAL, en)).toBe('Drowned coastal relief');
	});
});
