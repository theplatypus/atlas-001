import { describe, expect, it } from 'vitest';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_DISCHARGE,
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_ACCUMULATION,
	FIELD_FLOW_DIFFUSE,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	FIELD_LAKES,
	FIELD_LAND_POTENTIAL,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE_SUMMER,
	GRAPH_LAKES,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { LakeAttributes } from '../../src/lib/world/generation/steps/water.js';
import type {
	RiverEdgeAttributes,
	RiverNodeAttributes
} from '../../src/lib/world/generation/steps/rivers.js';
import { channelCells } from '../../src/lib/world/generation/flow/mfd.js';
import { DIRECTION_COL, DIRECTION_ROW } from '../../src/lib/world/fields/directions.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';
import {
	computeWater,
	REFERENCE_RUNOFF,
	runoff
} from '../../src/lib/world/generation/water/computeWater.js';

const CONTINENT = WORLD_PRESETS.find((p) => p.id === 'continent')!.extent;

async function generate(
	seed: string,
	tune: Array<[string, string, unknown]> = [],
	extent = CONTINENT
): Promise<World> {
	const world = createWorld({ seed, extent });
	for (const [step, key, value] of tune) setStepParameter(world, step, key, value);
	await runStale(world);
	return world;
}

function lakesOf(world: World): Map<string, LakeAttributes> {
	const out = new Map<string, LakeAttributes>();
	world.graphs
		.get(GRAPH_LAKES)
		?.forEachNode((id, a) => out.set(id, a as unknown as LakeAttributes));
	return out;
}

