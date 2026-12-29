import { describe, expect, it } from 'vitest';
import {
	createWorld,
	GLOBE_EXTENT,
	recordEdit,
	setStepParameter
} from '../../src/lib/world/model/world.js';
import {
	artifactState,
	invalidateDownstream,
	runStale
} from '../../src/lib/world/pipeline/pipeline.js';
import {
	ARTIFACT_COASTLINE,
	ARTIFACT_LAND_MASK,
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	GRAPH_COASTLINE,
	GRAPH_REGIONS
} from '../../src/lib/world/model/types.js';
import type { World, WorldExtent } from '../../src/lib/world/model/types.js';
import type { RegionId } from '../../src/lib/world/model/ids.js';
import type {
	MultiLineStringGeometry,
	PolygonGeometry
} from '../../src/lib/world/geometry/geometry.js';
import { ringSignedArea, ringSphericalArea } from '../../src/lib/world/geometry/geometry.js';
import { CubeSphereGrid } from '../../src/lib/world/fields/cubeSphere.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';
import type { CoastlineNodeAttributes } from '../../src/lib/world/generation/steps/coastline.js';
import {
	contourFeatures,
	DEFAULT_CONTOURS,
	traceContourLines,
	traceContours
} from '../../src/lib/rendering/contours.js';
import type { ContourOptions } from '../../src/lib/rendering/contours.js';

async function generate(
	seed: string,
	extent?: WorldExtent,
	simplify?: number,
	sampler?: string
): Promise<World> {
	const world = createWorld(extent ? { seed, extent } : { seed });
	if (sampler) setStepParameter(world, 'controlPoints', 'sampler', sampler);
	if (simplify !== undefined) setStepParameter(world, 'coastline', 'simplify', simplify);
	await runStale(world);
	return world;
}

function landPolygons(world: World): PolygonGeometry[] {
	const graph = world.graphs.get(GRAPH_COASTLINE)!;
	return graph
		.filterNodes((_id, a) => (a as CoastlineNodeAttributes).kind === 'land')
		.map(
			(id) =>
				world.geometries.get(
					(graph.getNodeAttributes(id) as CoastlineNodeAttributes).geometryId
				) as PolygonGeometry
		);
}

/**
 * Share of cells whose centre falls on the side of the traced coast the mask
 * says it should.
 *
 * By scanline rather than a point-in-polygon test per cell: a planet is a
 * million cells, and the polygons are thousands of vertices.
 */
function agreement(world: World): number {
	// The coast is traced on the mask's grid, so that is where it is checked,
	// against the land: the ground above the sea.
	const height = world.fields.get(FIELD_LAND_MASK)!;
	const mask = landFromElevation(world, height.width, height.height);
	const { extent } = world.metadata;
	if (height.grid instanceof CubeSphereGrid) return agreementOnSphere(world, height.grid, mask);
	const edges = landPolygons(world).flatMap((polygon) =>
		polygon.coordinates.flatMap((ring) => ring.slice(1).map((b, i) => [ring[i]!, b] as const))
	);
	let right = 0;
	for (let r = 0; r < height.height; r++) {
		const y = extent.minY + ((r + 0.5) / height.height) * (extent.maxY - extent.minY);
		// Where this row crosses the outlines, in order: inside between pairs.
		const crossings: number[] = [];
		for (const [a, b] of edges) {
			if (a[1] > y !== b[1] > y)
				crossings.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
		}
		crossings.sort((p, q) => p - q);
		let next = 0;
		let inside = false;
		for (let c = 0; c < height.width; c++) {
			const x = extent.minX + ((c + 0.5) / height.width) * (extent.maxX - extent.minX);
			while (next < crossings.length && crossings[next]! < x) {
				inside = !inside;
				next += 1;
			}
			if (inside === mask[r * height.width + c]! >= 0.5) right += 1;
		}
	}
	return right / (height.width * height.height);
}

/**
 * The same for a planet on the cube-sphere, whose cells lie in no rows of
 * latitude and whose polygons run on past the antimeridian: a cell is on land
 * if, looked at a whole turn to either side too, some polygon holds it once.
 */
