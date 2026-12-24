import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { contentHashes } from '../../src/lib/world/bench/contentHashes.js';
import { createWorldDetail } from '../../src/lib/world/detail/detail.js';
import { snapshotForDetail } from '../../src/lib/world/detail/snapshot.js';
import { rasterizeRegions } from '../../src/lib/world/generation/regionRaster.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';
import type { PolygonGeometry, Position } from '../../src/lib/world/geometry/geometry.js';
import { sharedRuns } from '../../src/lib/world/geometry/sharedRuns.js';
import { positionKey } from '../../src/lib/world/geometry/simplify.js';
import { unitVector } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import {
	arcDistance,
	FIELD_HEIGHT,
	FIELD_MOISTURE,
	FIELD_TEMPERATURE,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import type { World, WorldExtent } from '../../src/lib/world/model/types.js';
import {
	createWorld,
	DEFAULT_EXTENT,
	GLOBE_EXTENT,
	setStepParameter
} from '../../src/lib/world/model/world.js';
import { orderedSteps, runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import {
	compareWithRecorded,
	worldSerializer
} from '../../src/lib/world/serialization/serializer.js';
import { lonLatGrid } from '../../src/lib/world/fields/grid.js';

const FIXTURES = 'tests/unit/fixtures';

/**
 * A small planet saved by commit bcd5960, before regions could be built on
 * the sphere, with a moved control point, a land override and a moved river
 * node: whole, as a recipe, and one hash per field, graph and set of
 * geometries. Hashes only compare within one JavaScript engine: if they all
 * change with a new version of Node, check against that commit before
 * recording them again.
 */
const EXPECTED = JSON.parse(
	readFileSync(`${FIXTURES}/planet-flat-regions.hashes.json`, 'utf8')
) as Record<string, string>;

const load = (name: string) =>
	worldSerializer.decode(new Uint8Array(readFileSync(`${FIXTURES}/${name}`)));

describe('a planet saved before regions were built on the sphere', () => {
	it.each(['planet-flat-regions.world', 'planet-flat-regions-recipe.world'])(
		'regenerates as it was made (%s)',
		async (name) => {
			const { world, recordedHashes } = await load(name);
			const made = world.edits.map((edit) => edit.kind).filter((k) => k !== 'setStepParameter');
			expect(made).toEqual(['moveControlPoint', 'overrideRegionLandState', 'moveRiverNode']);
			for (const step of orderedSteps()) await runStep(world, step.id);
			expect(contentHashes(world)).toEqual(EXPECTED);
			if (recordedHashes) expect(compareWithRecorded(world, recordedHashes)).toEqual([]);
		},
		60_000
	);

	it('opens whole with nothing to regenerate', async () => {
		const { world } = await load('planet-flat-regions.world');
		expect(await runStale(world)).toEqual([]);
	});

	it('moves to the sphere from its regions on, its points and region ids staying', async () => {
		const { world } = await load('planet-flat-regions.world');
		const points = world.graphs.require(GRAPH_CONTROL_POINTS).export();
		const before = world.graphs.require(GRAPH_REGIONS);
		const ids = before.nodes();
		const site = before.getNodeAttribute(ids[40]!, 'site');
		const ring = regionRing(world, ids[40]!);
		setStepParameter(world, 'regions', 'diagram', 'sphere');
		const ran = (await runStale(world)).map((r) => r.stepId);
		const steps = orderedSteps().map((s) => s.id);
		expect(ran).toEqual(steps.slice(steps.indexOf('regions')));
		expect(world.graphs.require(GRAPH_CONTROL_POINTS).export()).toEqual(points);
		const after = world.graphs.require(GRAPH_REGIONS);
		expect(after.nodes()).toEqual(ids);
		expect(after.getNodeAttribute(ids[40]!, 'site')).toEqual(site);
		expect(regionRing(world, ids[40]!)).not.toEqual(ring);
	}, 60_000);
});

function regionRing(world: World, id: string): Position[] {
	const { geometryId } = world.graphs
		.require(GRAPH_REGIONS)
		.getNodeAttributes(id) as unknown as RegionAttributes;
	return (world.geometries.require(geometryId) as PolygonGeometry).coordinates[0]!;
}

const attributesOf = (world: World) =>
	world.graphs
		.require(GRAPH_REGIONS)
		.mapNodes((id, a) => ({ id, ...(a as unknown as RegionAttributes) }));

/** A world's regions alone, on a planet unless told otherwise. */
async function regionsOf(
	seed: string,
	params: Record<string, unknown> = {},
	count?: number,
	extent: WorldExtent = GLOBE_EXTENT
): Promise<World> {
	const world = createWorld({ seed, extent });
	if (count !== undefined) setStepParameter(world, 'controlPoints', 'count', count);
	for (const [key, value] of Object.entries(params)) setStepParameter(world, 'regions', key, value);
	await runStep(world, 'controlPoints');
	await runStep(world, 'regions');
	return world;
}

/** Square degrees between the planet's limits of latitude. */
const BAND = 4 * Math.PI * Math.sin((85 * Math.PI) / 180) * (180 / Math.PI) ** 2;

/** How many regions each stored cell's centre lies in. */
function coverage(world: World, width: number, height: number): Uint8Array {
	const times = new Uint8Array(width * height);
	const { extent } = world.metadata;
	for (const { id } of attributesOf(world)) {
		const ring = regionRing(world, id);
		for (let row = 0; row < height; row++) {
			const y = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
			const xs: number[] = [];
			for (let k = 1; k < ring.length; k++) {
				const [ax, ay] = ring[k - 1]!;
				const [bx, by] = ring[k]!;
				if (ay > y !== by > y) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
			}
			xs.sort((a, b) => a - b);
			for (let k = 0; k + 1 < xs.length; k += 2) {
				const from = Math.ceil(((xs[k]! + 180) / 360) * width - 0.5);
				const to = Math.floor(((xs[k + 1]! + 180) / 360) * width - 0.5);
				for (let col = from; col <= to; col++) {
					const i = row * width + (((col % width) + width) % width);
					times[i] = times[i]! + 1;
				}
			}
		}
	}
	return times;
}

describe('regions built on the sphere', () => {
	it.each([60, 4000])('have borders halfway between two sites (%i points)', async (count) => {
		const world = await regionsOf('bisector', { curvature: 0, borderNoise: 0 }, count);
		const graph = world.graphs.require(GRAPH_REGIONS);
		const site = (id: string) => graph.getNodeAttribute(id, 'site') as Position;
		let worst = 0;
		let points = 0;
		graph.forEachEdge((_edge, _a, a, b) => {
			const onB = new Set(regionRing(world, b).map(([x, y]) => positionKey(turnless(x), y)));
			for (const [x, y] of regionRing(world, a)) {
				if (Math.abs(y) === 85 || !onB.has(positionKey(turnless(x), y))) continue;
				worst = Math.max(
					worst,
					Math.abs(arcDistance(x, y, ...site(a)) - arcDistance(x, y, ...site(b)))
				);
				points++;
			}
		});
		expect(points).toBeGreaterThan(count);
		expect(worst).toBeLessThan(1e-3);
	});

	it.each([
		['default', {}, undefined],
		['wildest', { curvature: 0.9, borderNoise: 1 }, 400],
		['evened out', { relaxation: 3 }, 400],
		['trimmed', { clipMargin: 5 }, 400],
		['very few', {}, 6]
	])('tile the planet once (%s)', async (_label, params, count) => {
		const world = await regionsOf('tiling', params, count);
		const total = attributesOf(world).reduce((sum, a) => sum + a.surfaceArea, 0);
		const margin = (params as { clipMargin?: number }).clipMargin ?? 0;
		const limit = 85 - margin;
		const band = (BAND * Math.sin((limit * Math.PI) / 180)) / Math.sin((85 * Math.PI) / 180);
		expect(Math.abs(total / band - 1)).toBeLessThan(1e-3);
		const width = 512;
		const height = 242;
		const times = coverage(world, width, height);
		let wrong = 0;
		times.forEach((n, i) => {
			const y = -85 + ((Math.floor(i / width) + 0.5) / height) * 170;
			if (n !== (Math.abs(y) < limit ? 1 : 0)) wrong++;
		});
		expect(wrong).toBe(0);
		// The stages' own raster finds a region everywhere too.
		if (margin === 0) {
			const graph = world.graphs.require(GRAPH_REGIONS);
			const owner = rasterizeRegions(world, graph, lonLatGrid(GLOBE_EXTENT, 1536, 725));
			expect(owner.every((o) => o >= 0)).toBe(true);
		}
	});

	it('tile the planet once however the border round a pole doubles back', async () => {
		for (let seed = 0; seed < 25; seed++) {
			for (const [count, params] of [
				[40, { relaxation: 3 }],
				[400, { relaxation: 3 }],
				[150, { curvature: 0.9, borderNoise: 1 }]
			] as const) {
				const world = await regionsOf(`doubling-${seed}`, params, count);
				const wrong = coverage(world, 360, 170).filter((n) => n !== 1).length;
				expect(wrong, `seed ${seed}, ${count} points`).toBe(0);
			}
		}
	}, 60_000);

	it('run once round the planet where one surrounds a pole', async () => {
		let surrounded = 0;
		for (const seed of ['polar', 'polar-1', 'polar-2', 'polar-3', 'polar-4', 'polar-5']) {
			const world = await regionsOf(seed, { curvature: 0, borderNoise: 0 }, 12);
			const regions = attributesOf(world);
			for (const limit of [-85, 85]) {
				// The regions met all along the limit: one alone surrounds the pole.
				const met = new Set<string>();
				for (let x = -180; x < 180; x += 0.5) {
					met.add(
						regions.reduce((best, r) =>
							arcDistance(x, limit, ...r.site) < arcDistance(x, limit, ...best.site) ? r : best
						).id
					);
				}
				if (met.size > 1) continue;
				surrounded++;
				const { id, centroid } = regions.find((r) => met.has(r.id))!;
				const ring = regionRing(world, id);
				const along = ring.filter((p) => p[1] === limit).map((p) => p[0]);
				expect(along.length, `${seed} ${id}`).toBe(2);
				expect(Math.abs(along[0]! - along[1]!)).toBeCloseTo(360, 9);
				expect(ring[0]).toEqual(ring.at(-1));
				expect(Math.abs(centroid[1])).toBeLessThanOrEqual(85);
			}
		}
		expect(surrounded).toBeGreaterThan(4);
	});

	it('are about as wide as tall on the ground at high latitude', async () => {
		const world = await regionsOf('stretch');
		const ratios = attributesOf(world)
			.filter((a) => Math.abs(a.site[1]) > 60 && Math.abs(a.site[1]) < 80)
			.map(({ id, site }) => {
				const ring = regionRing(world, id);
				const xs = ring.map((p) => p[0]);
				const ys = ring.map((p) => p[1]);
				const wide = (Math.max(...xs) - Math.min(...xs)) * Math.cos((site[1] * Math.PI) / 180);
				return wide / (Math.max(...ys) - Math.min(...ys));
			})
			.sort((a, b) => a - b);
		expect(ratios.length).toBeGreaterThan(300);
		const median = ratios[ratios.length >> 1]!;
		expect(median).toBeGreaterThan(0.85);
		expect(median).toBeLessThan(1.2);
	});

	it('match their borders whole across the antimeridian and round the poles', async () => {
		const world = await regionsOf('matching', {}, 300);
		let turned = 0;
		world.graphs.require(GRAPH_REGIONS).forEachEdge((_edge, _a, a, b) => {
			const ringA = regionRing(world, a);
			const ringB = regionRing(world, b);
			const onB = new Set(ringB.map(([x, y]) => positionKey(turnless(x), y)));
			const common = new Set(
				ringA.map(([x, y]) => positionKey(turnless(x), y)).filter((k) => onB.has(k))
			);
			if (common.size < 2) return;
			const found = sharedRuns(ringA, ringB, 360);
			const kept = new Set(found.flat().map(([x, y]) => positionKey(turnless(x), y)));
			expect(kept.size, `${a} | ${b}`).toBe(common.size);
			if (sharedRuns(ringA, ringB, 0).flat().length < common.size) turned++;
		});
		expect(turned).toBeGreaterThan(20);
	});

	it('still come from the flat map with too few points for a sphere', async () => {
		const world = await regionsOf('three', {}, 3);
		const flat = await regionsOf('three', { diagram: 'mercator' }, 3);
		expect(world.graphs.require(GRAPH_REGIONS).order).toBe(3);
		expect(world.geometries.export()).toEqual(flat.geometries.export());
	});

	it('keep a detailed border the same on both sides, round a pole too', async () => {
		const world = createWorld({ seed: 'detailed', extent: GLOBE_EXTENT });
		setStepParameter(world, 'controlPoints', 'count', 120);
		setStepParameter(world, 'height', 'resolution', 128);
		setStepParameter(world, 'skeleton', 'pointBudget', 2000);
		await runStale(world);
		const detail = createWorldDetail(snapshotForDetail(world));
		const polar = attributesOf(world)
			.filter((a) => Math.abs(a.site[1]) > 65)
			.map((a) => a.id);
		let checked = 0;
		let detailed = 0;
		let stored = 0;
		world.graphs.require(GRAPH_REGIONS).forEachEdge((_edge, _a, a, b) => {
			if (!polar.includes(a) || !polar.includes(b)) return;
			const runs = sharedRuns(regionRing(world, a), regionRing(world, b), 360);
			if (runs.length !== 1) return;
			const key = ([x, y]: Position) => positionKey(turnless(x), y);
			const onA = detail.regionRing(a, 3)!.slice(0, -1).map(key);
			const onB = new Set(detail.regionRing(b, 3)!.map(key));
			const from = onA.indexOf(key(runs[0]![0]!));
			const to = onA.indexOf(key(runs[0]!.at(-1)!));
			expect(Math.min(from, to), `${a} | ${b} ends`).toBeGreaterThanOrEqual(0);
			// Every point of the border from one end to the other is on both.
			for (let k = from; k !== to; k = (k + 1) % onA.length) {
				if (!onB.has(onA[k]!)) expect.fail(`${a} | ${b} differ at ${onA[k]}`);
				detailed++;
			}
			stored += runs[0]!.length - 1;
			checked++;
		});
		expect(checked).toBeGreaterThan(10);
		expect(detailed).toBeGreaterThan(4 * stored);
	}, 60_000);
});

/** A longitude brought to within ±180. */
function turnless(x: number): number {
	const at = x - 360 * Math.round(x / 360);
	return at === 180 ? -180 : at;
}

describe('a bounded world', () => {
	it.each([
		['region', DEFAULT_EXTENT],
		['continent', { minX: -60, minY: -40, maxX: 60, maxY: 40 }]
	])(
		'has the same %s whichever way planets are built',
		async (_label, extent) => {
			const hashes = [];
			for (const diagram of ['sphere', 'mercator']) {
				const world = createWorld({ seed: 'bounded', extent });
				setStepParameter(world, 'regions', 'diagram', diagram);
				setStepParameter(world, 'height', 'resolution', 128);
				setStepParameter(world, 'skeleton', 'pointBudget', 2000);
				await runStale(world);
				hashes.push(contentHashes(world));
			}
			expect(hashes[0]).toEqual(hashes[1]);
		},
		60_000
	);
});

describe("ground counted in a planet's regions", () => {
	let world: World;
	/** The region nearest to each stored cell along the surface, by trying them all. */
	let nearest: string[];
	const WIDTH = 256;
	beforeAll(async () => {
		world = createWorld({ seed: 'counted', extent: GLOBE_EXTENT });
		setStepParameter(world, 'controlPoints', 'count', 400);
		setStepParameter(world, 'height', 'resolution', WIDTH);
		setStepParameter(world, 'skeleton', 'pointBudget', 2000);
		await runStale(world);
		const sites = attributesOf(world).map(({ id, site }) => ({ id, at: unitVector(...site) }));
		const { height } = world.fields.require(FIELD_HEIGHT);
		nearest = Array.from({ length: WIDTH * height }, (_, i) => {
			const [x, y, z] = unitVector(
				-180 + (((i % WIDTH) + 0.5) / WIDTH) * 360,
				-85 + ((Math.floor(i / WIDTH) + 0.5) / height) * 170
			);
			let best = '';
			let closest = -2;
			for (const { id, at } of sites) {
				const c = at[0] * x + at[1] * y + at[2] * z;
				if (c > closest) [closest, best] = [c, id];
			}
			return best;
		});
	}, 60_000);

	it('is the ground nearest to each', () => {
		const cells = new Map<string, number[]>();
		nearest.forEach((id, i) => cells.set(id, [...(cells.get(id) ?? []), i]));
		const height = world.fields.require(FIELD_HEIGHT).data;
		const temperature = world.fields.require(FIELD_TEMPERATURE).data;
		const moisture = world.fields.require(FIELD_MOISTURE).data;
		const mean = (data: ArrayLike<number>, of: number[]) =>
			of.reduce((sum, i) => sum + data[i]!, 0) / of.length;
		const close = (got: number, wanted: number) =>
			expect(Math.abs(got - wanted)).toBeLessThanOrEqual(1e-5 * Math.max(1, Math.abs(wanted)));
		let checked = 0;
		for (const region of attributesOf(world)) {
			const of = cells.get(region.id);
			if (!of) continue;
			const heights = of.map((i) => height[i]!);
			close(region.elevation!.min, Math.min(...heights));
			close(region.elevation!.max, Math.max(...heights));
			close(region.elevation!.mean, mean(height, of));
			close(region.temperatureMean!, mean(temperature, of));
			close(region.moistureMean!, mean(moisture, of));
			checked++;
		}
		expect(checked).toBeGreaterThan(395);
	});

	it('includes ground across the antimeridian', () => {
		const sites = new Map(attributesOf(world).map((a) => [a.id, a.site]));
		// Just west of the line, nearest to a site just east of it: the test
		// above holds only if these are counted there.
		const across = nearest.filter((id, i) => i % WIDTH === WIDTH - 1 && sites.get(id)![0] < -90);
		expect(across.length).toBeGreaterThan(20);
	});
});
