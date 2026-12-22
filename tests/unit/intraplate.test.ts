import { readFileSync } from 'node:fs';
import { JsonWorldSerializer } from '../../src/lib/world/serialization/serializer.js';
import { describe, expect, it } from 'vitest';
import {
	createWorld,
	defaultHotspotCountFor,
	GLOBE_EXTENT,
	recordEdit,
	setStepParameter
} from '../../src/lib/world/model/world.js';
import {
	artifactState,
	invalidateDownstream,
	orderedSteps,
	runStale,
	runStep
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_HOTSPOTS,
	ARTIFACT_INTRAPLATE,
	ARTIFACT_PLATES,
	extentHeight,
	extentWidth,
	FIELD_HOTSPOT_RELIEF,
	FIELD_LAND_MASK,
	FIELD_REGION_CELLS,
	FIELD_SUTURE_RELIEF,
	FIELD_TECTONICS,
	GRAPH_HOTSPOTS,
	GRAPH_HOTSPOT_TRACKS,
	GRAPH_PLATES,
	GRAPH_REGIONS,
	spansGlobe
} from '../../src/lib/world/model/types.js';
import type { World, WorldExtent } from '../../src/lib/world/model/types.js';
import type { MultiLineStringGeometry, Position } from '../../src/lib/world/geometry/geometry.js';
import type { RegionAttributes } from '../../src/lib/world/generation/steps/regions.js';
import { regionOrder } from '../../src/lib/world/generation/regionRaster.js';
import { resampleNearest } from '../../src/lib/world/generation/resample.js';
import {
	chamferNearest,
	signedCoastDistance
} from '../../src/lib/world/generation/distanceField.js';
import { gridGeometry } from '../../src/lib/world/generation/gridGeometry.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';
import { arc, plateVelocity } from '../../src/lib/world/generation/steps/plates.js';
import type { PlateAttributes } from '../../src/lib/world/generation/steps/plates.js';
import {
	CUTOFF,
	INTRAPLATE_GEOMETRY_PREFIX,
	placeVolcanoes,
	SUTURES_GEOMETRY_ID,
	SWELL_RADIUS,
	sutureProfile,
	traceTrack,
	trackLength
} from '../../src/lib/world/generation/steps/intraplate.js';
import type { HotspotTrackAttributes } from '../../src/lib/world/generation/steps/intraplate.js';
import type { HotspotAttributes } from '../../src/lib/world/generation/steps/hotspots.js';

/** A hotspot as placed, with what the intra-plate stage found for it. */
type Hotspot = HotspotAttributes & HotspotTrackAttributes;

/** Runs the pipeline only as far as the intra-plate stage: the rest is not needed here. */
async function generate(
	seed: string,
	extent?: WorldExtent,
	tune: (world: World) => void = () => {}
): Promise<World> {
	const world = createWorld(extent ? { seed, extent } : { seed });
	tune(world);
	await runUpToIntraplate(world);
	return world;
}

/**
 * The planet the track tests read, pinned as it was before the Poisson-disc
 * sampler: it has hotspots whose plates move fast and far enough to measure.
 */
const tracksPlanet = (trackAge: number): Promise<World> =>
	generate('tracks', GLOBE_EXTENT, (w) => {
		setStepParameter(w, 'controlPoints', 'sampler', 'dart');
		setStepParameter(w, 'intraplate', 'trackAge', trackAge);
	});

async function runUpToIntraplate(world: World): Promise<void> {
	for (const step of orderedSteps()) {
		const states = step.outputs.map((o) => artifactState(world, o));
		if (states.some((s) => s !== 'valid')) await runStep(world, step.id);
		if (step.id === 'intraplate') return;
	}
}

/** Sets a plate moving as the editor does: in place, with what is built from it stale. */
function movePlate(world: World, plateId: string, speed: number, heading: number): void {
	recordEdit(world, { kind: 'setPlateMotion', target: ARTIFACT_PLATES, plateId, speed, heading });
	invalidateDownstream(world, ARTIFACT_PLATES);
}

