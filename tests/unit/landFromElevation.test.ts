import { describe, expect, it } from 'vitest';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_BIOME_MAP,
	ARTIFACT_COASTLINE,
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_HEIGHT,
	ARTIFACT_HOTSPOTS,
	ARTIFACT_LAND_MASK,
	ARTIFACT_REGIONS,
	FIELD_BIOME,
	FIELD_DELTA_LAND,
	FIELD_HEIGHT,
	FIELD_ISLANDS,
	FIELD_LAKES,
	FIELD_LAND_MASK,
	FIELD_LAND_POTENTIAL,
	FIELD_REGION_CELLS,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import { biomeByIndex } from '../../src/lib/world/biome/biomes.js';
import type { RiverNodeAttributes } from '../../src/lib/world/generation/steps/rivers.js';
import { buildArtifactDependents } from '../../src/lib/world/pipeline/registry.js';
import type { World } from '../../src/lib/world/model/types.js';

/**
 * The elevation keeps the land mask's plan: every mask cell stands above the
 * sea, and nothing else does but the islands and the delta lobes. This is what lets every stage
 * after the height read land from the elevation alone.
 */
function planKept(world: World): { maskBelow: number; strayAbove: number } {
	const height = world.fields.require(FIELD_HEIGHT);
	const mask = world.fields.require(FIELD_LAND_MASK);
	const islands = world.fields.require(FIELD_ISLANDS);
	const lobes = world.fields.require(FIELD_DELTA_LAND);
	expect([mask.width, mask.height]).toEqual([height.width, height.height]);
	expect([islands.width, islands.height]).toEqual([height.width, height.height]);
	let maskBelow = 0;
	let strayAbove = 0;
	for (let i = 0; i < height.data.length; i++) {
		const land = mask.data[i]! >= 0.5;
		const above = height.data[i]! > 0;
		if (land && !above) maskBelow += 1;
		if (above && !land && islands.data[i]! < 0.5 && !lobes.data[i]) strayAbove += 1;
	}
	return { maskBelow, strayAbove };
}

const extentOf = (id: string) => WORLD_PRESETS.find((p) => p.id === id)!.extent;