describe('water balance', () => {
	it('sheds most of the rain where it is wet, almost none where it is dry', () => {
		expect(runoff(2000, 1000) / 2000).toBeGreaterThan(0.5);
		expect(runoff(200, 1800) / 200).toBeLessThan(0.02);
		expect(runoff(0, 1000)).toBe(0);
	});

	it('sheds all the rain of ground that never thaws', async () => {
		const world = await generate('terrain', [
			['climate', 'evaporationModel', 'seasonal'],
			['water', 'climateInfluence', 1]
		]);
		const field = (id: string) => world.fields.require(id).data;
		const summer = field(FIELD_TEMPERATURE_SUMMER);
		const accumulation = field(FIELD_FLOW_ACCUMULATION);
		const height = world.fields.require(FIELD_HEIGHT);
		const land = landFromElevation(world, height.width, height.height);
		let frozen = 0;
		for (let i = 0; i < summer.length; i++) {
			// Where water only starts, what passes is what the cell sheds.
			// A hollow may keep a lake, which has a balance of its own.
			const hollow = field(FIELD_FILLED_HEIGHT)[i]! - field(FIELD_HEIGHT)[i]! > 1e-3;
			if (land[i]! < 0.5 || summer[i]! >= 0 || accumulation[i] !== 1 || hollow) continue;
			frozen += 1;
			const rain = field(FIELD_MOISTURE)[i]!;
			expect(Math.abs((field(FIELD_DISCHARGE)[i]! * REFERENCE_RUNOFF) / rain - 1)).toBeLessThan(
				1e-4
			);
		}
		expect(frozen).toBeGreaterThan(5);
	});

	it('is plain flow accumulation with no climate influence', async () => {
		const world = await generate('dune-7', [['water', 'climateInfluence', 0]]);
		const discharge = world.fields.get(FIELD_DISCHARGE)!.data;
		const accumulation = world.fields.get(FIELD_FLOW_ACCUMULATION)!.data;
		const lakeField = world.fields.get(FIELD_LAKES)!.data;
		// Every basin overflows, so no lake is closed and no river dries up.
		for (const lake of lakesOf(world).values()) expect(lake.kind).toBe('fresh');
		let differ = 0;
		let land = 0;
		for (let i = 0; i < discharge.length; i++) {
			if (accumulation[i]! < 1 || lakeField[i]! > 0) continue;
			land += 1;
			if (Math.abs(discharge[i]! - accumulation[i]!) > 1e-3 * accumulation[i]!) differ += 1;
		}
		expect(differ / land).toBeLessThan(0.01);
		let sinks = 0;
		world.graphs.get(GRAPH_RIVERS)!.forEachNode((_id, a) => {
			if (a.kind === 'sink') sinks += 1;
		});
		expect(sinks).toBe(0);
	});

	it('splits diffuse flow exactly as flow routing did, and never loses it along a river', async () => {
		const world = await generate('dune-7', [
			['water', 'climateInfluence', 0],
			['flow', 'diffuseFlow', 1]
		]);
		const field = (id: string) => world.fields.get(id)!.data;
		const [discharge, accumulation] = [field(FIELD_DISCHARGE), field(FIELD_FLOW_ACCUMULATION)];
		const [direction, diffuse] = [field(FIELD_FLOW_DIRECTION), field(FIELD_FLOW_DIFFUSE)];
		const lakes = field(FIELD_LAKES);
		const { width, height } = world.fields.get(FIELD_FLOW_DIRECTION)!;
		expect(diffuse.some((v) => v > 0)).toBe(true);
		let worst = 0;
		for (let i = 0; i < discharge.length; i++) {
			if (accumulation[i]! < 1 || lakes[i]! > 0) continue;
			worst = Math.max(worst, Math.abs(discharge[i]! / accumulation[i]! - 1));
		}
		// Added up in another order, so to 32-bit rounding.
		expect(worst).toBeLessThan(1e-4);

		let steps = 0;
		world.graphs.get(GRAPH_RIVERS)!.forEachNode((id, a) => {
			const cell = /^rv_r(\d+)c(\d+)$/.exec(id);
			if (a.kind !== 'source' || !cell) return;
			let i = Number(cell[1]) * width + Number(cell[2]);
			for (;;) {
				expect(diffuse[i]).toBe(0);
				const d = direction[i]!;
				const row = ((i / width) | 0) + DIRECTION_ROW[d]!;
				const col = (i % width) + DIRECTION_COL[d]!;
				if (d === 0 || row < 0 || col < 0 || row >= height || col >= width) break;
				const j = row * width + col;
				if (lakes[j]! > 0 || accumulation[j]! < 1 || field(FIELD_HEIGHT)[j]! <= 0) break;
				expect(discharge[j]!).toBeGreaterThanOrEqual(discharge[i]!);
				i = j;
				steps += 1;
			}
		});
		expect(steps).toBeGreaterThan(100);
	});

	it('starts no river before its water has gathered into a channel', async () => {
		const channelArea = 4;
		const world = await generate('dune-7', [
			['flow', 'diffuseFlow', 1],
			['flow', 'channelArea', channelArea]
		]);
		const { extent, data } = world.fields.get(FIELD_FLOW_ACCUMULATION)!;
		let rivers = 0;
		world.graphs.get(GRAPH_RIVERS)!.forEachNode((_id, a) => {
			// A delta's branches carry a part of their river each.
			if (a.kind !== 'source') return;
			rivers += 1;
			expect(a.accumulation as number).toBeGreaterThanOrEqual(
				channelCells(extent, data.length, channelArea) * (1 - 1e-6)
			);
		});
		expect(rivers).toBeGreaterThan(10);
	});

	it('makes freshwater lakes, saline lakes and salt flats', async () => {
		const world = await generate('dune-7');
		const kinds = new Set([...lakesOf(world).values()].map((l) => l.kind));
		expect(kinds).toEqual(new Set(['fresh', 'saline', 'playa']));
		for (const lake of lakesOf(world).values()) {
			expect(lake.cells).toBeGreaterThanOrEqual(3);
			// A basin's water is counted on one of its lakes: the others have none.
			const counted = lake.inflow > 0;
			if (lake.kind === 'fresh' && counted) expect(lake.outflow).toBeGreaterThan(0);
			else expect(lake.outflow).toBe(0);
		}
	});

	it('lets rivers out of a lake only when it overflows', async () => {
		const world = await generate('dune-7');
		const lakes = lakesOf(world);
		let inflows = 0;
		let outflows = 0;
		world.graphs.get(GRAPH_RIVERS)!.forEachNode((_id, raw) => {
			const a = raw as unknown as RiverNodeAttributes;
			if (!a.lake) return;
			const lake = lakes.get(a.lake)!;
			expect(lake).toBeDefined();
			if (a.kind === 'source') {
				outflows += 1;
				expect(lake.kind).toBe('fresh');
			} else {
				inflows += 1;
				expect(a.into).toBe('lake');
			}
		});
		expect(inflows).toBeGreaterThan(5);
		expect(outflows).toBeGreaterThan(0);
	});

	it('dries rivers up across dry ground, more with a higher channel loss', async () => {
		const sinks = async (loss: number) => {
			// At a high loss some rivers dry out whole, so the count wavers by a
			// few from world to world: this one has enough to tell.
			const world = await generate('bench-1', [['water', 'channelLoss', loss]]);
			let count = 0;
			world.graphs.get(GRAPH_RIVERS)!.forEachNode((_id, a) => {
				if (a.kind === 'sink') count += 1;
			});
			return count;
		};
		const none = await sinks(0);
		const some = await sinks(0.4);
		const many = await sinks(1.5);
		expect(some).toBeGreaterThan(none);
		expect(many).toBeGreaterThan(some);
	});

	it('keeps fewer and smaller lakes as rivers cut deeper through basin rims', async () => {
		const area = async (sill: number) => {
			const world = await generate('dune-7', [['water', 'sillErosion', sill]]);
			let cells = 0;
			for (const lake of lakesOf(world).values()) cells += lake.cells;
			return cells;
		};
		expect(await area(10)).toBeGreaterThan(await area(120));
	});

	it('keeps a closed basin from leaking past its lake', () => {
		// A bowl three cells wide in a slope, its rim one cell east, in a
		// desert: nothing should flow out of it.
		const width = 7;
		const height = 3;
		const elevation = new Float32Array(width * height);
		const filled = new Float32Array(width * height);
		const direction = new Float32Array(width * height);
		const landMask = new Float32Array(width * height).fill(1);
		for (let r = 0; r < height; r++) {
			for (let c = 0; c < width; c++) {
				const i = r * width + c;
				elevation[i] = c === 1 || c === 2 || c === 3 ? 0 : 100 - c;
				filled[i] = c === 1 || c === 2 || c === 3 ? 95 + 0.01 * (3 - c) : elevation[i]!;
				// Everything runs east; the last column is the sea.
				direction[i] = c < width - 1 ? 5 : 0;
				if (c === width - 1) landMask[i] = 0;
			}
		}
		const out = computeWater({
			grid: {
				kind: 'lonlat',
				width,
				height,
				extent: { minX: 0, minY: 0, maxX: width, maxY: height }
			},
			direction,
			elevation,
			filled,
			landMask,
			precipitation: new Float32Array(width * height).fill(100),
			evaporation: new Float32Array(width * height).fill(1800),
			params: { climateInfluence: 1, channelLoss: 0, sillErosion: 0 }
		});
		expect(out.lakes).toHaveLength(1);
		expect(out.lakes[0]!.kind).not.toBe('fresh');
		for (let r = 0; r < height; r++) expect(out.discharge[r * width + 4]!).toBeLessThan(0.1);
	});
});