function hotspots(world: World): [string, Hotspot][] {
	const graph = world.graphs.get(GRAPH_HOTSPOTS)!;
	const tracks = world.graphs.get(GRAPH_HOTSPOT_TRACKS)!;
	return graph
		.nodes()
		.sort()
		.map((id) => [
			id,
			{
				...(graph.getNodeAttributes(id) as unknown as HotspotAttributes),
				...(tracks.getNodeAttributes(id) as unknown as HotspotTrackAttributes)
			}
		]);
}

function trackOf(world: World, hotspot: Hotspot): Position[] {
	if (!hotspot.trackGeometryId) return [hotspot.position];
	const geometry = world.geometries.get(hotspot.trackGeometryId) as MultiLineStringGeometry;
	return geometry.coordinates.flat();
}

/** The region-cell lattice of a world, to look places up in. */
function lattice(world: World) {
	const cells = world.fields.get(FIELD_REGION_CELLS)!;
	const { extent } = world.metadata;
	const regions = world.graphs.get(GRAPH_REGIONS)!;
	const order = regionOrder(regions);
	const plateOfRegion = order.map(
		(id) => (regions.getNodeAttributes(id) as unknown as RegionAttributes).plate!
	);
	const cellAt = (lon: number, lat: number): number => {
		let x = lon;
		if (spansGlobe(extent)) {
			const w = extentWidth(extent);
			x = ((((lon - extent.minX) % w) + w) % w) + extent.minX;
		}
		const col = Math.floor(((x - extent.minX) / extentWidth(extent)) * cells.width);
		const row = Math.floor(((lat - extent.minY) / extentHeight(extent)) * cells.height);
		if (col < 0 || col >= cells.width || row < 0 || row >= cells.height) return -1;
		return row * cells.width + col;
	};
	const centre = (i: number): Position => [
		extent.minX + (((i % cells.width) + 0.5) / cells.width) * extentWidth(extent),
		extent.minY + ((Math.floor(i / cells.width) + 0.5) / cells.height) * extentHeight(extent)
	];
	const plateAt = (lon: number, lat: number): string | undefined => {
		const i = cellAt(lon, lat);
		const r = i >= 0 ? cells.data[i]! : -1;
		return r >= 0 ? plateOfRegion[r] : undefined;
	};
	const spacing = Math.sqrt((extentWidth(extent) * extentHeight(extent)) / order.length);
	const land = (() => {
		const mask = world.fields.get(FIELD_LAND_MASK)!;
		return resampleNearest(mask.data, mask.width, mask.height, cells.width, cells.height);
	})();
	return { cells, cellAt, centre, plateAt, spacing, land, order, plateOfRegion, regions };
}

function headingOf(from: Position, to: Position): number {
	let dLon = to[0] - from[0];
	if (dLon > 180) dLon -= 360;
	if (dLon < -180) dLon += 360;
	const east = dLon * Math.cos((from[1] * Math.PI) / 180);
	return (Math.atan2(east, to[1] - from[1]) * 180) / Math.PI;
}

function angleBetween(a: number, b: number): number {
	return Math.abs(((a - b + 540) % 360) - 180);
}

describe('hotspots', () => {
	it('follows the hotspot count, each inside the world and under one plate', async () => {
		const world = await generate('hotspots', undefined, (w) =>
			setStepParameter(w, 'hotspots', 'count', 5)
		);
		expect(artifactState(world, ARTIFACT_INTRAPLATE)).toBe('valid');
		const list = hotspots(world);
		expect(list.length).toBe(5);
		const { extent } = world.metadata;
		const plates = world.graphs.get(GRAPH_PLATES)!;
		const { plateAt } = lattice(world);
		for (const [id, hotspot] of list) {
			const [x, y] = hotspot.position;
			expect(x, id).toBeGreaterThanOrEqual(extent.minX);
			expect(x, id).toBeLessThanOrEqual(extent.maxX);
			expect(y, id).toBeGreaterThanOrEqual(extent.minY);
			expect(y, id).toBeLessThanOrEqual(extent.maxY);
			expect(plates.hasNode(hotspot.plate), id).toBe(true);
			expect(plateAt(x, y), id).toBe(hotspot.plate);
		}
	});

	it('stays put when a plate moves', async () => {
		const world = await generate('hotspots');
		const before = hotspots(world).map(([id, h]) => [id, h.position]);
		const plateId = hotspots(world)[0]![1].plate;
		movePlate(world, plateId, 9, 123);
		expect(artifactState(world, ARTIFACT_HOTSPOTS)).toBe('valid');
		expect(artifactState(world, ARTIFACT_INTRAPLATE)).toBe('dirty');
		await runUpToIntraplate(world);
		expect(hotspots(world).map(([id, h]) => [id, h.position])).toEqual(before);
	});

	it('leaves no hotspot, no track and no relief at a count of 0', async () => {
		const world = await generate('hotspots', undefined, (w) =>
			setStepParameter(w, 'hotspots', 'count', 0)
		);
		expect(hotspots(world).length).toBe(0);
		expect(world.fields.get(FIELD_HOTSPOT_RELIEF)!.data.every((v) => v === 0)).toBe(true);
		for (const id of world.geometries.ids()) {
			expect(id.startsWith(`${INTRAPLATE_GEOMETRY_PREFIX}track/`)).toBe(false);
		}
	});
});

