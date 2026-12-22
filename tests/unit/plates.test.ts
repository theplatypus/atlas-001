import { describe, expect, it } from 'vitest';
import {
	createWorld,
	defaultPlateCountFor,
	recordEdit,
	DEFAULT_EXTENT,
	GLOBE_EXTENT,
	setStepParameter
} from '../../src/lib/world/model/world.js';
import {
	artifactState,
	invalidateArtifact,
	invalidateDownstream,
	runStale
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_PLATES,
	ARTIFACT_TECTONICS,
	FIELD_HEIGHT,
	FIELD_TECTONICS,
	GRAPH_PLATE_BOUNDARIES,
	GRAPH_PLATES,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import type { World, WorldExtent } from '../../src/lib/world/model/types.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';
import {
	arc,
	growPlates,
	plateMotion,
	plateVelocity,
	rotateAboutPole
} from '../../src/lib/world/generation/steps/plates.js';
import { regionOrder } from '../../src/lib/world/generation/regionRaster.js';
import { digestString, rngFromString } from '../../src/lib/world/generation/rng.js';
import type { PlateAttributes } from '../../src/lib/world/generation/steps/plates.js';
import { boundaryProfile } from '../../src/lib/world/generation/steps/tectonics.js';
import type { PlateBoundaryAttributes } from '../../src/lib/world/generation/steps/tectonics.js';
import type { MultiLineStringGeometry } from '../../src/lib/world/geometry/geometry.js';

/** Which plate each region of the `plates` world is on, as the plates stage made it before growth took a salt. */
const PLATES_DIGEST = '482c5fbd1e3994eccc9d0b649a88c035';

async function generate(
	seed: string,
	extent?: WorldExtent,
	tune: (world: World) => void = () => {}
): Promise<World> {
	const world = createWorld(extent ? { seed, extent } : { seed });
	tune(world);
	await runStale(world);
	return world;
}

describe('plates stage', () => {
	it('puts every region on exactly one plate, and every plate in one piece', async () => {
		const world = await generate('plates');
		expect(artifactState(world, ARTIFACT_PLATES)).toBe('valid');
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const plates = world.graphs.get(GRAPH_PLATES)!;
		expect(plates.order).toBe(defaultPlateCountFor(DEFAULT_EXTENT));
		const members = new Map<string, string[]>();
		regions.forEachNode((id, raw) => {
			const plate = (raw as unknown as RegionAttributes).plate!;
			expect(plates.hasNode(plate), id).toBe(true);
			members.set(plate, [...(members.get(plate) ?? []), id]);
		});
		plates.forEachNode((id, raw) => {
			const list = members.get(id) ?? [];
			expect(list.length).toBe((raw as PlateAttributes).regionCount);
			// Grown across the adjacency graph, so connected through it.
			const inside = new Set(list);
			const seen = new Set([list[0]!]);
			const queue = [list[0]!];
			while (queue.length > 0) {
				for (const next of regions.neighbors(queue.pop()!)) {
					if (inside.has(next) && !seen.has(next)) {
						seen.add(next);
						queue.push(next);
					}
				}
			}
			expect(seen.size, id).toBe(list.length);
		});
	});

	it('follows the plate count it is given', async () => {
		const world = await generate('plates', undefined, (w) =>
			setStepParameter(w, 'plates', 'plateCount', 3)
		);
		expect(world.graphs.get(GRAPH_PLATES)!.order).toBe(3);
	});

	it('draws a boundary between plates that share a border', async () => {
		const world = await generate('plates');
		expect(artifactState(world, ARTIFACT_TECTONICS)).toBe('valid');
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const boundaries = world.graphs.get(GRAPH_PLATE_BOUNDARIES)!;
		const pairs = new Set(
			boundaries.mapNodes((_id, a) => (a as PlateBoundaryAttributes).plates.join('|'))
		);
		// Region pairs can be neighbours in the triangulation without sharing a
		// border on the map - meeting at a corner, or beyond the world's edge -
		// so nearly all, not all, cross-plate pairs make a plate boundary.
		let across = 0;
		let drawn = 0;
		regions.forEachEdge((_e, _a, s, t) => {
			const ps = regions.getNodeAttribute(s, 'plate') as string;
			const pt = regions.getNodeAttribute(t, 'plate') as string;
			if (ps === pt) return;
			across += 1;
			if (pairs.has([ps, pt].sort().join('|'))) drawn += 1;
		});
		expect(drawn / across).toBeGreaterThan(0.95);
		boundaries.forEachNode((id, raw) => {
			const boundary = raw as PlateBoundaryAttributes;
			const total =
				boundary.shares.convergent + boundary.shares.divergent + boundary.shares.transform;
			expect(total).toBeCloseTo(1, 6);
			const ids = Object.values(boundary.geometryIds);
			expect(ids.length, id).toBeGreaterThan(0);
			for (const geometryId of ids) {
				const geometry = world.geometries.get(geometryId) as MultiLineStringGeometry;
				expect(geometry.type).toBe('MultiLineString');
				for (const line of geometry.coordinates) expect(line.length).toBeGreaterThan(1);
			}
		});
	});

	it('is deterministic', async () => {
		const a = await generate('plates');
		const b = await generate('plates');
		expect(a.graphs.get(GRAPH_PLATES)!.export()).toEqual(b.graphs.get(GRAPH_PLATES)!.export());
		expect(Array.from(a.fields.get(FIELD_TECTONICS)!.data)).toEqual(
			Array.from(b.fields.get(FIELD_TECTONICS)!.data)
		);
	});
});

describe("editing a plate's motion", () => {
	const firstPlate = (world: World) => world.graphs.get(GRAPH_PLATES)!.nodes().sort()[0]!;
	const motionOf = (world: World, id: string) =>
		world.graphs.get(GRAPH_PLATES)!.getNodeAttributes(id) as unknown as PlateAttributes;

	async function edited(speed: number, heading: number) {
		const world = await generate('plate-edit');
		const plateId = firstPlate(world);
		const before = Array.from(world.fields.get(FIELD_HEIGHT)!.data);
		recordEdit(world, { kind: 'setPlateMotion', target: ARTIFACT_PLATES, plateId, speed, heading });
		// What the editor does: the plates were edited in place, so only what is
		// built from them is stale.
		invalidateDownstream(world, ARTIFACT_PLATES);
		expect(artifactState(world, ARTIFACT_PLATES)).toBe('valid');
		expect(artifactState(world, ARTIFACT_TECTONICS)).toBe('dirty');
		await runStale(world);
		return { world, plateId, before };
	}

	it('moves the plate at its centre as asked', async () => {
		const { world, plateId } = await edited(9, 135);
		const plate = motionOf(world, plateId);
		expect(plate.motionEdited).toBe(true);
		const [east, north] = plateVelocity(plate, plate.centroid[0], plate.centroid[1]);
		expect(Math.hypot(east, north)).toBeCloseTo(9, 3);
		expect(((Math.atan2(east, north) * 180) / Math.PI + 360) % 360).toBeCloseTo(135, 3);
	});

	it('reshapes the boundaries and the relief downstream', async () => {
		const { world, before } = await edited(15, 0);
		const after = world.fields.get(FIELD_HEIGHT)!.data;
		let changed = 0;
		for (let i = 0; i < after.length; i++) if (Math.abs(after[i]! - before[i]!) > 10) changed += 1;
		expect(changed).toBeGreaterThan(0);
	});

	it('survives the plates being regenerated', async () => {
		const { world, plateId } = await edited(4, 270);
		invalidateArtifact(world, ARTIFACT_PLATES);
		await runStale(world);
		const plate = motionOf(world, plateId);
		expect(plate.speed).toBeCloseTo(4, 2);
		expect(plate.heading).toBeCloseTo(270, 1);
	});

	it('does nothing once the plate is gone', async () => {
		const world = await generate('plate-edit');
		recordEdit(world, {
			kind: 'setPlateMotion',
			target: ARTIFACT_PLATES,
			plateId: 'pl_missing',
			speed: 5,
			heading: 0
		});
		invalidateArtifact(world, ARTIFACT_PLATES);
		await expect(runStale(world)).resolves.toBeDefined();
	});

	it('caps the speed and wraps the heading', () => {
		const motion = plateMotion(
			{
				kind: 'oceanic',
				seedRegion: 'rg_x',
				regionCount: 1,
				surfaceArea: 1,
				landShare: 0,
				centroid: [10, 40],
				pole: [0, 90],
				rotationRate: 1,
				speed: 1,
				heading: 0,
				density: 0
			},
			100,
			-90
		);
		expect(motion.speed).toBe(20);
		expect(motion.heading).toBe(270);
	});
});

describe('plate motion', () => {
	const plate = (pole: [number, number], rotationRate: number): PlateAttributes => ({
		kind: 'oceanic',
		seedRegion: 'rg_x',
		regionCount: 1,
		surfaceArea: 1,
		landShare: 0,
		centroid: [0, 0],
		pole,
		rotationRate,
		speed: 0,
		heading: 0,
		density: 0
	});

	it('moves east everywhere about the north pole, fastest at the equator', () => {
		const spin = plate([0, 90], 1);
		const [east, north] = plateVelocity(spin, 30, 0);
		expect(north).toBeCloseTo(0, 6);
		expect(east).toBeGreaterThan(0);
		// One degree per million years at the equator is 111 km per Myr: 11.1 cm/yr.
		expect(east).toBeCloseTo(11.12, 1);
		const [eastAt60] = plateVelocity(spin, 30, 60);
		expect(eastAt60).toBeCloseTo(east / 2, 3);
	});

	it('stands still at its own pole', () => {
		const [east, north] = plateVelocity(plate([40, 20], 1), 40, 20);
		expect(Math.hypot(east, north)).toBeLessThan(1e-9);
	});

	it('carries a point along its velocity, on the small circle about its pole', () => {
		for (const [pole, start] of [
			[
				[40, 20],
				[10, -15]
			],
			[
				[-120, -60],
				[170, 30]
			],
			[
				[0, 90],
				[30, 0]
			]
		] as [[number, number], [number, number]][]) {
			const moving = plate(pole, 0.5);
			const [vx, vy] = plateVelocity(moving, start[0], start[1]);
			// A tenth of a million years along: the step points the way the plate moves.
			const [lon, lat] = rotateAboutPole(pole, moving.rotationRate * 0.1, start[0], start[1]);
			let dLon = lon - start[0];
			if (dLon > 180) dLon -= 360;
			if (dLon < -180) dLon += 360;
			const stepEast = dLon * Math.cos((start[1] * Math.PI) / 180);
			const stepNorth = lat - start[1];
			const heading = (Math.atan2(stepEast, stepNorth) * 180) / Math.PI;
			const expected = (Math.atan2(vx, vy) * 180) / Math.PI;
			expect(Math.abs(((heading - expected + 540) % 360) - 180)).toBeLessThan(0.5);
			// Its speed: degrees of arc per Myr, at 111.2 km per degree, in cm/yr.
			const speed = (arc(start[0], start[1], lon, lat) / 0.1) * 11.12;
			expect(speed).toBeCloseTo(Math.hypot(vx, vy), 1);
			const radius = arc(pole[0], pole[1], start[0], start[1]);
			for (const angle of [5, 30, 90, 200]) {
				const [x, y] = rotateAboutPole(pole, angle, start[0], start[1]);
				expect(arc(pole[0], pole[1], x, y)).toBeCloseTo(radius, 6);
			}
		}
	});
});

describe('growing plates', () => {
	it('keeps today’s plates when no salt is given', async () => {
		// On the control points of the time, thrown as darts.
		const world = await generate('plates', undefined, (w) =>
			setStepParameter(w, 'controlPoints', 'sampler', 'dart')
		);
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const assignment = regionOrder(regions)
			.map((id) => `${id}:${(regions.getNodeAttributes(id) as unknown as RegionAttributes).plate}`)
			.join(',');
		// Pinned from the plates stage as it was before growth took a salt.
		expect(digestString(assignment)).toBe(PLATES_DIGEST);
	});

	it('wanders along other paths with a salt', async () => {
		const world = await generate('plates');
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const order = regionOrder(regions);
		const indexOf = new Map(order.map((id, index) => [id, index]));
		const continental = order.map(() => true);
		const seeds = [0, Math.floor(order.length / 3), Math.floor((2 * order.length) / 3)];
		const grow = (salt?: string) =>
			Array.from(
				growPlates(regions, order, indexOf, continental, seeds, 0, rngFromString('grow'), salt)
			);
		expect(grow()).toEqual(grow(''));
		expect(grow('older')).not.toEqual(grow());
	});
});

describe('boundary profile', () => {
	const belt = 2;
	const closing = (rate: number) => [rate, 0] as const;

	it('raises ranges on both sides where continents collide', () => {
		expect(boundaryProfile(...closing(8), true, true, false, 0, belt)).toBeGreaterThan(0.8);
		expect(boundaryProfile(...closing(8), true, true, true, 0, belt)).toBeGreaterThan(0.8);
	});

	it('digs a trench on the ocean side and a range inland where ocean sinks under land', () => {
		expect(boundaryProfile(...closing(8), false, true, false, 0.4, belt)).toBeLessThan(-0.8);
		expect(boundaryProfile(...closing(8), true, false, false, 1.2, belt)).toBeGreaterThan(0.7);
	});

	it('sinks the denser of two oceanic plates and raises an arc on the other', () => {
		expect(boundaryProfile(...closing(8), false, false, true, 0.4, belt)).toBeLessThan(-0.5);
		expect(boundaryProfile(...closing(8), false, false, false, 1.2, belt)).toBeGreaterThan(0.4);
	});

	it('opens a rift on land and a ridge at sea where plates part', () => {
		expect(boundaryProfile(...closing(-8), true, true, false, 0, belt)).toBeLessThan(-0.3);
		expect(boundaryProfile(...closing(-8), false, false, false, 0, belt)).toBeGreaterThan(0.5);
	});

	it('does little where plates slide past, and nothing far from the boundary', () => {
		expect(Math.abs(boundaryProfile(0, 8, true, true, false, 0, belt))).toBeLessThan(0.2);
		expect(
			Math.abs(boundaryProfile(...closing(8), true, true, false, 6 * belt, belt))
		).toBeLessThan(0.01);
	});
});

describe('tectonic relief', () => {
	function landHeights(world: World) {
		const height = world.fields.get(FIELD_HEIGHT)!;
		const tectonics = world.fields.get(FIELD_TECTONICS)!;
		const belts: number[] = [];
		const quiet: number[] = [];
		const { extent } = world.metadata;
		for (let r = 0; r < height.height; r++) {
			const y = extent.minY + ((r + 0.5) / height.height) * (extent.maxY - extent.minY);
			for (let c = 0; c < height.width; c++) {
				const x = extent.minX + ((c + 0.5) / height.width) * (extent.maxX - extent.minX);
				const h = height.data[r * height.width + c]!;
				if (h <= 0) continue;
				const t = tectonics.sample(x, y);
				if (t > 0.4) belts.push(h);
				else if (Math.abs(t) < 0.05) quiet.push(h);
			}
		}
		const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(list.length, 1);
		return { belts: mean(belts), quiet: mean(quiet), beltCells: belts.length };
	}

	it('raises mountains where plates collide', async () => {
		const world = await generate('tectonic-relief');
		const { belts, quiet, beltCells } = landHeights(world);
		expect(beltCells).toBeGreaterThan(50);
		expect(belts).toBeGreaterThan(2 * quiet);
	});

	it('leaves the relief to noise at zero tectonic influence', async () => {
		// Belts can still be higher than plate interiors by chance, so this is
		// a comparison with the plates switched on rather than a fixed ratio.
		const on = landHeights(await generate('tectonic-relief'));
		const off = landHeights(
			await generate('tectonic-relief', undefined, (w) =>
				setStepParameter(w, 'height', 'tectonicInfluence', 0)
			)
		);
		expect(on.belts / on.quiet).toBeGreaterThan(1.5 * (off.belts / off.quiet));
	});

	it('changes the relief when the plates change', async () => {
		const a = await generate('tectonic-relief', undefined, (w) =>
			setStepParameter(w, 'plates', 'plateCount', 3)
		);
		const b = await generate('tectonic-relief', undefined, (w) =>
			setStepParameter(w, 'plates', 'plateCount', 12)
		);
		const ha = a.fields.get(FIELD_HEIGHT)!.data;
		const hb = b.fields.get(FIELD_HEIGHT)!.data;
		let differ = 0;
		for (let i = 0; i < ha.length; i++) if (Math.abs(ha[i]! - hb[i]!) > 50) differ += 1;
		expect(differ / ha.length).toBeGreaterThan(0.1);
	});
});

describe('regions on a planet', () => {
	it('keep a sensible shape on the ground at high latitude', async () => {
		// Built in plain longitude and latitude, cells near the poles came out
		// several times taller than wide on the ground, and the coast drawn
		// from them grew a comb of north-south teeth.
		const world = createWorld({ seed: 'polar', extent: GLOBE_EXTENT });
		setStepParameter(world, 'height', 'resolution', 256);
		const { runStep } = await import('../../src/lib/world/pipeline/pipeline.js');
		await runStep(world, 'controlPoints');
		await runStep(world, 'regions');
		const ratios: number[] = [];
		world.graphs.get(GRAPH_REGIONS)!.forEachNode((_id, raw) => {
			const a = raw as unknown as RegionAttributes;
			if (Math.abs(a.site[1]) < 60 || Math.abs(a.site[1]) > 80) return;
			const ring = (world.geometries.get(a.geometryId) as { coordinates: [number, number][][] })
				.coordinates[0]!;
			const xs = ring.map(([x]) => x);
			const ys = ring.map(([, y]) => y);
			const wide = (Math.max(...xs) - Math.min(...xs)) * Math.cos((a.site[1] * Math.PI) / 180);
			const tall = Math.max(...ys) - Math.min(...ys);
			ratios.push(tall / wide);
		});
		ratios.sort((p, q) => p - q);
		const median = ratios[Math.floor(ratios.length / 2)]!;
		expect(ratios.length).toBeGreaterThan(20);
		expect(median).toBeGreaterThan(0.6);
		expect(median).toBeLessThan(1.6);
	}, 60000);
});