describe('deltas', () => {
	it('split big rivers into distributaries that each reach the sea', async () => {
		const world = await generate('dune-7');
		const rivers = world.graphs.get(GRAPH_RIVERS)!;
		let deltas = 0;
		rivers.forEachNode((id, raw) => {
			const a = raw as unknown as RiverNodeAttributes;
			if (a.kind !== 'delta') return;
			deltas += 1;
			expect(rivers.outDegree(id)).toBeGreaterThanOrEqual(2);
			for (const edge of rivers.outEdges(id)) {
				expect((rivers.getEdgeAttributes(edge) as RiverEdgeAttributes).distributary).toBe(true);
				// A smaller river may join a branch at a junction on its way down.
				let end = rivers.target(edge);
				while (rivers.outDegree(end) > 0) {
					const [on] = rivers.outEdges(end);
					expect(rivers.outDegree(end)).toBe(1);
					expect(rivers.getEdgeAttribute(on, 'distributary')).toBe(true);
					end = rivers.target(on);
				}
				const mouth = rivers.getNodeAttributes(end) as RiverNodeAttributes;
				expect(mouth.kind).toBe('mouth');
				expect(mouth.into).toBe('sea');
			}
		});
		expect(deltas).toBeGreaterThan(2);
	});

	it('builds none when the delta catchment is 0', async () => {
		const world = await generate('dune-7', [['rivers', 'deltaCatchment', 0]]);
		world.graphs.get(GRAPH_RIVERS)!.forEachNode((_id, a) => expect(a.kind).not.toBe('delta'));
	});
});

