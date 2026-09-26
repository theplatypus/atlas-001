import { describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { GLOBE_EXTENT } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_FLOW_ACCUMULATION,
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	GRAPH_CONTROL_POINTS,
	GRAPH_REGIONS,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import {
	arcDistance,
	lonScale,
	spansGlobe,
	wrapLongitude
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { DEFAULT_EXTENT } from '../../src/lib/world/model/world.js';
import { createSurfaceNoise } from '../../src/lib/world/generation/surfaceNoise.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';
import { validateRiverDag } from '../../src/lib/world/graph/riverDag.js';
import { ringSphericalArea } from '../../src/lib/world/geometry/geometry.js';

const RESOLUTION = 96;

async function buildPlanet(seed = 'planet'): Promise<World> {
	const world = createWorld({
		seed,
		extent: GLOBE_EXTENT,
		createdAt: '2026-01-01T00:00:00.000Z'
	});
	world.pipeline.stepParams.controlPoints = {
		...world.pipeline.stepParams.controlPoints,
		count: 300
	};
	world.pipeline.stepParams.landMask = {
		...world.pipeline.stepParams.landMask,
		resolution: RESOLUTION,
		noiseScale: 60
	};
	world.pipeline.stepParams.height = {
		...world.pipeline.stepParams.height,
		resolution: RESOLUTION,
		noiseScale: 26
	};
	await runStale(world);
	return world;
}

describe('geographic helpers', () => {
	it('recognises a world that wraps', () => {
		expect(spansGlobe(GLOBE_EXTENT)).toBe(true);
		expect(spansGlobe(DEFAULT_EXTENT)).toBe(false);
	});

	it('shrinks a degree of longitude towards the poles', () => {
		expect(lonScale(0)).toBeCloseTo(1, 6);
		expect(lonScale(60)).toBeCloseTo(0.5, 6);
		expect(lonScale(-60)).toBeCloseTo(0.5, 6);
		// Never zero, so polar rows stay usable.
		expect(lonScale(90)).toBeGreaterThan(0);
	});

	it('measures distance the short way round the world', () => {
		// Either side of the antimeridian is two degrees apart, not 358.
		expect(arcDistance(179, 0, -179, 0)).toBeCloseTo(2, 6);
		// A degree of longitude is half a degree of arc at 60 degrees latitude.
		expect(arcDistance(0, 60, 1, 60)).toBeCloseTo(0.5, 2);
	});

	it('brings longitudes back into range', () => {
		expect(wrapLongitude(190, GLOBE_EXTENT)).toBeCloseTo(-170, 6);
		expect(wrapLongitude(-190, GLOBE_EXTENT)).toBeCloseTo(170, 6);
	});
});

describe('surface noise', () => {
	it('is continuous across the antimeridian on a planet', () => {
		const noise = createSurfaceNoise(rngFromString('seam'), GLOBE_EXTENT);
		expect(noise.spherical).toBe(true);
		const params = { octaves: 4, frequency: 1 / 40, persistence: 0.5, lacunarity: 2 };
		for (let lat = -80; lat <= 80; lat += 10) {
			const west = noise.fbm(-179.999, lat, params);
			const east = noise.fbm(179.999, lat, params);
			// The two samples are a thousandth of a degree apart on the sphere.
			expect(Math.abs(west - east), `lat ${lat}`).toBeLessThan(0.01);
		}
	});

	it('stays planar for a bounded region', () => {
		const noise = createSurfaceNoise(rngFromString('region'), DEFAULT_EXTENT);
		expect(noise.spherical).toBe(false);
	});

	it('produces features of the same size in both modes', () => {
		const params = { octaves: 1, frequency: 1 / 30, persistence: 0.5, lacunarity: 2 };
		const measure = (noise: ReturnType<typeof createSurfaceNoise>) => {
			let crossings = 0;
			let previous = noise.fbm(0, 0, params);
			for (let x = 0.5; x < 200; x += 0.5) {
				const value = noise.fbm(x, 0, params);
				if (Math.sign(value) !== Math.sign(previous)) crossings += 1;
				previous = value;
			}
			return crossings;
		};
		const planar = measure(createSurfaceNoise(rngFromString('a'), DEFAULT_EXTENT));
		const spherical = measure(createSurfaceNoise(rngFromString('a'), GLOBE_EXTENT));
		// Sampling on a sphere of radius 180/pi keeps one unit of arc equal to one
		// degree, so the same noiseScale means the same thing in both worlds.
		expect(spherical).toBeGreaterThan(planar * 0.5);
		expect(spherical).toBeLessThan(planar * 2);
	});
});

describe('planet generation', () => {
	it('spreads control points evenly over the surface rather than bunching at the poles', async () => {
		const world = await buildPlanet();
		const points = world.graphs.require(GRAPH_CONTROL_POINTS);
		// Equal-area sampling puts a band's share of points in proportion to its
		// area, so the tropics (half the surface) hold about half of them.
		let tropical = 0;
		let total = 0;
		points.forEachNode((_id, attributes) => {
			total += 1;
			if (Math.abs(attributes.y as number) <= 30) tropical += 1;
		});
		expect(total).toBeGreaterThan(100);
		expect(tropical / total).toBeGreaterThan(0.35);
		expect(tropical / total).toBeLessThan(0.65);
	});

	it('joins regions up across the antimeridian', async () => {
		const world = await buildPlanet();
		const regions = world.graphs.require(GRAPH_REGIONS);
		// Some pair of regions must straddle the seam, otherwise the diagram was
		// cut there rather than wrapped.
		let straddling = 0;
		regions.forEachEdge((_id, _attributes, source, target) => {
			const a = regions.getNodeAttribute(source, 'site') as [number, number];
			const b = regions.getNodeAttribute(target, 'site') as [number, number];
			if (Math.abs(a[0]) > 150 && Math.abs(b[0]) > 150 && Math.sign(a[0]) !== Math.sign(b[0])) {
				straddling += 1;
			}
		});
		expect(straddling).toBeGreaterThan(0);
	});

	it('reports surface area smaller than planar area away from the equator', async () => {
		const world = await buildPlanet();
		const regions = world.graphs.require(GRAPH_REGIONS);
		let checked = 0;
		regions.forEachNode((id, attributes) => {
			const centroid = attributes.centroid as [number, number];
			if (Math.abs(centroid[1]) < 45) return;
			checked += 1;
			// At high latitude a square degree covers much less ground.
			expect(attributes.surfaceArea as number, id).toBeLessThan(attributes.area as number);
		});
		expect(checked).toBeGreaterThan(0);
	});

	it('computes spherical area correctly for a known band', () => {
		// A 10-degree-wide band right on the equator is nearly planar.
		const ring: [number, number][] = [
			[0, -5],
			[10, -5],
			[10, 5],
			[0, 5],
			[0, -5]
		];
		expect(ringSphericalArea(ring)).toBeCloseTo(100, 0);
		// The same shape at high latitude covers far less ground.
		const polar: [number, number][] = [
			[0, 75],
			[10, 75],
			[10, 85],
			[0, 85],
			[0, 75]
		];
		expect(ringSphericalArea(polar)).toBeLessThan(30);
	});

	it('keeps the height field continuous across the antimeridian', async () => {
		const world = await buildPlanet();
		const height = world.fields.require(FIELD_HEIGHT);
		const width = height.width;

		// Compared as distributions rather than cell by cell: a coastline is a
		// genuine cliff wherever it falls, so a single step across the seam says
		// nothing on its own. A broken seam would join unrelated terrain and show
		// up as steps far outside the range the field produces everywhere else.
		const interior: number[] = [];
		const seam: number[] = [];
		for (let row = 0; row < height.height; row++) {
			seam.push(Math.abs(height.get(row, 0) - height.get(row, width - 1)));
			for (let col = 1; col < width; col++) {
				interior.push(Math.abs(height.get(row, col) - height.get(row, col - 1)));
			}
		}
		const percentile = (values: number[], p: number): number => {
			const sorted = values.slice().sort((a, b) => a - b);
			return sorted[Math.floor(p * (sorted.length - 1))]!;
		};
		expect(percentile(seam, 0.5)).toBeLessThan(percentile(interior, 0.9));
		expect(percentile(seam, 0.99)).toBeLessThanOrEqual(percentile(interior, 1));
		expect(Math.max(...seam)).toBeLessThanOrEqual(Math.max(...interior));
	});

	it('routes water across the antimeridian', async () => {
		const world = await buildPlanet();
		const accumulation = world.fields.require(FIELD_FLOW_ACCUMULATION);
		const mask = world.fields.require(FIELD_LAND_MASK);
		const width = accumulation.width;
		// Land on the seam must carry flow from beyond it, not start fresh there.
		let seamLand = 0;
		let seamFlow = 0;
		for (let row = 0; row < accumulation.height; row++) {
			for (const col of [0, width - 1]) {
				const x = accumulation.extent.minX + ((col + 0.5) / width) * 360;
				const y =
					accumulation.extent.minY +
					((row + 0.5) / accumulation.height) *
						(accumulation.extent.maxY - accumulation.extent.minY);
				if (mask.sample(x, y) < 0.5) continue;
				seamLand += 1;
				if (accumulation.get(row, col) > 1) seamFlow += 1;
			}
		}
		expect(seamLand).toBeGreaterThan(0);
		expect(seamFlow / seamLand).toBeGreaterThan(0.2);
	});

	it('still produces a valid river DAG on a planet', async () => {
		const world = await buildPlanet();
		const report = validateRiverDag(world.graphs.require(GRAPH_RIVERS));
		expect(report.errors).toEqual([]);
		expect(report.valid).toBe(true);
	});

	it('keeps river geometry continuous rather than jumping the seam', async () => {
		const world = await buildPlanet();
		const rivers = world.graphs.require(GRAPH_RIVERS);
		rivers.forEachEdge((edgeId, attributes) => {
			const geometry = world.geometries.require(attributes.geometryId as string);
			if (geometry.type !== 'LineString') return;
			const coordinates = geometry.coordinates;
			for (let i = 1; i < coordinates.length; i++) {
				const step = Math.abs(coordinates[i]![0] - coordinates[i - 1]![0]);
				// A jump of ~360 would draw a line all the way round the world.
				expect(step, edgeId).toBeLessThan(180);
			}
		});
	});

	it('is deterministic for the same seed', async () => {
		const a = await buildPlanet('same-planet');
		const b = await buildPlanet('same-planet');
		expect(a.graphs.require(GRAPH_REGIONS).export()).toEqual(
			b.graphs.require(GRAPH_REGIONS).export()
		);
		expect(Array.from(a.fields.require(FIELD_HEIGHT).data)).toEqual(
			Array.from(b.fields.require(FIELD_HEIGHT).data)
		);
	});
});
