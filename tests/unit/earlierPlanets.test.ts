import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { ControlPointAttributes } from '../../src/lib/world/generation/steps/controlPoints.js';
import type { PlateAttributes } from '../../src/lib/world/generation/steps/plates.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';
import {
	FIELD_FLOW_DIFFUSE,
	FIELD_SEDIMENT,
	GRAPH_CONTROL_POINTS,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { orderedSteps, runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import type { StepRunResult } from '../../src/lib/world/pipeline/pipeline.js';
import { BEFORE_PHYSICAL_PROCESSES } from '../../src/lib/world/serialization/migrate.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';

const FIXTURES = 'tests/unit/fixtures';

/**
 * A small planet saved by commit ee45c03, before planets reached their poles,
 * with a control point moved to 87 degrees north, a land override, a plate
 * motion and a moved river node. `expected` is what it held; the dart points
 * are of a planet of its own.
 */
type Point = [string, number, number];
const EXPECTED = JSON.parse(
	readFileSync(`${FIXTURES}/planet-before-poles.expected.json`, 'utf8')
) as {
	controlPoints: Point[];
	regions: string[];
	plates: string[];
	dartControlPoints: Point[];
};

function read(name: string): Uint8Array {
	const bytes = readFileSync(`${FIXTURES}/${name}`);
	return new Uint8Array(name.endsWith('.gz') ? gunzipSync(bytes) : bytes);
}

const pointsOf = (world: World): Point[] =>
	world.graphs.require(GRAPH_CONTROL_POINTS).mapNodes((id, a) => {
		const { x, y } = a as unknown as ControlPointAttributes;
		return [id, x, y];
	});

const lostIn = (results: StepRunResult[]) => results.reduce((sum, r) => sum + r.lostEdits, 0);

function expectUpgraded(world: World, results: StepRunResult[]): void {
	expect(world.metadata.extent).toEqual({ minX: -180, minY: -90, maxX: 180, maxY: 90 });
	expect(pointsOf(world)).toEqual(EXPECTED.controlPoints);
	const regions = world.graphs.require(GRAPH_REGIONS);
	const plates = world.graphs.require(GRAPH_PLATES);
	expect(regions.nodes()).toEqual(EXPECTED.regions);
	expect(plates.nodes().sort()).toEqual([...EXPECTED.plates].sort());

	const edits = world.edits.filter((e) => e.kind !== 'setStepParameter');
	expect(edits.map((e) => e.kind)).toEqual([
		'moveControlPoint',
		'overrideRegionLandState',
		'setPlateMotion',
		'moveRiverNode'
	]);
	const [point, land, motion, river] = edits;
	if (point?.kind !== 'moveControlPoint' || land?.kind !== 'overrideRegionLandState')
		throw new Error('Other edits');
	if (motion?.kind !== 'setPlateMotion' || river?.kind !== 'moveRiverNode')
		throw new Error('Other edits');
	const moved = world.graphs.require(GRAPH_CONTROL_POINTS).getNodeAttributes(point.pointId);
	expect(moved).toMatchObject({ x: point.x, y: point.y });
	const region = regions.getNodeAttributes(land.regionId) as unknown as RegionAttributes;
	expect(region.land).toBe(true);
	const plate = plates.getNodeAttributes(motion.plateId) as unknown as PlateAttributes;
	expect(plate.speed).toBeCloseTo(motion.speed, 6);
	expect(plate.heading).toBeCloseTo(motion.heading, 6);
	expect(world.graphs.require(GRAPH_RIVERS).someNode((_id, a) => a.moved === true)).toBe(false);
	expect(lostIn(results)).toBe(1);
}

describe('a planet saved before planets reached their poles', () => {
	it.each(['planet-before-poles.world', 'planet-before-poles.world.json.gz'])(
		'keeps its points, regions, plates and the edits that still apply (%s)',
		async (name) => {
			const { world, upgraded } = await worldSerializer.decode(read(name));
			expect(upgraded).toBe(true);
			expect(pointsOf(world)).toEqual(EXPECTED.controlPoints);
			const results = await runStale(world);
			const steps = orderedSteps().map((s) => s.id);
			expect(results.map((r) => r.stepId)).toEqual(steps.slice(steps.indexOf('regions')));
			expectUpgraded(world, results);
			expect(await runStale(world)).toEqual([]);
		}
	);

	it('comes back the same from recipes saved before and after its upgrade', async () => {
		const before = await worldSerializer.decode(read('planet-before-poles-recipe.world'));
		expect(before.upgraded).toBe(true);
		expectUpgraded(before.world, await runStale(before.world));

		const recipe = await worldSerializer.encode(before.world, { kind: 'recipe' });
		const after = await worldSerializer.decode(recipe);
		expect(after.upgraded).toBe(false);
		expect(after.world.pipeline.stepParams).toEqual(before.world.pipeline.stepParams);
		expectUpgraded(after.world, await runStale(after.world));
		const ring = (world: World) => world.geometries.require(`geo_${EXPECTED.regions[7]!}`);
		expect(ring(after.world)).toEqual(ring(before.world));
	});

	it('draws the points it drew when they were thrown as darts', async () => {
		const { world } = await worldSerializer.decode(read('planet-before-poles-dart-recipe.world'));
		await runStep(world, 'controlPoints');
		expect(pointsOf(world)).toEqual(EXPECTED.dartControlPoints);
	});

	it('keeps the physical processes off if it was saved before them', async () => {
		const { world, upgraded } = await worldSerializer.decode(
			read('planet-before-physical-processes-recipe.world')
		);
		expect(upgraded).toBe(true);
		await runStale(world);
		for (const [step, values] of Object.entries(BEFORE_PHYSICAL_PROCESSES)) {
			expect(world.pipeline.stepParams[step]).toMatchObject(values);
		}
		expect(world.fields.require(FIELD_SEDIMENT).data.every((v) => v === 0)).toBe(true);
		expect(world.fields.get(FIELD_FLOW_DIFFUSE)).toBeUndefined();
	});
});