function agreementOnSphere(world: World, grid: CubeSphereGrid, mask: Float32Array): number {
	const BANDS = 1440;
	const bandOf = (y: number) => Math.min(BANDS - 1, Math.floor(((y + 90) / 180) * BANDS));
	const bands: [number, number, number, number][][] = Array.from({ length: BANDS }, () => []);
	for (const polygon of landPolygons(world)) {
		for (const ring of polygon.coordinates) {
			for (let i = 1; i < ring.length; i++) {
				const [ax, ay] = ring[i - 1]!;
				const [bx, by] = ring[i]!;
				for (let b = bandOf(Math.min(ay, by)); b <= bandOf(Math.max(ay, by)); b++)
					bands[b]!.push([ax, ay, bx, by]);
			}
		}
	}
	let right = 0;
	for (let i = 0; i < grid.cellCount; i++) {
		const [x, y] = grid.lonLatOf(i, [0, 0]);
		const past = [0, 0, 0];
		for (const [ax, ay, bx, by] of bands[bandOf(y)]!) {
			if (ay > y === by > y) continue;
			const at = ax + ((y - ay) / (by - ay)) * (bx - ax);
			for (let k = 0; k < 3; k++) if (at > x + 360 * (k - 1)) past[k]!++;
		}
		if (past.some((n) => n % 2 === 1) === mask[i]! >= 0.5) right++;
	}
	return right / grid.cellCount;
}

