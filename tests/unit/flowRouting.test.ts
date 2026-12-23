import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_FILLED_HEIGHT,
	FIELD_FLOW_ACCUMULATION,
	FIELD_FLOW_DIFFUSE,
	FIELD_FLOW_DIRECTION,
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	GRAPH_SKELETON_RIDGES,
	GRAPH_SKELETON_VALLEYS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { computeFlow, receiverOf } from '../../src/lib/world/generation/flow/computeFlow.js';
import {
	channelCells,
	FLOW_CHANNEL,
	FLOW_GATHERED,
	flowSplitter
} from '../../src/lib/world/generation/flow/mfd.js';
import { burnValleys } from '../../src/lib/world/skeleton/burn.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import type { FlowInput } from '../../src/lib/world/generation/flow/types.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { resampleNearest } from '../../src/lib/world/generation/resample.js';
import { computeFlow as referenceFlow } from './fixtures/computeFlowReference.js';

/** The flow kernel's outputs, compared with the kernel as it was before routing was shared. */
function expectSameAsReference(input: FlowInput): void {
	const now = computeFlow(input);
	const before = referenceFlow(input);
	expect(now.direction).toEqual(before.direction);
	expect(now.accumulation).toEqual(before.accumulation);
	expect(now.filled).toEqual(before.filled);
	expect(now.filledCells).toBe(before.filledCells);
	expect(now.maxAccumulation).toBe(before.maxAccumulation);
}

describe('shared routing', () => {
	it('leaves the flow kernel exactly as it was on a generated world', async () => {
		const world = createWorld({ seed: 'routing' });
		await runStale(world);
		const height = world.fields.get(FIELD_HEIGHT)!;
		const land = world.fields.get(FIELD_LAND_MASK)!;
		for (const wander of [0, 1, 2]) {
			expectSameAsReference({
				extent: world.metadata.extent,
				height: height.data as Float32Array,
				width: height.width,
				height_: height.height,
				landMask: resampleNearest(
					land.data as Float32Array,
					land.width,
					land.height,
					height.width,
					height.height
				),
				params: { fillEpsilon: 0.01, drainAtBorder: true, wander, diffuseFlow: 0 },
				geometry: gridGeometry(world.metadata.extent, height.width, height.height),
				seed: 12345
			});
		}
	}, 60_000);

	it('leaves it as it was on a wrapped grid with no outlet at all', () => {
		const width = 40;
		const rows = 20;
		const extent = { minX: -180, minY: -60, maxX: 180, maxY: 60 };
		const height = new Float32Array(width * rows);
		for (let i = 0; i < height.length; i++) height[i] = Math.sin(i * 0.37) * 300 + (i % 7) * 11;
		expectSameAsReference({
			extent,
			height,
			width,
			height_: rows,
			landMask: new Float32Array(width * rows).fill(1),
			params: { fillEpsilon: 0.01, drainAtBorder: false, wander: 1 },
			geometry: gridGeometry(extent, width, rows),
			seed: 7
		});
	});
});

describe('water split among lower neighbours', () => {
	/** The parts sent each way from the middle of a plane falling `east` and `south`, metres per metre. */
	const partsOn = (east: number, south: number, spread = 1): number[] => {
		const size = 5;
		const metres = 111_320;
		const filled = Float32Array.from({ length: size * size }, (_, i) => {
			return 5000 - metres * (east * (i % size) + south * Math.floor(i / size));
		});
		const splitter = flowSplitter(
			{ wrapX: false, cellWidth: new Float64Array(size).fill(1), cellHeight: 1 },
			size,
			size,
			filled
		);
		splitter.shares(12, 5, spread);
		const parts = Array.from(splitter.share);
		expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
		return parts;
	};
	// Direction codes: 3 north-east, 5 east, 8 south-east, 7 south.

	it('goes to every lower neighbour on flat ground, the steepest most', () => {
		const parts = partsOn(0.0002, 0);
		expect(parts[5]).toBeGreaterThan(parts[8]!);
		expect(parts[8]).toBeCloseTo(parts[3]!, 6);
		expect(parts[8]).toBeGreaterThan(0.15);
	});

	it('goes nearly all one way on steep ground, along the grid or across it', () => {
		expect(partsOn(0.02, 0)[5]).toBeGreaterThan(0.95);
		expect(partsOn(0.015, 0.015)[8]).toBeGreaterThan(0.9);
	});

	it('keeps the rest to the single way below 1', () => {
		const whole = partsOn(0.0002, 0);
		const half = partsOn(0.0002, 0, 0.5);
		expect(half[8]).toBeCloseTo(whole[8]! / 2, 12);
		expect(half[5]).toBeCloseTo(whole[5]! / 2 + 0.5, 12);
	});
});

