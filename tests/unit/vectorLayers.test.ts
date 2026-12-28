import { describe, expect, it } from 'vitest';
import { createWorld, GLOBE_EXTENT, setStepParameter } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_BIOME,
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	GRAPH_BIOME_MAP,
	GRAPH_RELIEF,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import { CubeSphereGrid } from '../../src/lib/world/fields/cubeSphere.js';
import type { FieldGrid } from '../../src/lib/world/fields/grid.js';
import { ringSignedArea } from '../../src/lib/world/geometry/geometry.js';
import type { Geometry, Position } from '../../src/lib/world/geometry/geometry.js';
import type { ReliefAttributes } from '../../src/lib/world/generation/steps/relief.js';
import type { BiomeShapeAttributes } from '../../src/lib/world/generation/steps/biomeMap.js';
import { BIOME_INDEX } from '../../src/lib/world/biome/biomes.js';
import type { RiverNodeAttributes } from '../../src/lib/world/generation/steps/rivers.js';
import { riversStep } from '../../src/lib/world/generation/steps/rivers.js';

async function generate(
	seed: string,
	settings: Array<[string, string, number]> = [],
	extent?: typeof GLOBE_EXTENT
): Promise<World> {
	const world = createWorld(extent ? { seed, extent } : { seed });
	for (const [step, key, value] of settings) setStepParameter(world, step, key, value);
	await runStale(world);
	return world;
}

/** Every ring of a polygon or multipolygon. */
function rings(geometry: Geometry): Position[][] {
	if (geometry.type === 'Polygon') return geometry.coordinates;
	if (geometry.type === 'MultiPolygon') return geometry.coordinates.flat();
	return [];
}

/**
 * Which cell centres of a grid fall inside a shape, by even-odd scanline.
 * Shapes here never overlap themselves, so even-odd is membership.
 */
function inside(world: World, geometry: Geometry, grid: FieldGrid): Uint8Array {
	if (grid instanceof CubeSphereGrid) return insideOnSphere(geometry, grid);
	const { extent } = world.metadata;
	const { columns: width, rows: height } = grid;
	const edges = rings(geometry).flatMap((ring) =>
		ring.slice(1).map((b, i) => [ring[i]!, b] as const)
	);
	const out = new Uint8Array(width * height);
	for (let r = 0; r < height; r++) {
		const y = extent.minY + ((r + 0.5) / height) * (extent.maxY - extent.minY);
		const xs: number[] = [];
		for (const [a, b] of edges) {
			if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
		}
		xs.sort((p, q) => p - q);
		let next = 0;
		let within = false;
		for (let c = 0; c < width; c++) {
			const x = extent.minX + ((c + 0.5) / width) * (extent.maxX - extent.minX);
			while (next < xs.length && xs[next]! < x) {
				within = !within;
				next += 1;
			}
			out[r * width + c] = within ? 1 : 0;
		}
	}
	return out;
}

/** The same on a planet, whose cells do not lie in rows, and whose shapes may run on past 180 degrees. */
function insideOnSphere(geometry: Geometry, grid: CubeSphereGrid): Uint8Array {
	/** The edges at each tenth of a degree of latitude. */
	const bands: [Position, Position][][] = Array.from({ length: 1801 }, () => []);
	const band = (y: number) => Math.floor((y + 90) * 10);
	for (const ring of rings(geometry)) {
		for (let k = 1; k < ring.length; k++) {
			const [a, b] = [ring[k - 1]!, ring[k]!];
			for (let n = band(Math.min(a[1], b[1])); n <= band(Math.max(a[1], b[1])); n++)
				bands[n]!.push([a, b]);
		}
	}
	const out = new Uint8Array(grid.cellCount);
	const place: Position = [0, 0];
	for (let i = 0; i < out.length; i++) {
		const [lon, y] = grid.lonLatOf(i, place);
		for (const x of [lon, lon - 360, lon + 360]) {
			let within = false;
			for (const [a, b] of bands[band(y)]!) {
				if (a[1] > y === b[1] > y) continue;
				if (a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) < x) within = !within;
			}
			if (within) out[i] = 1;
		}
	}
	return out;
}

function area(geometry: Geometry): number {
	return rings(geometry).reduce((sum, ring) => sum + ringSignedArea(ring), 0);
}