describe('hotspot tracks', () => {
	const spinning = (speedAtEquator: number) => ({
		pole: [0, 90] as Position,
		// One degree per Myr is 11.12 cm/yr at the equator.
		rotationRate: speedAtEquator / 11.12
	});

	it('runs the way its plate moves, speed times age long', () => {
		const track = traceTrack([0, 0], spinning(5), 80, 0.25, () => true);
		expect(angleBetween(headingOf(track.points[0]!, track.points[1]!), 90)).toBeLessThan(1);
		expect(trackLength(track.points) * 111.195).toBeCloseTo(4000, -1);
		expect(track.ages[track.ages.length - 1]).toBeCloseTo(80, 6);
	});

	it('is twice as long on a plate twice as fast', () => {
		const slow = traceTrack([10, 20], spinning(4), 50, 0.25, () => true);
		const fast = traceTrack([10, 20], spinning(8), 50, 0.25, () => true);
		expect(trackLength(fast.points) / trackLength(slow.points)).toBeCloseTo(2, 2);
	});

	it('stops at the edge of its plate', () => {
		const track = traceTrack([0, 0], spinning(5), 80, 0.25, (lon) => lon <= 12);
		const last = track.points[track.points.length - 1]!;
		expect(last[0]).toBeLessThanOrEqual(12);
		expect(last[0]).toBeGreaterThan(11.5);
		expect(track.ages[track.ages.length - 1]).toBeLessThan(80);
	});

	it('leaves each hotspot with its plate, and stays on that plate', async () => {
		const world = await tracksPlanet(20);
		const plates = world.graphs.get(GRAPH_PLATES)!;
		const { plateAt } = lattice(world);
		let checked = 0;
		for (const [id, hotspot] of hotspots(world)) {
			const track = trackOf(world, hotspot);
			for (const [x, y] of track) expect(plateAt(x, y), id).toBe(hotspot.plate);
			if (track.length < 2) continue;
			const plate = plates.getNodeAttributes(hotspot.plate) as unknown as PlateAttributes;
			const [ve, vn] = plateVelocity(plate, hotspot.position[0], hotspot.position[1]);
			const heading = (Math.atan2(ve, vn) * 180) / Math.PI;
			expect(angleBetween(headingOf(track[0]!, track[1]!), heading), id).toBeLessThan(3);
			checked += 1;
		}
		expect(checked).toBeGreaterThan(5);
	}, 60_000);

	it('doubles in length when its plate goes twice as fast', async () => {
		const world = await tracksPlanet(10);
		const plates = world.graphs.get(GRAPH_PLATES)!;
		const plateId = hotspots(world).find(([, h]) => h.trackLength > 0)![1].plate;
		const plate = plates.getNodeAttributes(plateId) as unknown as PlateAttributes;
		// Setting a motion by hand puts the pole square to it, so first set the
		// plate's own speed and heading, then twice the speed: same pole, twice
		// the rate.
		movePlate(world, plateId, plate.speed, plate.heading);
		await runUpToIntraplate(world);
		const before = new Map(hotspots(world).map(([id, h]) => [id, h]));
		movePlate(world, plateId, plate.speed * 2, plate.heading);
		await runUpToIntraplate(world);
		let doubled = 0;
		for (const [id, after] of hotspots(world)) {
			const old = before.get(id)!;
			if (old.plate !== plateId) continue;
			const plateNow = world.graphs
				.get(GRAPH_PLATES)!
				.getNodeAttributes(plateId) as unknown as PlateAttributes;
			const [ve, vn] = plateVelocity(plateNow, after.position[0], after.position[1]);
			// Full length at the new speed: speed (cm/yr) times 10 Myr, in km.
			const full = Math.hypot(ve, vn) * 10 * 10;
			if (after.trackLength > 0.97 * full) {
				expect(after.trackLength / old.trackLength, id).toBeCloseTo(2, 1);
				doubled += 1;
			} else {
				expect(after.trackLength, id).toBeGreaterThanOrEqual(old.trackLength * 0.99);
			}
		}
		expect(doubled).toBeGreaterThan(0);
	}, 60_000);

	it('turns with its plate, and no other track changes', async () => {
		const world = await tracksPlanet(20);
		const before = new Map(hotspots(world).map(([id, h]) => [id, trackOf(world, h)]));
		const moved = hotspots(world).find(([, h]) => h.trackLength > 0)![1].plate;
		const plate = world.graphs
			.get(GRAPH_PLATES)!
			.getNodeAttributes(moved) as unknown as PlateAttributes;
		movePlate(world, moved, plate.speed, plate.heading + 90);
		await runUpToIntraplate(world);
		for (const [id, hotspot] of hotspots(world)) {
			const track = trackOf(world, hotspot);
			if (hotspot.plate === moved) {
				if (before.get(id)!.length > 1) expect(track, id).not.toEqual(before.get(id));
			} else {
				expect(track, id).toEqual(before.get(id));
			}
		}
	}, 60_000);
});