describe.each([
	['region', 'bench-1'],
	['continent', 'bench-1']
])('diffuse flow (%s %s)', (preset, seed) => {
	const generated = async (diffuseFlow: number): Promise<World> => {
		const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
		const world = createWorld({ seed, extent });
		setStepParameter(world, 'flow', 'diffuseFlow', diffuseFlow);
		await runStale(world);
		return world;
	};
	let spread: World;
	let single: World;
	const data = (world: World, id: string) => world.fields.require(id).data;

	beforeAll(async () => {
		[spread, single] = [await generated(1), await generated(0)];
	}, 120_000);

	it('keeps the water', () => {
		const elevation = data(spread, FIELD_HEIGHT);
		const accumulation = data(spread, FIELD_FLOW_ACCUMULATION);
		const direction = data(spread, FIELD_FLOW_DIRECTION);
		let land = 0;
		let out = 0;
		for (let i = 0; i < elevation.length; i++) {
			if (elevation[i]! > 0) land += 1;
			// Outlets: the sea, and land water leaves the world from.
			if (elevation[i]! <= 0 || direction[i] === 0) out += accumulation[i]!;
		}
		expect(Math.abs(out / land - 1)).toBeLessThan(1e-4);
	});

	it('spreads only from open ground with no channel, and keeps channels to one way', () => {
		const { width, height, extent } = spread.fields.require(FIELD_HEIGHT);
		const elevation = data(spread, FIELD_HEIGHT) as Float32Array;
		const filled = data(spread, FIELD_FILLED_HEIGHT);
		const accumulation = data(spread, FIELD_FLOW_ACCUMULATION);
		const direction = data(spread, FIELD_FLOW_DIRECTION);
		const diffuse = data(spread, FIELD_FLOW_DIFFUSE);
		const channel = channelCells(extent, elevation.length, 0.3);
		const curves = skeletonCurves(
			spread.graphs.require(GRAPH_SKELETON_VALLEYS),
			spread.graphs.require(GRAPH_SKELETON_RIDGES)
		);
		const { bed } = burnValleys(curves, extent, width, height);
		const grid = {
			...gridGeometry(extent, width, height),
			width,
			height,
			landMask: elevation
		};
		let spreading = 0;
		for (let i = 0; i < elevation.length; i++) {
			if (elevation[i]! <= 0) {
				expect(diffuse[i]).toBe(FLOW_CHANNEL);
				continue;
			}
			if (accumulation[i]! >= channel) {
				expect(diffuse[i]).toBe(FLOW_CHANNEL);
				const j = receiverOf(grid, i, direction[i]!);
				if (j >= 0) expect(accumulation[j]!).toBeGreaterThanOrEqual(accumulation[i]!);
			} else if (diffuse[i]! > 0) {
				spreading += 1;
				expect(filled[i]).toBe(elevation[i]);
				expect(bed[i]).toBe(Infinity);
			} else expect(diffuse[i]).toBe(FLOW_GATHERED);
		}
		expect(spreading).toBeGreaterThan(1000);
	});

	it('drains plains more broadly', () => {
		const share = (world: World): number => {
			const elevation = data(world, FIELD_HEIGHT);
			const accumulation = data(world, FIELD_FLOW_ACCUMULATION);
			let plain = 0;
			let broad = 0;
			for (let i = 0; i < elevation.length; i++) {
				if (elevation[i]! <= 0 || elevation[i]! >= 200) continue;
				plain += 1;
				if (accumulation[i]! > 1 && accumulation[i]! < 10) broad += 1;
			}
			return broad / plain;
		};
		expect(share(spread)).toBeGreaterThan(1.2 * share(single));
	});

	it('changes neither the directions nor the filled surface, and is nothing at 0', () => {
		for (const id of [FIELD_FLOW_DIRECTION, FIELD_FILLED_HEIGHT])
			expect(data(spread, id)).toEqual(data(single, id));
		expect(single.fields.get(FIELD_FLOW_DIFFUSE)).toBeUndefined();
	});
});