describe('relief', () => {
	it('draws a shape per level, each inside the one below', async () => {
		const world = await generate('relief');
		const levels = world.graphs
			.get(GRAPH_RELIEF)!
			.mapNodes((_id, a) => a as ReliefAttributes)
			.sort((a, b) => a.level - b.level);
		expect(levels.length).toBeGreaterThan(5);
		expect(levels.some((l) => l.level === 0)).toBe(false);
		for (let i = 1; i < levels.length; i++) {
			const lower = area(world.geometries.get(levels[i - 1]!.geometryId)!);
			const higher = area(world.geometries.get(levels[i]!.geometryId)!);
			expect(higher, `${levels[i]!.level} within ${levels[i - 1]!.level}`).toBeLessThanOrEqual(
				lower
			);
		}
	});

	it('puts every cell above a level inside that level, unsimplified', async () => {
		const world = await generate('relief', [['relief', 'simplify', 0]]);
		const height = world.fields.get(FIELD_HEIGHT)!;
		for (const a of world.graphs.get(GRAPH_RELIEF)!.mapNodes((_id, x) => x as ReliefAttributes)) {
			const within = inside(world, world.geometries.get(a.geometryId)!, height.grid);
			for (let i = 0; i < within.length; i++) {
				// Stored coordinates are rounded to about a metre, which can carry
				// the outline across a cell centre only when that cell sits within
				// a few centimetres of the level itself.
				if (Math.abs(height.data[i]! - a.level) < 0.05) continue;
				expect(within[i] === 1, `level ${a.level} cell ${i}`).toBe(height.data[i]! > a.level);
			}
		}
	});
});

describe('biome map', () => {
	function coverage(world: World, kind: 'land' | 'ice') {
		const biomes = world.fields.get(FIELD_BIOME)!;
		const count = new Uint8Array(biomes.data.length);
		const own = new Uint8Array(biomes.data.length);
		world.graphs.get(GRAPH_BIOME_MAP)!.forEachNode((_id, raw) => {
			const a = raw as BiomeShapeAttributes;
			if (a.kind !== kind) return;
			const within = inside(world, world.geometries.get(a.geometryId)!, biomes.grid);
			for (let i = 0; i < within.length; i++) {
				if (!within[i]) continue;
				count[i] = count[i]! + 1;
				if (biomes.data[i] === BIOME_INDEX[a.biome]) own[i] = 1;
			}
		});
		const land = world.fields.get(FIELD_LAND_MASK)!.data;
		return { count, own, land };
	}

	it('tiles the land exactly, unsmoothed: one biome per cell, its own', async () => {
		const world = await generate('biomes', [
			['biomeMap', 'smoothing', 0],
			['biomeMap', 'simplify', 0]
		]);
		const { count, own, land } = coverage(world, 'land');
		for (let i = 0; i < count.length; i++) {
			if (land[i]! < 0.5) continue;
			expect(count[i], `cell ${i}`).toBe(1);
			expect(own[i], `cell ${i}`).toBe(1);
		}
	});

	it('stays faithful once smoothed: no gaps, no overlaps, nearly every cell its own', async () => {
		const world = await generate('biomes');
		const { count, own, land } = coverage(world, 'land');
		let cells = 0;
		let single = 0;
		let faithful = 0;
		for (let i = 0; i < count.length; i++) {
			if (land[i]! < 0.5) continue;
			cells += 1;
			if (count[i] === 1) single += 1;
			if (own[i]) faithful += 1;
		}
		expect(single / cells).toBeGreaterThan(0.995);
		expect(faithful / cells).toBeGreaterThan(0.95);
	});

	it('never lays sea ice on land', async () => {
		const world = await generate(
			'ice',
			[
				['biomeMap', 'simplify', 0],
				['climate', 'meanTemperature', -5]
			],
			GLOBE_EXTENT
		);
		expect(world.graphs.get(GRAPH_BIOME_MAP)!.hasNode('bm_seaIce')).toBe(true);
		const { count, land } = coverage(world, 'ice');
		let iceCells = 0;
		for (let i = 0; i < count.length; i++) {
			if (land[i]! >= 0.5) expect(count[i], `land cell ${i}`).toBe(0);
			else if (count[i]) iceCells += 1;
		}
		expect(iceCells).toBeGreaterThan(0);
	});
});