describe('hotspot relief', () => {
	it('is highest at the hotspot, within 0 to 1, and nothing beyond the swell', async () => {
		const world = await generate('relief', undefined, (w) =>
			setStepParameter(w, 'hotspots', 'count', 4)
		);
		const field = world.fields.get(FIELD_HOTSPOT_RELIEF)!;
		const { cellAt, centre, spacing } = lattice(world);
		const list = hotspots(world);
		for (const v of field.data) {
			expect(v).toBeGreaterThanOrEqual(0);
			expect(v).toBeLessThanOrEqual(1);
		}
		const swell = CUTOFF * SWELL_RADIUS * spacing;
		for (const [id, hotspot] of list) {
			const [hx, hy] = hotspot.position;
			if (
				list.some(
					([other, h]) => other !== id && arc(hx, hy, h.position[0], h.position[1]) < 2 * swell
				)
			) {
				continue;
			}
			let best = -1;
			let bestCell = -1;
			for (let i = 0; i < field.data.length; i++) {
				const [x, y] = centre(i);
				if (arc(hx, hy, x, y) > swell) continue;
				if (field.data[i]! > best) {
					best = field.data[i]!;
					bestCell = i;
				}
			}
			const home = cellAt(hx, hy);
			const w = field.width;
			expect(Math.abs((bestCell % w) - (home % w)), id).toBeLessThanOrEqual(2);
			expect(Math.abs(Math.floor(bestCell / w) - Math.floor(home / w)), id).toBeLessThanOrEqual(2);
		}
		// Beyond every swell and every track, nothing.
		const tracks = list.flatMap(([, h]) => trackOf(world, h));
		for (let i = 0; i < field.data.length; i += 5) {
			const [x, y] = centre(i);
			if (tracks.every(([tx, ty]) => arc(x, y, tx, ty) > swell)) {
				expect(field.data[i], `cell ${i}`).toBe(0);
			}
		}
	});

	it('makes older volcanoes lower', () => {
		const track = traceTrack([0, 0], { pole: [0, 90], rotationRate: 0.5 }, 80, 0.1, () => true);
		const volcanoes = placeVolcanoes(track, 80, 0.4, rngFromString('volcanoes'));
		expect(volcanoes.length).toBeGreaterThan(30);
		const third = Math.floor(volcanoes.length / 3);
		const mean = (list: typeof volcanoes) =>
			list.reduce((sum, v) => sum + v.height, 0) / list.length;
		expect(mean(volcanoes.slice(-third))).toBeLessThan(mean(volcanoes.slice(0, third)));
		for (let i = 1; i < volcanoes.length; i++) {
			expect(volcanoes[i]!.age).toBeGreaterThan(volcanoes[i - 1]!.age);
		}
	});
});

