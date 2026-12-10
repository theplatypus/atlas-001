import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld } from '../../src/lib/world/model/world.js';
import { runStale, runStep } from '../../src/lib/world/pipeline/pipeline.js';
import { GRAPH_LAKES } from '../../src/lib/world/model/types.js';
import type { World } from '../../src/lib/world/model/types.js';
import type { LakeAttributes } from '../../src/lib/world/generation/steps/water.js';
import { createWorldDetail, snapshotForDetail } from '../../src/lib/world/detail/index.js';
import type { DetailSnapshot, WorldDetail } from '../../src/lib/world/detail/index.js';
import { tileSignature } from '../../src/lib/rendering/tiles/tileSignature.js';
import { FIELD_HEIGHT } from '../../src/lib/world/model/types.js';
import type { DetailLake } from '../../src/lib/world/detail/index.js';
import {
	colourRelief,
	RELIEF_TILE_SIZE,
	tileElevation
} from '../../src/lib/rendering/tiles/reliefTile.js';
import type { ElevationGrid } from '../../src/lib/rendering/tiles/reliefTile.js';
import { buildDemPixels, decodeTerrarium } from '../../src/lib/rendering/tiles/demTile.js';

let world: World;
let snapshot: DetailSnapshot;
let detail: WorldDetail;

beforeAll(async () => {
	world = createWorld({ seed: 'zoom-tiles' });
	await runStale(world);
	snapshot = snapshotForDetail(world);
	detail = createWorldDetail(snapshot);
}, 60_000);

describe('lakes in the detail snapshot', () => {
	it('holds every lake with its stored outline and water level', () => {
		const lakes = world.graphs.get(GRAPH_LAKES)!;
		expect(lakes.order).toBeGreaterThan(0);
		expect(snapshot.lakes).toHaveLength(lakes.order);
		let k = 0;
		lakes.forEachNode((_id, raw) => {
			const attributes = raw as unknown as LakeAttributes;
			const lake = snapshot.lakes[k++]!;
			const geometry = world.geometries.get(attributes.geometryId)!;
			const rings = geometry.type === 'MultiPolygon' ? geometry.coordinates.flat() : [];
			expect(lake.level).toBe(attributes.level);
			expect(lake.rings).toEqual(rings);
			for (const ring of lake.rings) {
				for (const [x, y] of ring) {
					expect(x).toBeGreaterThanOrEqual(lake.bbox[0]);
					expect(y).toBeGreaterThanOrEqual(lake.bbox[1]);
					expect(x).toBeLessThanOrEqual(lake.bbox[2]);
					expect(y).toBeLessThanOrEqual(lake.bbox[3]);
				}
			}
		});
	});
});

describe('tile signature', () => {
	it('follows the water stage, and only real changes', async () => {
		const copy = createWorld({ seed: 'zoom-tiles' });
		await runStale(copy);
		const before = tileSignature(copy, {});
		await runStep(copy, 'water');
		expect(tileSignature(copy, {})).toBe(before);
		copy.pipeline.stepParams.water = { sillErosion: 0 };
		await runStep(copy, 'water');
		expect(tileSignature(copy, {})).not.toBe(before);
	}, 60_000);

	it('changes the tile signature when the climate changes, and only then', async () => {
		const copy = createWorld({ seed: 'zoom-tiles' });
		await runStale(copy);
		const before = tileSignature(copy, {});
		await runStep(copy, 'climate');
		expect(tileSignature(copy, {})).toBe(before);
		copy.pipeline.stepParams.climate = { lapseRate: 8 };
		await runStep(copy, 'climate');
		expect(tileSignature(copy, {})).not.toBe(before);
	}, 60_000);
});

const tileOf = (lon: number, lat: number, z: number) => {
	const n = 2 ** z;
	const x = Math.floor(((lon + 180) / 360) * n);
	const r = (lat * Math.PI) / 180;
	const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
	return { x, y };
};

