import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStep } from '../../src/lib/world/pipeline/pipeline.js';
import { GRAPH_CONTROL_POINTS } from '../../src/lib/world/model/types.js';
import { readFileSync } from 'node:fs';
import { BENCH_SEEDS } from '../../src/lib/world/bench/benchmark.js';
import {
	CUSTOM_LIMITS,
	customExtent,
	GLOBE_EXTENT,
	setStepParameter,
	WORLD_PRESETS
} from '../../src/lib/world/model/world.js';
import { arcDistance, spansGlobe, type WorldExtent } from '../../src/lib/world/model/types.js';
import {
	hashArtifact,
	invalidateArtifact,
	runStale
} from '../../src/lib/world/pipeline/pipeline.js';
import { RngSource } from '../../src/lib/world/generation/rng.js';
import {
	dartSpacing,
	sampleSpacedPoints,
	withinLatitude
} from '../../src/lib/world/generation/sampling.js';
import { placeHotspots } from '../../src/lib/world/generation/steps/hotspots.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';

async function generate(seed: string, count = 60) {
	const world = createWorld({ seed, createdAt: '2026-01-01T00:00:00.000Z' });
	world.pipeline.stepParams.controlPoints = { ...world.pipeline.stepParams.controlPoints, count };
	await runStep(world, 'controlPoints');
	return world;
}