describe('river ends', () => {
	it('puts every mouth on the coast as it is drawn', async () => {
		const world = await generate('dune-7');
		const potential = world.fields.get(FIELD_LAND_POTENTIAL)!;
		const { extent } = world.metadata;
		const cell = (extent.maxX - extent.minX) / potential.width;
		let checked = 0;
		world.graphs.get(GRAPH_RIVERS)!.forEachNode((_id, raw) => {
			const a = raw as unknown as RiverNodeAttributes;
			if (a.into !== 'sea') return;
			checked += 1;
			// At sea, or within a tenth of a cell of it.
			const around = [0, 1, 2, 3].map((k) => {
				const angle = (k * Math.PI) / 2;
				return potential.sample(
					a.x + 0.1 * cell * Math.cos(angle),
					a.y + 0.1 * cell * Math.sin(angle)
				);
			});
			expect(Math.min(potential.sample(a.x, a.y), ...around)).toBeLessThanOrEqual(0);
		});
		expect(checked).toBeGreaterThan(50);
	});

	it('marks reaches that lose water as intermittent', async () => {
		const world = await generate('dune-7');
		const rivers = world.graphs.get(GRAPH_RIVERS)!;
		let intermittent = 0;
		rivers.forEachEdge((_id, raw, _source, target) => {
			const a = raw as unknown as RiverEdgeAttributes;
			if (rivers.getNodeAttribute(target, 'kind') === 'sink') expect(a.intermittent).toBe(true);
			if (a.intermittent) intermittent += 1;
		});
		expect(intermittent).toBeGreaterThan(0);
	});
});

describe('micro-relief', () => {
	it('stops plains draining in combs of parallel streams', async () => {
		/** River cells running side by side, the same way, with a river cell beside them. */
		const comb = async (micro: number, wander = 0, diffuse = 0) => {
			const world = await generate('dune-7', [
				['height', 'microRelief', micro],
				['flow', 'wander', wander],
				['flow', 'diffuseFlow', diffuse]
			]);
			const direction = world.fields.get(FIELD_FLOW_DIRECTION)!;
			const discharge = world.fields.get(FIELD_DISCHARGE)!.data;
			const lakes = world.fields.get(FIELD_LAKES)!.data;
			const { width, height } = direction;
			const { extent } = world.metadata;
			const area = ((extent.maxX - extent.minX) * (extent.maxY - extent.minY)) / (width * height);
			const threshold = 1.2 / area;
			const spread = world.fields.get(FIELD_FLOW_DIFFUSE)?.data;
			const river = (i: number) =>
				discharge[i]! >= threshold && lakes[i]! === 0 && !(spread && spread[i] !== 0);
			let parallel = 0;
			let rivers = 0;
			for (let r = 1; r < height - 1; r++) {
				for (let c = 1; c < width - 1; c++) {
					const i = r * width + c;
					if (!river(i)) continue;
					rivers += 1;
					const d = direction.data[i]!;
					// East or west: look above and below; north or south: either side.
					const beside =
						d === 4 || d === 5 ? [i - width, i + width] : d === 2 || d === 7 ? [i - 1, i + 1] : [];
					if (beside.some((j) => river(j) && direction.data[j] === d)) parallel += 1;
				}
			}
			return parallel / rivers;
		};
		const even = await comb(0);
		const rolling = await comb(30);
		const both = await comb(30, 1);
		expect(rolling).toBeLessThan(even * 0.8);
		expect(both).toBeLessThan(even * 0.5);
		// Water spreading before it gathers leaves fewer still.
		expect(await comb(30, 1, 1)).toBeLessThan(both * 0.9);
	});
});