/** The highest stored cell centre: somewhere in the mountains. */
function summit(): [number, number] {
	const field = world.fields.get(FIELD_HEIGHT)!;
	let best = 0;
	for (let i = 1; i < field.data.length; i++) if (field.data[i]! > field.data[best]!) best = i;
	const { extent, width, height } = field;
	return [
		extent.minX + ((best % width) + 0.5) * ((extent.maxX - extent.minX) / width),
		extent.minY + (((best / width) | 0) + 0.5) * ((extent.maxY - extent.minY) / height)
	];
}

/** Even-odd point in polygon over all of a lake's rings, independent of the DEM's scanline. */
function inLake(lake: DetailLake, x: number, y: number): boolean {
	let inside = false;
	for (const ring of lake.rings) {
		for (let k = 0, l = ring.length - 1; k < ring.length; l = k++) {
			const [xi, yi] = ring[k]!;
			const [xj, yj] = ring[l]!;
			if (yi! > y !== yj! > y && x < ((xj! - xi!) * (y - yi!)) / (yj! - yi!) + xi!)
				inside = !inside;
		}
	}
	return inside;
}

const sample = (grid: ElevationGrid, i: number, j: number) =>
	grid.elevation[(j + 1) * (grid.width + 2) + i + 1]!;

describe('3D relief (DEM) tiles', () => {
	it('encode the detailed elevation, with the sea flat at sea level', () => {
		const z = detail.thresholdZoom + 3;
		const [lon, lat] = summit();
		let land = 0;
		for (const [dx, dy] of [
			[0, 0],
			[5, 3],
			[-4, 6]
		] as const) {
			const { x, y } = tileOf(lon, lat, z);
			const grid = tileElevation(detail, z, x + dx, y + dy);
			const pixels = buildDemPixels(detail, grid, []);
			for (let j = 0; j < RELIEF_TILE_SIZE; j++) {
				for (let i = 0; i < RELIEF_TILE_SIZE; i++) {
					const e = sample(grid, i, j);
					const decoded = decodeTerrarium(pixels, (j * RELIEF_TILE_SIZE + i) * 4);
					if (e > 0) {
						land++;
						expect(Math.abs(decoded - e)).toBeLessThanOrEqual(1 / 256);
						expect(decoded).toBeGreaterThanOrEqual(1 - 1 / 256);
					} else {
						expect(decoded).toBe(0);
					}
				}
			}
		}
		expect(land).toBeGreaterThan(1000);
	}, 60_000);

	it('keep the sea flat at a coast', () => {
		// Far enough out that a tile holds both land and sea.
		const z = detail.thresholdZoom;
		const [lon, lat] = summit();
		const { x, y } = tileOf(lon, lat, z);
		let sea = 0;
		for (let dx = -2; dx <= 2; dx++) {
			const grid = tileElevation(detail, z, x + dx, y);
			const pixels = buildDemPixels(detail, grid, []);
			for (let k = 0; k < RELIEF_TILE_SIZE * RELIEF_TILE_SIZE; k++) {
				const e =
					grid.elevation[
						(((k / RELIEF_TILE_SIZE) | 0) + 1) * (RELIEF_TILE_SIZE + 2) + (k % RELIEF_TILE_SIZE) + 1
					]!;
				if (e < 0) {
					sea++;
					expect(decodeTerrarium(pixels, k * 4)).toBe(0);
				}
			}
		}
		expect(sea).toBeGreaterThan(0);
	});

	it('lay a lake flat at its level over a sloping bed', () => {
		const z = detail.thresholdZoom + 3;
		const [lon, lat] = summit();
		const { x, y } = tileOf(lon, lat, z);
		const grid = tileElevation(detail, z, x, y);
		// A square lake over the middle of the tile, on the mountainside.
		const a = grid.lons[64]!;
		const b = grid.lons[192]!;
		const c = grid.lats[192]!;
		const d = grid.lats[64]!;
		const lake: DetailLake = {
			rings: [
				[
					[a, c],
					[b, c],
					[b, d],
					[a, d],
					[a, c]
				]
			],
			level: 1234.5,
			bbox: [a, c, b, d]
		};
		const pixels = buildDemPixels(detail, grid, [lake]);
		let inside = 0;
		let min = Infinity;
		let max = -Infinity;
		for (let j = 0; j < RELIEF_TILE_SIZE; j++) {
			for (let i = 0; i < RELIEF_TILE_SIZE; i++) {
				const decoded = decodeTerrarium(pixels, (j * RELIEF_TILE_SIZE + i) * 4);
				const e = sample(grid, i, j);
				if (inLake(lake, grid.lons[i + 1]!, grid.lats[j + 1]!)) {
					inside++;
					min = Math.min(min, e);
					max = Math.max(max, e);
					expect(decoded).toBe(1234.5);
				} else {
					expect(Math.abs(decoded - Math.max(0, e))).toBeLessThanOrEqual(1 / 256);
				}
			}
		}
		expect(inside).toBeGreaterThan(10_000);
		// The ground under it really did slope.
		expect(max - min).toBeGreaterThan(20);
	});

	it("lay the world's own lakes flat at their level", () => {
		let checked = 0;
		for (const lake of snapshot.lakes.slice(0, 6)) {
			const z = detail.thresholdZoom + 2;
			const cx = (lake.bbox[0] + lake.bbox[2]) / 2;
			const cy = (lake.bbox[1] + lake.bbox[3]) / 2;
			const { x, y } = tileOf(cx, cy, z);
			const grid = tileElevation(detail, z, x, y);
			const pixels = buildDemPixels(detail, grid, snapshot.lakes);
			for (let j = 0; j < RELIEF_TILE_SIZE; j += 2) {
				for (let i = 0; i < RELIEF_TILE_SIZE; i += 2) {
					if (!inLake(lake, grid.lons[i + 1]!, grid.lats[j + 1]!)) continue;
					checked++;
					const decoded = decodeTerrarium(pixels, (j * RELIEF_TILE_SIZE + i) * 4);
					expect(Math.abs(decoded - lake.level)).toBeLessThanOrEqual(1 / 256);
				}
			}
		}
		expect(checked).toBeGreaterThan(0);
	});

	it('agree with their neighbours along the edge they share', () => {
		const z = detail.thresholdZoom + 3;
		const [lon, lat] = summit();
		const { x, y } = tileOf(lon, lat, z);
		const left = tileElevation(detail, z, x, y);
		const right = tileElevation(detail, z, x + 1, y);
		const below = tileElevation(detail, z, x, y + 1);
		const w = RELIEF_TILE_SIZE + 2;
		for (let j = 0; j < w; j++) {
			// The left tile's margin column is the right tile's first column, and so on.
			expect(left.elevation[j * w + w - 1]).toBe(right.elevation[j * w + 1]);
			expect(left.elevation[j * w + w - 2]).toBe(right.elevation[j * w]);
		}
		for (let i = 0; i < w; i++) {
			expect(left.elevation[(w - 1) * w + i]).toBe(below.elevation[w + i]);
		}
	});

	it('share one elevation grid with the relief tile at the same position', () => {
		const z = detail.thresholdZoom + 3;
		const [lon, lat] = summit();
		const { x, y } = tileOf(lon, lat, z);
		const grid = tileElevation(detail, z, x, y);
		const reliefFirst = colourRelief(detail, grid, true);
		buildDemPixels(detail, grid, snapshot.lakes);
		const reliefAfter = colourRelief(detail, grid, true);
		expect(reliefAfter).toEqual(reliefFirst);
		expect(colourRelief(detail, tileElevation(detail, z, x, y), true)).toEqual(reliefFirst);
	});
});
