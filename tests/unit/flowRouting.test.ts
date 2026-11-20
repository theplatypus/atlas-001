import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { FIELD_HEIGHT, FIELD_LAND_MASK } from '../../src/lib/world/model/types.js';
import { computeFlow } from '../../src/lib/world/generation/flow/computeFlow.js';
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
				params: { fillEpsilon: 0.01, drainAtBorder: true, wander },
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
