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
import { ringSignedArea } from '../../src/lib/world/geometry/geometry.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';
import type { CoastlineNodeAttributes } from '../../src/lib/world/generation/steps/coastline.js';
import { DEFAULT_CONTOURS, traceContours } from '../../src/lib/rendering/contours.js';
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
		}, 60000);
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
	}, 60000);

	it('joins the pieces of a landmass split by the antimeridian', async () => {
		// Pinned as it was before the Poisson-disc sampler: on some planets a
		// piece only just reaches the seam, with nothing across from it.
		const world = await generate('coast', GLOBE_EXTENT, undefined, 'dart');
		const graph = world.graphs.get(GRAPH_COASTLINE)!;
		const { extent } = world.metadata;
		graph.forEachEdge((_edge, attributes, source, target) => {
			expect(attributes.kind).toBe('seam');
			const touches = (id: string, x: number) =>
				(
					world.geometries.get(
						(graph.getNodeAttributes(id) as CoastlineNodeAttributes).geometryId
					) as PolygonGeometry
				).coordinates[0]!.some(([px]) => px === x);
			expect(
				(touches(source, extent.minX) && touches(target, extent.maxX)) ||
					(touches(source, extent.maxX) && touches(target, extent.minX))
			).toBe(true);
		});
		// This world has continents that cross the antimeridian, so the check
		// above is not vacuous - and every piece reaching only the west seam
		// has a partner on the east.
		expect(graph.size).toBeGreaterThan(0);
		let westPieces = 0;
		graph.forEachNode((id, raw) => {
			const ring = (
				world.geometries.get((raw as CoastlineNodeAttributes).geometryId) as PolygonGeometry
			).coordinates[0]!;
			const reachesWest = ring.some(([x]) => x === extent.minX);
			const reachesEast = ring.some(([x]) => x === extent.maxX);
			if (reachesWest && !reachesEast) {
				westPieces += 1;
				expect(graph.degree(id), id).toBeGreaterThan(0);
			}
		});
		expect(westPieces).toBeGreaterThan(0);
	}, 60000);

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
		const lines = traceContours(world.fields.get(FIELD_HEIGHT)!, world.metadata.extent, {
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
		const { features } = traceContours(world.fields.get(FIELD_HEIGHT)!, world.metadata.extent, {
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

	it('keeps every line inside the world', async () => {
		const world = await generate('contours', GLOBE_EXTENT);
		const { extent } = world.metadata;
		for (const a of [...levels(world, 'elevation'), ...levels(world, 'depth')]) {
			for (const [x, y] of a.coordinates.flat()) {
				expect(x).toBeGreaterThanOrEqual(extent.minX);
				expect(x).toBeLessThanOrEqual(extent.maxX);
				expect(y).toBeGreaterThanOrEqual(extent.minY);
				expect(y).toBeLessThanOrEqual(extent.maxY);
			}
		}
	}, 60000);
});