describe('control point generation', () => {
	it('is deterministic for the same seed and parameters', async () => {
		const a = await generate('alpha');
		const b = await generate('alpha');
		expect(a.graphs.require(GRAPH_CONTROL_POINTS).export()).toEqual(
			b.graphs.require(GRAPH_CONTROL_POINTS).export()
		);
	});

	it('differs across seeds', async () => {
		const a = await generate('alpha');
		const b = await generate('beta');
		expect(a.graphs.require(GRAPH_CONTROL_POINTS).export()).not.toEqual(
			b.graphs.require(GRAPH_CONTROL_POINTS).export()
		);
	});

	it('assigns stable ids that do not depend on array position', async () => {
		const world = await generate('alpha');
		const ids = world.graphs.require(GRAPH_CONTROL_POINTS).nodes();
		expect(ids[0]).toBe('cp_g0000');
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('keeps every point inside the world extent', async () => {
		const world = await generate('bounds', 200);
		const graph = world.graphs.require(GRAPH_CONTROL_POINTS);
		const e = world.metadata.extent;
		graph.forEachNode((_id, attributes) => {
			expect(attributes.x).toBeGreaterThanOrEqual(e.minX);
			expect(attributes.x).toBeLessThanOrEqual(e.maxX);
			expect(attributes.y).toBeGreaterThanOrEqual(e.minY);
			expect(attributes.y).toBeLessThanOrEqual(e.maxY);
		});
	});
});

type Points = [number, number][];
const PRESET_COUNTS = { region: 180, continent: 720, planet: 4000 } as Record<string, number>;

function sample(
	seed: string,
	extent: WorldExtent,
	count: number,
	options: Partial<Parameters<typeof sampleSpacedPoints>[1]> = {}
): Points {
	return sampleSpacedPoints(new RngSource(seed).forStep('controlPoints'), {
		sampler: 'poisson',
		extent,
		count,
		minSpacing: 0,
		margin: 0.5,
		attemptsPerPoint: 30,
		...options
	});
}

const distanceIn = (extent: WorldExtent) =>
	spansGlobe(extent)
		? arcDistance
		: (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

/** The distance between the two closest points. */
function closest(points: Points, extent: WorldExtent): number {
	const distance = distanceIn(extent);
	// By latitude, which is never further than the points are apart.
	const sorted = [...points].sort((a, b) => a[1] - b[1]);
	let best = Infinity;
	for (let i = 0; i < sorted.length; i++) {
		const [x, y] = sorted[i]!;
		for (let j = i + 1; j < sorted.length && sorted[j]![1] - y < best; j++) {
			best = Math.min(best, distance(x, y, sorted[j]![0], sorted[j]![1]));
		}
	}
	return best;
}

describe('the Poisson-disc sampler', () => {
	it('keeps points a given spacing apart, on the plane and on the sphere', () => {
		const region = customExtent({ width: 60, height: 40, centerLon: 0, centerLat: 30 });
		for (const [extent, spacing] of [
			[region, 2],
			[GLOBE_EXTENT, 5]
		] as const) {
			const points = sample('spacing', extent, 2000, { minSpacing: spacing });
			// As many as fit, which is far more than a few and less than asked for.
			expect(points.length).toBeGreaterThan(300);
			expect(points.length).toBeLessThan(2000);
			expect(closest(points, extent)).toBeGreaterThanOrEqual(spacing);
		}
	});

	it('places exactly the count asked for on every preset', async () => {
		for (const preset of WORLD_PRESETS) {
			for (const seed of BENCH_SEEDS) {
				const world = createWorld({ seed, extent: preset.extent });
				const { counts } = await runStep(world, 'controlPoints');
				expect(world.graphs.require(GRAPH_CONTROL_POINTS).order, preset.id).toBe(
					PRESET_COUNTS[preset.id]
				);
				expect(counts.points).toBe(counts.requested);
			}
		}
	});

	it('places the count asked for on worlds of any size and shape', () => {
		const { minWidth, maxWidth, minHeight, maxHeight } = CUSTOM_LIMITS;
		for (const width of [minWidth, 60, maxWidth]) {
			for (const height of [minHeight, 60, maxHeight]) {
				const extent = customExtent({ width, height, centerLon: 0, centerLat: 0 });
				for (const count of [4, 40, 2000]) {
					const points = sample('any-size', extent, count);
					expect(points.length, `${count} on ${width} by ${height}`).toBe(count);
					for (const [x, y] of points) {
						expect(x >= extent.minX && x <= extent.maxX).toBe(true);
						expect(y >= extent.minY && y <= extent.maxY).toBe(true);
					}
				}
			}
		}
		for (const count of [1, 2, 3, 4, 12]) {
			expect(sample('few', GLOBE_EXTENT, count)).toHaveLength(count);
		}
	});

	it('takes the minimum spacing as a floor', () => {
		expect(sample('floor', GLOBE_EXTENT, 4000, { minSpacing: 0.1 })).toEqual(
			sample('floor', GLOBE_EXTENT, 4000)
		);
	});

	it('leaves no large gaps', () => {
		for (const preset of WORLD_PRESETS) {
			const { extent } = preset;
			const distance = distanceIn(extent);
			const wraps = spansGlobe(extent);
			for (const seed of BENCH_SEEDS) {
				const points = sample(seed, extent, PRESET_COUNTS[preset.id]!);
				const limit = 2 * closest(points, extent);
				const rows = new Map<number, Points>();
				for (const p of points) {
					const row = Math.floor(p[1] / limit);
					rows.set(row, [...(rows.get(row) ?? []), p]);
				}
				const marginX = wraps ? 0 : 0.5;
				let bare = 0;
				// The point near one place is usually near the next: tried first.
				let last = points[0]!;
				const covers = (p: [number, number], x: number, y: number): boolean =>
					distance(x, y, p[0], p[1]) <= limit;
				const south = extent.minY <= -90 ? -90 : extent.minY + 0.5;
				const north = extent.maxY >= 90 ? 90 : extent.maxY - 0.5;
				for (let y = south; y <= north; y += 0.25) {
					const row = Math.floor(y / limit);
					const near = [-1, 0, 1].flatMap((d) => rows.get(row + d) ?? []);
					for (let x = extent.minX + marginX; x <= extent.maxX - marginX; x += 0.25) {
						if (covers(last, x, y)) continue;
						const found = near.find((p) => covers(p, x, y));
						if (found) last = found;
						else bare++;
					}
				}
				expect(bare, `${preset.id} ${seed}`).toBe(0);
			}
		}
	});

	it('spreads points evenly over the sphere', () => {
		const top = Math.sin((GLOBE_EXTENT.maxY * Math.PI) / 180);
		for (const seed of BENCH_SEEDS) {
			const points = sample(seed, GLOBE_EXTENT, 4000);
			const bands = new Array<number>(6).fill(0);
			for (const [, y] of points) {
				const share = (Math.sin((y * Math.PI) / 180) / top + 1) / 2;
				bands[Math.min(5, Math.floor(share * 6))]! += 1 / points.length;
			}
			for (const band of bands) {
				expect(band, seed).toBeGreaterThanOrEqual(0.15);
				expect(band, seed).toBeLessThanOrEqual(0.185);
			}
		}
	});
});

describe("a planet's latitude limit", () => {
	const whole: WorldExtent = { minX: -180, minY: -90, maxX: 180, maxY: 90 };
	const upTo = (limit: number) => withinLatitude(whole, limit);

	it('lets points reach the poles in their share', () => {
		for (const seed of BENCH_SEEDS) {
			const points = sample(seed, whole, 4000);
			const cap = (1 - Math.sin((80 * Math.PI) / 180)) / 2;
			for (const side of [1, -1]) {
				const share = points.filter((p) => p[1] * side > 80).length / points.length;
				expect(Math.abs(share / cap - 1), `${seed} ${side}`).toBeLessThan(0.3);
			}
		}
	});

	it.each(['poisson', 'dart'] as const)(
		'of 85 gives the points of a planet that ends there (%s)',
		async (sampler) => {
			const pointsOf = async (extent: WorldExtent, limit: number) => {
				const world = createWorld({ seed: 'bench-1', extent });
				setStepParameter(world, 'controlPoints', 'sampler', sampler);
				setStepParameter(world, 'controlPoints', 'latitudeLimit', limit);
				await runStep(world, 'controlPoints');
				return world.graphs.require(GRAPH_CONTROL_POINTS).export();
			};
			const saved = await pointsOf({ ...whole, minY: -85, maxY: 85 }, 90);
			expect(await pointsOf(whole, 85)).toEqual(saved);
			expect(await pointsOf(whole, 90)).not.toEqual(saved);
		}
	);

	it('keeps the margin wherever it stops short of a pole', () => {
		for (const limit of [30, 89]) {
			const furthest = Math.max(...sample('margin', upTo(limit), 2000).map((p) => Math.abs(p[1])));
			expect(furthest).toBeLessThanOrEqual(limit - 0.5);
			expect(furthest).toBeGreaterThan(limit - 4);
		}
	});

	it('means nothing on a bounded world', () => {
		const { extent } = WORLD_PRESETS[0]!;
		expect(withinLatitude(extent, 10)).toEqual(extent);
	});

	it('bounds the hotspots the generator places', () => {
		const random = () => new RngSource('hotspots').forStep('hotspots');
		const furthest = (limit: number) =>
			Math.max(...placeHotspots(upTo(limit), 60, random(), () => true).map((p) => Math.abs(p[1])));
		expect(furthest(40)).toBeLessThanOrEqual(40);
		expect(furthest(90)).toBeGreaterThan(70);
	});
});

describe('dart throwing', () => {
	it('places the points it did before the Poisson-disc sampler', async () => {
		const before = JSON.parse(
			readFileSync('tests/unit/fixtures/control-points-dart.json', 'utf8')
		) as Record<string, { points: number; hash: string }>;
		expect(Object.keys(before)).toHaveLength(9);
		for (const [run, { points, hash }] of Object.entries(before)) {
			const [preset, seed] = run.split('/') as [string, string];
			const { extent } = WORLD_PRESETS.find((p) => p.id === preset)!;
			const world = createWorld({ seed, extent });
			setStepParameter(world, 'controlPoints', 'sampler', 'dart');
			// Planets stopped there then.
			setStepParameter(world, 'controlPoints', 'latitudeLimit', 85);
			await runStep(world, 'controlPoints');
			expect(world.graphs.require(GRAPH_CONTROL_POINTS).order, run).toBe(points);
			expect(hashArtifact(world, 'controlPoints'), run).toBe(hash);
		}
	});

	it('respects its minimum spacing', () => {
		const { extent } = WORLD_PRESETS[0]!;
		const points = sample('spacing', extent, 120, { sampler: 'dart' });
		expect(closest(points, extent)).toBeGreaterThanOrEqual(dartSpacing(extent, 120));
	});

	it('regenerates the points of a world saved before the Poisson-disc sampler', async () => {
		const { world } = await worldSerializer.decode(
			readFileSync('tests/unit/fixtures/world-v1-region.world.json')
		);
		expect(world.pipeline.stepParams.controlPoints!.sampler).toBe('dart');
		const saved = world.graphs.require(GRAPH_CONTROL_POINTS).export();
		invalidateArtifact(world, 'controlPoints');
		await runStale(world);
		expect(world.graphs.require(GRAPH_CONTROL_POINTS).export()).toEqual(saved);
		const moved = saved.nodes.filter((n) => n.attributes!.moved);
		expect(moved.map((n) => n.key)).toEqual(['cp_g0005']);
	});
});