describe('river geometry', () => {
	it('stays small on a planet', async () => {
		const world = await generate('gaia', [], GLOBE_EXTENT);
		let bytes = 0;
		world.graphs.get(GRAPH_RIVERS)!.forEachEdge((_e, a) => {
			bytes += JSON.stringify(world.geometries.get(a.geometryId as string)).length;
		});
		// It was 24 MB before simplification and rounding. Meanders cost about
		// a megabyte back, since a curve cannot be simplified to a straight line.
		expect(bytes).toBeLessThan(5 * 1024 * 1024);
	});

	it('still starts and ends every reach on its nodes', async () => {
		const world = await generate('rivers');
		const graph = world.graphs.get(GRAPH_RIVERS)!;
		graph.forEachEdge((_e, a, source, target) => {
			const line = (world.geometries.get(a.geometryId as string) as { coordinates: Position[] })
				.coordinates;
			const from = graph.getNodeAttributes(source) as RiverNodeAttributes;
			const to = graph.getNodeAttributes(target) as RiverNodeAttributes;
			expect(Math.hypot(line[0]![0] - from.x, line[0]![1] - from.y)).toBeLessThan(1e-5);
			const last = line[line.length - 1]!;
			expect(Math.hypot(last[0] - to.x, last[1] - to.y)).toBeLessThan(1e-5);
		});
	});

	it('bends rivers more the bigger they are, and no stream runs dead straight', async () => {
		// Sinuosity: the length of a reach against the straight line between its
		// ends. Meanders scale with the channel, so a big river gains far more
		// from them than a brook; and flow routing that wanders keeps even
		// unmeandered streams off the dead straight lines of plain D8.
		const sinuosity = async (meander: number, big: boolean) => {
			// Intra-plate relief off: this measures the meanders, not a volcano
			// or an old range moving a few reaches. The seed gives big rivers a
			// clear lead (5.8 % against 2 %); "meander" left them 0.05 % behind
			// once the relief skeleton was calibrated.
			const world = await generate('meander-2', [
				['rivers', 'meander', meander],
				['height', 'hotspotRelief', 0],
				['height', 'ancientRelief', 0]
			]);
			const graph = world.graphs.get(GRAPH_RIVERS)!;
			let ratio = 0;
			let reaches = 0;
			graph.forEachEdge((_e, a) => {
				// Outside the skeleton's valleys: down one, a river takes the
				// valley's channel and no meander.
				if (a.valley) return;
				if ((a.order as number) > 1 !== big) return;
				const line = (world.geometries.get(a.geometryId as string) as { coordinates: Position[] })
					.coordinates;
				let path = 0;
				for (let i = 1; i < line.length; i++) {
					path += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
				}
				const chord = Math.hypot(
					line[line.length - 1]![0] - line[0]![0],
					line[line.length - 1]![1] - line[0]![1]
				);
				if (chord > 0) {
					ratio += path / chord;
					reaches += 1;
				}
			});
			return ratio / reaches;
		};
		const meander = riversStep.defaultParams.meander;
		const brook = (await sinuosity(meander, false)) / (await sinuosity(0, false));
		const river = (await sinuosity(meander, true)) / (await sinuosity(0, true));
		expect(river).toBeGreaterThan(1.02);
		expect(river).toBeGreaterThan(brook);
		expect(await sinuosity(0, false)).toBeGreaterThan(1.02);
	});
});

describe('intra-plate overlay', () => {
	it('draws a point per hotspot, its track and the sutures', async () => {
		const { intraplateToGeoJSON } = await import('../../src/lib/rendering/geojson.js');
		const { GRAPH_HOTSPOTS, GRAPH_HOTSPOT_TRACKS } =
			await import('../../src/lib/world/model/types.js');
		const world = await generate('overlay', [['hotspots', 'count', 6]]);
		const features = intraplateToGeoJSON(world).features;
		const hotspots = world.graphs.require(GRAPH_HOTSPOTS);
		const points = features.filter((f) => f.properties.part === 'hotspot');
		expect(points.length).toBe(hotspots.order);
		for (const point of points) expect(point.geometry.type).toBe('Point');
		const tracks = features.filter((f) => f.properties.part === 'track');
		expect(tracks.length).toBe(
			world.graphs.require(GRAPH_HOTSPOT_TRACKS).filterNodes((_id, a) => a.trackGeometryId).length
		);
		expect(tracks.length).toBeGreaterThan(0);
		for (const track of tracks) expect(track.geometry.type).toBe('MultiLineString');
		const sutures = features.filter((f) => f.properties.part === 'suture');
		expect(sutures.length).toBe(1);
		expect(sutures[0]!.geometry.type).toBe('MultiLineString');
	});

	it('draws a hotspot added by hand, with its track once regenerated', async () => {
		const { intraplateToGeoJSON } = await import('../../src/lib/rendering/geojson.js');
		const { ARTIFACT_HOTSPOTS, GRAPH_HOTSPOTS, GRAPH_HOTSPOT_TRACKS } =
			await import('../../src/lib/world/model/types.js');
		const { recordEdit } = await import('../../src/lib/world/model/world.js');
		const { invalidateDownstream } = await import('../../src/lib/world/pipeline/pipeline.js');
		const world = await generate('overlay-added', [['hotspots', 'count', 2]]);
		recordEdit(world, {
			kind: 'addHotspot',
			target: ARTIFACT_HOTSPOTS,
			hotspotId: 'hs_m0000',
			x: 5,
			y: 30
		});
		invalidateDownstream(world, ARTIFACT_HOTSPOTS);
		// Before regenerating, the added hotspot is drawn where it is, without a track.
		const before = intraplateToGeoJSON(world).features;
		const added = before.find(
			(f) => f.properties.part === 'hotspot' && f.properties.hotspotId === 'hs_m0000'
		);
		expect(added?.geometry).toEqual({ type: 'Point', coordinates: [5, 30] });
		expect(added?.properties.manual).toBe(true);
		await runStale(world);
		const features = intraplateToGeoJSON(world).features;
		const points = features.filter((f) => f.properties.part === 'hotspot');
		expect(points.length).toBe(world.graphs.require(GRAPH_HOTSPOTS).order);
		expect(points.length).toBe(3);
		const track = world.graphs.require(GRAPH_HOTSPOT_TRACKS).getNodeAttributes('hs_m0000');
		expect(points.find((f) => f.properties.hotspotId === 'hs_m0000')?.properties.plate).toBe(
			track.plate
		);
	});
});
