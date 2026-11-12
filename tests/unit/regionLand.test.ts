import { describe, expect, it } from 'vitest';
import { createWorld, recordEdit, setStepParameter } from '../../src/lib/world/model/world.js';
import { invalidateDownstream, runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_CONTROL_POINTS,
	FIELD_LAND_MASK,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { ControlPointId } from '../../src/lib/world/model/ids.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';

async function generate(seed: string, tune: (world: World) => void = () => {}): Promise<World> {
	const world = createWorld({ seed });
	tune(world);
	await runStale(world);
	return world;
}

function mask(world: World): Float32Array {
	return world.fields.get(FIELD_LAND_MASK)!.data as Float32Array;
}

function differing(a: Float32Array, b: Float32Array): number {
	let count = 0;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count += 1;
	return count / a.length;
}

describe('land drawn from the regions', () => {
	it('changes the land when the number of control points changes', async () => {
		// The complaint this answers: the control points used to shape only the
		// overlay, and 40 points or 600 gave the same continents cell for cell.
		const few = await generate('regions-land', (w) =>
			setStepParameter(w, 'controlPoints', 'count', 40)
		);
		const many = await generate('regions-land', (w) =>
			setStepParameter(w, 'controlPoints', 'count', 600)
		);
		expect(differing(mask(few), mask(many))).toBeGreaterThan(0.05);
	});

	it('puts each region on the side of the coast it was classified on', async () => {
		const world = await generate('regions-land', (w) => {
			setStepParameter(w, 'landMask', 'regionInfluence', 1);
			setStepParameter(w, 'landMask', 'coastRoughness', 0);
		});
		const field = world.fields.get(FIELD_LAND_MASK)!;
		const { extent } = world.metadata;
		let agree = 0;
		let total = 0;
		world.graphs.get(GRAPH_REGIONS)!.forEachNode((_id, raw) => {
			const region = raw as unknown as RegionAttributes;
			const [x, y] = region.site ?? region.centroid;
			const col = Math.floor(((x - extent.minX) / (extent.maxX - extent.minX)) * field.width);
			const row = Math.floor(((y - extent.minY) / (extent.maxY - extent.minY)) * field.height);
			const cell = field.data[row * field.width + col]! > 0.5;
			total += 1;
			if (cell === Boolean(region.land)) agree += 1;
		});
		// Only regions a cell or two across can be smoothed away.
		expect(agree / total).toBeGreaterThan(0.95);
	});

	it('reproduces the noise-only coast at zero influence', async () => {
		const a = await generate('regions-land', (w) => {
			setStepParameter(w, 'landMask', 'regionInfluence', 0);
			setStepParameter(w, 'landMask', 'coastRoughness', 0);
			setStepParameter(w, 'controlPoints', 'count', 40);
		});
		const b = await generate('regions-land', (w) => {
			setStepParameter(w, 'landMask', 'regionInfluence', 0);
			setStepParameter(w, 'landMask', 'coastRoughness', 0);
			setStepParameter(w, 'controlPoints', 'count', 600);
		});
		expect(differing(mask(a), mask(b))).toBe(0);
	});

	it('moves the coast when a control point is dragged', async () => {
		const world = await generate('regions-land');
		const before = mask(world).slice();
		const points = world.graphs.get(GRAPH_CONTROL_POINTS)!;
		const id = points.nodes()[0]! as ControlPointId;
		const { extent } = world.metadata;
		// Across the map from where it was: the region it makes is reclassified
		// at its new site and redrawn there.
		const x = points.getNodeAttribute(id, 'x') as number;
		const y = points.getNodeAttribute(id, 'y') as number;
		recordEdit(world, {
			kind: 'moveControlPoint',
			target: ARTIFACT_CONTROL_POINTS,
			pointId: id,
			x: extent.minX + extent.maxX - x,
			y: extent.minY + extent.maxY - y
		});
		invalidateDownstream(world, ARTIFACT_CONTROL_POINTS);
		await runStale(world);
		expect(differing(before, mask(world))).toBeGreaterThan(0);
	});

	it('is deterministic', async () => {
		const a = await generate('regions-land');
		const b = await generate('regions-land');
		expect(differing(mask(a), mask(b))).toBe(0);
	});
});