describe('land from the elevation', () => {
	for (const preset of ['region', 'continent']) {
		it(`keeps the plan on a ${preset}, whatever the islands`, async () => {
			const world = createWorld({
				seed: `land-from-elevation-${preset}`,
				extent: extentOf(preset),
				createdAt: '2026-12-21T00:00:00.000Z'
			});
			for (const [volcanic, coastal] of [
				[true, 0.5],
				[false, 0],
				[true, 1],
				[false, 1]
			] as const) {
				setStepParameter(world, 'height', 'hotspotIslands', volcanic);
				setStepParameter(world, 'height', 'coastalIslands', coastal);
				await runStale(world);
				expect(planKept(world), `volcanic ${volcanic}, coastal ${coastal}`).toEqual({
					maskBelow: 0,
					strayAbove: 0
				});
			}
		}, 600_000);
	}

	it('makes land exactly the ground above the sea downstream, islands included', async () => {
		const world = createWorld({
			seed: 'islands-downstream',
			createdAt: '2026-12-21T00:00:00.000Z'
		});
		setStepParameter(world, 'hotspots', 'count', 14);
		setStepParameter(world, 'height', 'coastalIslands', 1);
		await runStale(world);
		const height = world.fields.require(FIELD_HEIGHT);
		const islands = world.fields.require(FIELD_ISLANDS);
		const biomes = world.fields.require(FIELD_BIOME);
		const lakes = world.fields.require(FIELD_LAKES);
		expect([biomes.width, biomes.height]).toEqual([height.width, height.height]);
		let islandCells = 0;
		for (let i = 0; i < height.data.length; i++) {
			const above = height.data[i]! > 0;
			if (above && islands.data[i]! >= 0.5) islandCells += 1;
			const water = ['ocean', 'seaIce'].includes(biomeByIndex(biomes.data[i]!).id);
			// Sea ice may form on a frozen lake, never a land biome at sea.
			if (!above) expect(water, `biome at sea, cell ${i}`).toBe(true);
			if (above && biomeByIndex(biomes.data[i]!).id === 'ocean') {
				expect.fail(`ocean biome on land, cell ${i}`);
			}
			if (lakes.data[i]! > 0) expect(above, `lake at sea, cell ${i}`).toBe(true);
		}
		expect(islandCells).toBeGreaterThan(0);
		// Rivers start and join on land; only their ends reach the sea.
		const rivers = world.graphs.require(GRAPH_RIVERS);
		let inland = 0;
		rivers.forEachNode((_id, raw) => {
			const node = raw as unknown as RiverNodeAttributes;
			if (node.kind !== 'source' && node.kind !== 'junction') return;
			inland += 1;
			// The elevation of the node's own cell: where it is drawn can be
			// nudged off it.
			expect(node.elevation, `${node.kind} at ${node.x},${node.y}`).toBeGreaterThan(0);
		});
		expect(inland).toBeGreaterThan(0);
	}, 300_000);

	it('keeps the plan on a planet', async () => {
		const world = createWorld({
			seed: 'land-from-elevation-planet',
			extent: extentOf('planet'),
			createdAt: '2026-12-21T00:00:00.000Z'
		});
		await runStale(world);
		expect(planKept(world)).toEqual({ maskBelow: 0, strayAbove: 0 });
	}, 600_000);

	it('draws the land mask on the elevation grid', async () => {
		const world = createWorld({ seed: 'one-grid', createdAt: '2026-12-21T00:00:00.000Z' });
		setStepParameter(world, 'height', 'resolution', 512);
		await runStale(world);
		const height = world.fields.require(FIELD_HEIGHT);
		expect(Math.max(height.width, height.height)).toBe(512);
		for (const id of [FIELD_LAND_MASK, FIELD_LAND_POTENTIAL, FIELD_REGION_CELLS]) {
			const field = world.fields.require(id);
			expect([field.width, field.height], id).toEqual([height.width, height.height]);
		}
	}, 300_000);

	it('redraws the land mask and everything after it when the resolution changes', async () => {
		const world = createWorld({ seed: 'one-grid', createdAt: '2026-12-21T00:00:00.000Z' });
		await runStale(world);
		setStepParameter(world, 'height', 'resolution', 512);

		const after = new Set<string>();
		const dependents = buildArtifactDependents();
		const stack = [ARTIFACT_LAND_MASK];
		while (stack.length > 0) {
			for (const next of dependents.get(stack.pop()!) ?? []) {
				if (!after.has(next)) {
					after.add(next);
					stack.push(next);
				}
			}
		}
		const state = (id: string) => world.pipeline.artifacts[id]!.state;
		expect(state(ARTIFACT_LAND_MASK)).toBe('dirty');
		expect(after.size).toBeGreaterThan(10);
		for (const id of after) expect(state(id), id).toBe('dirty');
		for (const id of [ARTIFACT_CONTROL_POINTS, ARTIFACT_REGIONS, ARTIFACT_HOTSPOTS]) {
			expect(state(id), id).toBe('valid');
		}

		await runStale(world);
		const mask = world.fields.require(FIELD_LAND_MASK);
		expect(Math.max(mask.width, mask.height)).toBe(512);
	}, 300_000);

	it('leaves the land mask alone when another elevation parameter changes', async () => {
		const world = createWorld({ seed: 'one-grid', createdAt: '2026-12-21T00:00:00.000Z' });
		await runStale(world);
		setStepParameter(world, 'height', 'octaves', 3);
		expect(world.pipeline.artifacts[ARTIFACT_LAND_MASK]!.state).toBe('valid');
		expect(world.pipeline.artifacts[ARTIFACT_HEIGHT]!.state).toBe('dirty');
	}, 300_000);

	it('marks the coastline stale when the islands change', async () => {
		const world = createWorld({ seed: 'one-grid', createdAt: '2026-12-21T00:00:00.000Z' });
		await runStale(world);
		expect(world.pipeline.artifacts[ARTIFACT_COASTLINE]!.state).toBe('valid');
		setStepParameter(world, 'height', 'coastalIslands', 1);
		expect(world.pipeline.artifacts[ARTIFACT_COASTLINE]!.state).toBe('dirty');
		expect(world.pipeline.artifacts[ARTIFACT_BIOME_MAP]!.state).toBe('dirty');
	}, 300_000);
});