describe('sutures', () => {
	it('lie on land only, out of active belts, with stretches high and low', async () => {
		const world = await generate('sutures');
		const field = world.fields.get(FIELD_SUTURE_RELIEF)!;
		const { land, cellAt } = lattice(world);
		const uplift = world.fields.get(FIELD_TECTONICS)!;
		expect(uplift.width).toBe(field.width);
		let onLand = 0;
		for (let i = 0; i < field.data.length; i++) {
			if (land[i]! < 0.5) expect(field.data[i], `sea cell ${i}`).toBe(0);
			if (Math.abs(uplift.data[i]!) >= 0.25) expect(field.data[i], `belt cell ${i}`).toBe(0);
			if (field.data[i]! > 0.5) onLand += 1;
		}
		expect(onLand).toBeGreaterThan(0);
		const sutures = world.geometries.get(SUTURES_GEOMETRY_ID) as MultiLineStringGeometry;
		expect(sutures.type).toBe('MultiLineString');
		const values = sutures.coordinates.flat().map(([x, y]) => field.data[cellAt(x, y)]!);
		expect(values.some((v) => v > 0.5)).toBe(true);
		expect(values.some((v) => v < 0.05)).toBe(true);
	});

	it('cross continents away from today’s plate boundaries', async () => {
		const world = await generate('sutures');
		const { cells, cellAt, spacing, plateOfRegion, land } = lattice(world);
		const { extent } = world.metadata;
		const grid = gridGeometry(extent, cells.width, cells.height);
		const plateAtCell = (i: number) =>
			cells.data[i]! >= 0 ? plateOfRegion[cells.data[i]!] : undefined;
		const onBoundary = (i: number) => {
			const col = i % cells.width;
			const neighbours = [
				col > 0 ? i - 1 : -1,
				col < cells.width - 1 ? i + 1 : -1,
				i - cells.width,
				i + cells.width
			];
			return neighbours.some(
				(j) =>
					j >= 0 &&
					j < cells.data.length &&
					plateAtCell(j) !== undefined &&
					plateAtCell(j) !== plateAtCell(i)
			);
		};
		const options = {
			width: cells.width,
			height: cells.height,
			cellWidth: grid.cellWidth,
			cellHeight: grid.cellHeight,
			wrapX: grid.wrapX
		};
		const { distance } = chamferNearest(onBoundary, options);
		const coast = signedCoastDistance(land, options);
		const sutures = world.geometries.get(SUTURES_GEOMETRY_ID) as MultiLineStringGeometry;
		const points = sutures.coordinates.flat();
		const away = points.filter(([x, y]) => distance[cellAt(x, y)]! > 0.5 * spacing).length;
		expect(away / points.length).toBeGreaterThan(0.5);
		expect(points.some(([x, y]) => coast[cellAt(x, y)]! > spacing)).toBe(true);
	});

	it('spread wide: still above half the peak half a width away', () => {
		expect(sutureProfile(0, 1.5)).toBe(1);
		expect(sutureProfile(0.75, 1.5)).toBeGreaterThan(0.5);
		expect(sutureProfile(5, 1.5)).toBe(0);
	});

	it('need at least two older plates', async () => {
		const world = await generate('sutures', undefined, (w) =>
			setStepParameter(w, 'intraplate', 'olderPlateCount', 1)
		);
		expect(world.fields.get(FIELD_SUTURE_RELIEF)!.data.every((v) => v === 0)).toBe(true);
		expect(world.geometries.get(SUTURES_GEOMETRY_ID)).toBeUndefined();
	});
});

