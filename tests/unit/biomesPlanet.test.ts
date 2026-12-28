import { beforeAll, describe, expect, it } from 'vitest';
import { BIOMES } from '../../src/lib/world/biome/biomes.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';
import type { PolygonGeometry } from '../../src/lib/world/geometry/geometry.js';
import { GLOBE_EXTENT } from '../../src/lib/world/model/planetGrid.js';
import { FIELD_BIOME, GRAPH_REGIONS } from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { createWorld } from '../../src/lib/world/model/world.js';
import { orderedSteps, runStep } from '../../src/lib/world/pipeline/pipeline.js';

describe('biomes of a planet', () => {
	const made: { world: World; poleTemperature: number }[] = [];
	beforeAll(async () => {
		// The first has land over its north pole and sea over the other, the
		// second land over both.
		for (const seed of ['coast', 'bench-2']) {
			const world = createWorld({ seed, extent: GLOBE_EXTENT });
			for (const step of orderedSteps()) {
				await runStep(world, step.id);
				if (step.id === 'biomes') break;
			}
			// As the editor reports it.
			const notes = world.pipeline.provenance.climate!.notes.join();
			const poleTemperature = Number(/(-?\d+)°C at the poles/.exec(notes)![1]);
			made.push({ world, poleTemperature });
		}
	});

	it('are ice at cold poles, on land and at sea', () => {
		let land = 0;
		let sea = 0;
		for (const { world, poleTemperature } of made) {
			expect(poleTemperature).toBeLessThan(-15);
			const field = world.fields.require(FIELD_BIOME);
			const mask = landFromElevation(world, field.width, field.height);
			for (let i = 0; i < field.data.length; i++) {
				if (Math.abs(field.grid.lonLatOf(i, [0, 0])[1]) < 87) continue;
				const biome = BIOMES[field.data[i]!]!.id;
				if (mask[i]! >= 0.5) {
					land++;
					expect(['ice', 'tundra']).toContain(biome);
				} else {
					sea++;
					expect(biome).toBe('seaIce');
				}
			}
		}
		expect(land).toBeGreaterThan(100);
		expect(sea).toBeGreaterThan(100);
	});

	it('are given to every region, those round the poles included', () => {
		for (const { world } of made) {
			const poles: string[] = [];
			world.graphs.require(GRAPH_REGIONS).forEachNode((id, raw) => {
				const region = raw as unknown as RegionAttributes;
				expect(
					BIOMES.map((b) => b.id),
					id
				).toContain(region.biome);
				const { coordinates } = world.geometries.get(region.geometryId) as PolygonGeometry;
				if (coordinates[0]!.some(([, y]) => Math.abs(y) === 90)) poles.push(id);
			});
			expect(poles).toHaveLength(2);
		}
	});
});