describe('coastline stage', () => {
	it('produces land and water bodies, each a polygon, land with a shore', async () => {
		const world = await generate('coast');
		expect(artifactState(world, ARTIFACT_COASTLINE)).toBe('valid');
		const graph = world.graphs.get(GRAPH_COASTLINE)!;
		const kinds = new Set<string>();
		graph.forEachNode((_id, raw) => {
			const a = raw as CoastlineNodeAttributes;
			kinds.add(a.kind);
			expect(world.geometries.get(a.geometryId)?.type).toBe('Polygon');
			expect(a.area).toBeGreaterThan(0);
			if (a.kind === 'land') {
				expect(world.geometries.get(a.shoreGeometryId!)?.type).toBe('MultiLineString');
			} else {
				expect(a.shoreGeometryId).toBeUndefined();
			}
		});
		expect([...kinds].sort()).toEqual(['land', 'water']);
	});

	it('covers the world with land and water exactly once', async () => {
		// Water is traced from the same values with the sign turned over, so
		// the two partition the map: areas sum to the whole, with nothing
		// counted twice along the shore.
		const world = await generate('coast');
		const { extent } = world.metadata;
		const graph = world.graphs.get(GRAPH_COASTLINE)!;
		let planar = 0;
		graph.forEachNode((_id, raw) => {
			const polygon = world.geometries.get(
				(raw as CoastlineNodeAttributes).geometryId
			) as PolygonGeometry;
			const [outer, ...holes] = polygon.coordinates;
			planar += Math.abs(ringSignedArea(outer!));
			for (const hole of holes) planar -= Math.abs(ringSignedArea(hole));
		});
		const box = (extent.maxX - extent.minX) * (extent.maxY - extent.minY);
		expect(planar / box).toBeCloseTo(1, 4);
	});

	for (const [label, extent] of [
		['a region', undefined],
		['a planet', GLOBE_EXTENT]
	] as const) {
		it(`follows the elevation, islands included, cell for cell on ${label}, unsimplified`, async () => {
			// The coast is traced from a field whose sign is the land's, so
			// without simplification no cell can end up on the wrong side.
			const world = await generate('coast', extent, 0);
			expect(agreement(world)).toBe(1);
		});
	}

	it('stays within a hair of the mask once simplified', async () => {
		const world = await generate('coast');
		expect(agreement(world)).toBeGreaterThan(0.995);
	});

	it('never draws the edge of the world as coast', async () => {
		const world = await generate('coast', GLOBE_EXTENT);
		const { extent } = world.metadata;
		const edge = (x: number, y: number) =>
			x === extent.minX || x === extent.maxX || y === extent.minY || y === extent.maxY;
		world.graphs.get(GRAPH_COASTLINE)!.forEachNode((_id, raw) => {
			const attributes = raw as CoastlineNodeAttributes;
			if (attributes.kind !== 'land') return;
			const shore = world.geometries.get(attributes.shoreGeometryId!) as MultiLineStringGeometry;
			for (const line of shore.coordinates) {
				for (let i = 1; i < line.length; i++) {
					const [ax, ay] = line[i - 1]!;
					const [bx, by] = line[i]!;
					const alongWest = ax === extent.minX && bx === extent.minX;
					const alongEast = ax === extent.maxX && bx === extent.maxX;
					const alongPole =
						(ay === extent.minY && by === extent.minY) ||
						(ay === extent.maxY && by === extent.maxY);
					expect(alongWest || alongEast || alongPole, `${edge(ax, ay)}`).toBe(false);
				}
			}
		});
	});

	it('tiles a planet, its poles included', async () => {
		// This one has land over its north pole and sea over the other.
		const world = await generate('coast', GLOBE_EXTENT);
		expect(agreement(world)).toBeGreaterThan(0.995);
		const graph = world.graphs.get(GRAPH_COASTLINE)!;
		const bodies = graph.mapNodes((id) => {
			const a = graph.getNodeAttributes(id) as CoastlineNodeAttributes;
			const { coordinates } = world.geometries.get(a.geometryId) as PolygonGeometry;
			const shore = a.shoreGeometryId
				? (world.geometries.get(a.shoreGeometryId) as MultiLineStringGeometry).coordinates
				: [];
			return { id, kind: a.kind, rings: coordinates, shore };
		});
		let area = 0;
		for (const { rings } of bodies) {
			const [outer, ...holes] = rings;
			area += ringSphericalArea(outer!);
			for (const hole of holes) area -= ringSphericalArea(hole);
		}
		const sphere = 4 * Math.PI * (180 / Math.PI) ** 2;
		expect(Math.abs(area / sphere - 1)).toBeLessThan(0.001);

		// One polygon to each pole, closed along the pole's latitude.
		for (const [pole, kind] of [
			[90, 'land'],
			[-90, 'water']
		] as const) {
			const over = bodies.filter(({ rings }) => rings[0]!.some(([, y]) => y === pole));
			expect(over.map((body) => body.kind)).toEqual([kind]);
			const along = over[0]!.rings[0]!.filter(([, y]) => y === pole).map(([x]) => x);
			expect(Math.max(...along) - Math.min(...along)).toBeCloseTo(360, 4);
		}
		// The shore of the land is one line round the pole, and no more of it.
		const { shore, rings } = bodies.find((b) => b.rings[0]!.some(([, y]) => y === 90))!;
		const round = shore.filter((line) => Math.abs(line.at(-1)![0] - line[0]![0]) > 180);
		expect(round).toHaveLength(1);
		expect(Math.abs(round[0]!.at(-1)![0] - round[0]![0]![0])).toBeCloseTo(360, 4);
		expect(round[0]!.at(-1)![1]).toBeCloseTo(round[0]![0]![1], 4);
		expect(Math.max(...shore.flat().map(([, y]) => y))).toBeLessThan(90);
		for (const line of shore) {
			for (let i = 1; i < line.length; i++) {
				const [[ax, ay], [bx, by]] = [line[i - 1]!, line[i]!];
				// Straight north for a few cells, at most.
				if (Math.abs(ax - bx) < 1e-9) expect(Math.abs(ay - by)).toBeLessThan(1.5);
			}
		}
		// Within the map, but for what crosses the antimeridian.
		expect(rings.flat().every(([, y]) => Math.abs(y) <= 90)).toBe(true);
		// A lake in a landmass that does may lie past it altogether.
		for (const [outer] of bodies.map((body) => body.rings)) {
			const xs = outer!.map(([x]) => x);
			expect(Math.min(...xs)).toBeLessThan(180);
			expect(Math.max(...xs)).toBeGreaterThan(-180);
		}
	});

	it('draws land over the antimeridian whole', async () => {
		const world = await generate('coast', GLOBE_EXTENT);
		const graph = world.graphs.get(GRAPH_COASTLINE)!;
		expect(graph.size).toBe(0);
		const over = landPolygons(world).filter(({ coordinates: [outer] }) =>
			outer!.some(([x]) => Math.abs(x) > 180)
		);
		expect(over.length).toBeGreaterThan(0);
		for (const { coordinates } of over) {
			for (const ring of coordinates) {
				for (let i = 1; i < ring.length; i++) {
					const [[ax, ay], [bx, by]] = [ring[i - 1]!, ring[i]!];
					if (Math.abs(ay) > 85 || Math.abs(by) > 85) continue;
					expect(Math.abs(bx - ax) * Math.cos((ay * Math.PI) / 180)).toBeLessThan(3);
				}
			}
		}
	});

	it('redraws the coast when the land is edited', async () => {
		const world = await generate('coast');
		const before = JSON.stringify(landPolygons(world));
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const sea = regions.findNode((_id, a) => a.land !== true)! as RegionId;
		recordEdit(world, {
			kind: 'overrideRegionLandState',
			target: ARTIFACT_LAND_MASK,
			regionId: sea,
			land: true
		});
		// The second of the two calls the editor makes when a region is toggled.
		invalidateDownstream(world, ARTIFACT_LAND_MASK);
		expect(artifactState(world, ARTIFACT_COASTLINE)).not.toBe('valid');
		await runStale(world);
		expect(JSON.stringify(landPolygons(world))).not.toBe(before);
		expect(agreement(world)).toBeGreaterThan(0.995);
	});
});