describe('intra-plate outputs', () => {
	it('holds a point per hotspot, a line per track and the sutures', async () => {
		const world = await generate('outputs', GLOBE_EXTENT);
		const list = hotspots(world);
		expect(list.length).toBe(defaultHotspotCountFor(GLOBE_EXTENT));
		for (const [id, hotspot] of list) {
			const point = world.geometries.get(hotspot.geometryId);
			expect(point, id).toEqual({ type: 'Point', coordinates: expect.any(Array) });
			if (hotspot.trackLength > 0) {
				const track = world.geometries.get(hotspot.trackGeometryId!) as MultiLineStringGeometry;
				expect(track.type, id).toBe('MultiLineString');
				for (const line of track.coordinates) {
					expect(line.length).toBeGreaterThan(1);
					for (let i = 1; i < line.length; i++) {
						expect(Math.abs(line[i]![0] - line[i - 1]![0])).toBeLessThan(180);
					}
				}
			}
		}
		expect(list.filter(([, h]) => h.trackLength > 0).length).toBeGreaterThan(list.length / 2);
		expect(world.geometries.get(SUTURES_GEOMETRY_ID)?.type).toBe('MultiLineString');
	}, 60_000);

	it('is the same from the same seed', async () => {
		const a = await generate('same');
		const b = await generate('same');
		expect(a.graphs.get(GRAPH_HOTSPOTS)!.export()).toEqual(b.graphs.get(GRAPH_HOTSPOTS)!.export());
		for (const id of [FIELD_HOTSPOT_RELIEF, FIELD_SUTURE_RELIEF]) {
			expect(Array.from(a.fields.get(id)!.data)).toEqual(Array.from(b.fields.get(id)!.data));
		}
		expect(a.geometries.get(SUTURES_GEOMETRY_ID)).toEqual(b.geometries.get(SUTURES_GEOMETRY_ID));
	});

	it('runs after tectonics and before height, and follows plate edits', async () => {
		const order = orderedSteps().map((s) => s.id);
		expect(order.indexOf('hotspots')).toBe(order.indexOf('tectonics') + 1);
		expect(order.indexOf('intraplate')).toBe(order.indexOf('hotspots') + 1);
		expect(order.indexOf('skeleton')).toBe(order.indexOf('intraplate') + 1);
		expect(order.indexOf('height')).toBe(order.indexOf('skeleton') + 1);
		const world = createWorld({ seed: 'order' });
		await runStale(world);
		const plateId = world.graphs.get(GRAPH_PLATES)!.nodes()[0]!;
		movePlate(world, plateId, 7, 45);
		expect(artifactState(world, ARTIFACT_HOTSPOTS)).toBe('valid');
		expect(artifactState(world, ARTIFACT_INTRAPLATE)).toBe('dirty');
		expect(artifactState(world, 'height')).toBe('dirty');
	});
});

describe('hotspots stage', () => {
	it('places the hotspots the intra-plate stage placed before it existed', async () => {
		// Saved by the build before the hotspots stage, which stored positions
		// rounded to 4 decimals.
		const doc = JSON.parse(
			readFileSync('tests/unit/fixtures/world-before-hotspots.json', 'utf8')
		) as {
			graphs: Record<string, { nodes: { key: string; attributes: { position: Position } }[] }>;
		};
		const saved = doc.graphs.hotspots!.nodes;
		expect(saved.length).toBeGreaterThan(0);
		const world = await generate('saved-before', undefined, (w) => {
			const p = w.pipeline.stepParams;
			// Saved before the Poisson-disc sampler.
			p.controlPoints = { ...p.controlPoints, count: 40, sampler: 'dart' };
			// Saved before continental islands, which would cut straits.
			p.landMask = { ...p.landMask, continentalIslands: 0 };
			p.height = { ...p.height, resolution: 32 };
		});
		const now = hotspots(world);
		expect(now.map(([id]) => id)).toEqual(saved.map((n) => n.key).sort());
		for (const [id, hotspot] of now) {
			const old = saved.find((n) => n.key === id)!.attributes.position;
			expect(hotspot.position[0], id).toBeCloseTo(old[0], 4);
			expect(hotspot.position[1], id).toBeCloseTo(old[1], 4);
			expect(hotspot.manual, id).toBe(false);
		}
		// And the relief built from them is the relief the build before made.
		const reloaded = new JsonWorldSerializer().parse(
			readFileSync('tests/unit/fixtures/world-before-hotspots.json', 'utf8')
		);
		for (const id of [FIELD_HOTSPOT_RELIEF, FIELD_SUTURE_RELIEF]) {
			expect(Array.from(world.fields.require(id).data), id).toEqual(
				Array.from(reloaded.fields.require(id).data)
			);
		}
	});
});