describe('contour lines', () => {
	interface Level {
		level: number;
		kind: 'elevation' | 'depth';
		index: boolean;
		coordinates: [number, number][][];
	}
	function levels(
		world: World,
		kind: Level['kind'],
		options: Partial<ContourOptions> = {}
	): Level[] {
		const lines = traceContours(world.fields.get(FIELD_HEIGHT)!, {
			...DEFAULT_CONTOURS,
			...options
		});
		return lines.features
			.filter((f) => f.properties.label !== true)
			.map((f) => ({
				...(f.properties as Omit<Level, 'coordinates'>),
				coordinates: (f.geometry as MultiLineStringGeometry).coordinates as [number, number][][]
			}))
			.filter((a) => a.kind === kind)
			.sort((a, b) => Math.abs(a.level) - Math.abs(b.level));
	}

	it('draws a line at every interval and marks the index lines', async () => {
		const world = await generate('contours');
		const land = levels(world, 'elevation');
		expect(land.length).toBeGreaterThan(2);
		for (const a of land) {
			expect(a.level % 250).toBe(0);
			expect(a.index).toBe(a.level % 1000 === 0);
		}
		for (const a of levels(world, 'depth')) {
			expect(a.level).toBeLessThan(0);
			expect(-a.level % 1000).toBe(0);
		}
	});

	it('follows the interval it is given, and can draw nothing at sea', async () => {
		const world = await generate('contours');
		expect(levels(world, 'depth', { depthInterval: 0 })).toHaveLength(0);
		for (const a of levels(world, 'elevation', { interval: 500 })) expect(a.level % 500).toBe(0);
	});

	it('leaves sea level to the coastline', async () => {
		const world = await generate('contours');
		for (const a of [...levels(world, 'elevation'), ...levels(world, 'depth')]) {
			expect(a.level).not.toBe(0);
		}
	});

	it('is not part of the world', async () => {
		const world = await generate('contours');
		expect(world.geometries.ids().some((id) => id.startsWith('contours/'))).toBe(false);
	});

	it('adds each index level once more as whole lines, labelled with its height', async () => {
		const world = await generate('contours');
		const { features } = traceContours(world.fields.get(FIELD_HEIGHT)!, {
			...DEFAULT_CONTOURS
		});
		const segments = (lines: [number, number][][]) =>
			new Set(lines.flatMap((line) => line.slice(1).map((b, i) => JSON.stringify([line[i], b]))));
		const labels = features.filter((f) => f.properties.label === true);
		const indexLevels = new Set(
			features.filter((f) => f.properties.index === true).map((f) => f.properties.level)
		);
		expect(labels.length).toBeGreaterThan(0);
		expect(new Set(labels.map((f) => f.properties.level))).toEqual(indexLevels);
		for (const label of labels) {
			const { level, kind, height } = label.properties as Record<string, number | string>;
			expect(height).toBe(Math.abs(level as number));
			expect(kind).toBe((level as number) > 0 ? 'elevation' : 'depth');
			const stretches = features
				.filter((f) => f.properties.label !== true && f.properties.level === level)
				.flatMap(
					(f) => (f.geometry as MultiLineStringGeometry).coordinates as [number, number][][]
				);
			const whole = (label.geometry as MultiLineStringGeometry).coordinates as [number, number][][];
			// Fewer, longer lines, with exactly the stretches' segments.
			expect(whole.length).toBeLessThanOrEqual(stretches.length);
			expect(segments(whole)).toEqual(segments(stretches));
		}
	});

	it('cuts the lines only for a style that shows it, and draws the same ones', async () => {
		const world = await generate('contours', GLOBE_EXTENT);
		const lines = traceContourLines(world.fields.get(FIELD_HEIGHT)!, DEFAULT_CONTOURS);
		const drawn = (byAspect: boolean) =>
			contourFeatures(lines, byAspect).features.filter((f) => f.properties.label !== true);
		const [whole, cut] = [drawn(false), drawn(true)];
		const pieces = (features: typeof whole) =>
			features.flatMap((f) => (f.geometry as MultiLineStringGeometry).coordinates);
		// By height: every stretch between two points, and whether it is an index line.
		const segments = (features: typeof whole) =>
			features
				.flatMap(({ properties, geometry }) =>
					(geometry as MultiLineStringGeometry).coordinates.flatMap((line) =>
						line
							.slice(1)
							.map(
								(b, i) => `${properties.level} ${properties.index} ${line[i]!.join()} ${b.join()}`
							)
					)
				)
				.sort();
		expect(segments(whole)).toEqual(segments(cut));
		expect(whole.some((f) => 'aspect' in f.properties)).toBe(false);
		expect(new Set(whole.map((f) => f.properties.level)).size).toBe(whole.length);
		// Each piece costs MapLibre as much as many points do.
		expect(pieces(whole).length).toBeLessThan(pieces(cut).length / 5);
	});

	it('draws whole lines across the edges of faces', async () => {
		const world = await generate('contours', GLOBE_EXTENT);
		const field = world.fields.get(FIELD_HEIGHT)!;
		const grid = field.grid as CubeSphereGrid;
		const faceAt = ([x, y]: [number, number]) =>
			Math.floor(grid.cellAt(((x + 540) % 360) - 180, y) / (grid.size * grid.size));
		const whole = traceContours(field, DEFAULT_CONTOURS)
			.features.filter((f) => f.properties.label === true)
			.flatMap((f) => (f.geometry as MultiLineStringGeometry).coordinates as [number, number][][]);
		let across = 0;
		for (const line of whole) {
			// A planet has no edge for a line to end at, so each closes on itself.
			const [first, last] = [line[0]!, line.at(-1)!];
			expect(Math.abs((last[0] - first[0]) % 360)).toBeCloseTo(0, 4);
			expect(last[1]).toBeCloseTo(first[1], 4);
			for (let i = 1; i < line.length; i++) {
				expect(line[i]).not.toEqual(line[i - 1]);
				if (faceAt(line[i]!) !== faceAt(line[i - 1]!)) across++;
			}
		}
		expect(across).toBeGreaterThan(20);
	});

	it('keeps every line inside the world', async () => {
		const world = await generate('contours', GLOBE_EXTENT);
		const { extent } = world.metadata;
		for (const a of [...levels(world, 'elevation'), ...levels(world, 'depth')]) {
			for (const line of a.coordinates) {
				// One that crosses the antimeridian runs on past it, in one piece.
				// These are stretches of lines, so one may lie past it altogether.
				expect(Math.max(...line.map(([x]) => Math.abs(x)))).toBeLessThanOrEqual(360);
				for (let i = 1; i < line.length; i++) {
					expect(line[i]).not.toEqual(line[i - 1]);
					expect(Math.abs(line[i]![0] - line[i - 1]![0])).toBeLessThanOrEqual(180);
				}
			}
			for (const [, y] of a.coordinates.flat()) {
				expect(y).toBeGreaterThanOrEqual(extent.minY);
				expect(y).toBeLessThanOrEqual(extent.maxY);
			}
		}
	});
});
