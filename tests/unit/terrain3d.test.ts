import { rasterSpec } from '../../src/lib/world/fields/grid.js';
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
});

describe('lakes in the detail snapshot', () => {
	it('holds every lake with its cells and water level', () => {
		const lakes = world.graphs.get(GRAPH_LAKES)!;
		expect(lakes.order).toBeGreaterThan(0);
		const { field, list } = snapshot.lakes!;
		expect(list).toHaveLength(lakes.order);
		const cells = new Map<number, number>();
		for (const v of field.data) if (v > 0) cells.set(v - 1, (cells.get(v - 1) ?? 0) + 1);
		for (const lake of list) {
			const attributes = lakes.getNodeAttributes(lake.id) as unknown as LakeAttributes;
			expect(lake).toEqual({
				id: lake.id,
				index: attributes.index,
				kind: attributes.kind,
				level: attributes.level
			});
			expect(cells.get(lake.index)).toBe(attributes.cells);
		}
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
	});

	it('changes the tile signature when the climate changes, and only then', async () => {
		const copy = createWorld({ seed: 'zoom-tiles' });
		await runStale(copy);
		const before = tileSignature(copy, {});
		await runStep(copy, 'climate');
		expect(tileSignature(copy, {})).toBe(before);
		copy.pipeline.stepParams.climate = { lapseRate: 8 };
		await runStep(copy, 'climate');
		expect(tileSignature(copy, {})).not.toBe(before);
	});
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

/** A place in the middle of one of a lake's cells. */
function inLake(lake: DetailLake): [number, number] {
	const { data, grid } = snapshot.lakes!.field;
	const { width, height, extent } = rasterSpec(grid);
	const i = data.indexOf(lake.index + 1);
	return [
		extent.minX + (((i % width) + 0.5) / width) * (extent.maxX - extent.minX),
		extent.minY + ((((i / width) | 0) + 0.5) / height) * (extent.maxY - extent.minY)
	];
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
			const pixels = buildDemPixels(detail, { ...grid, lake: undefined });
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
	});

	it('keep the sea flat at a coast', () => {
		// Far enough out that a tile holds both land and sea.
		const z = detail.thresholdZoom;
		const [lon, lat] = summit();
		const { x, y } = tileOf(lon, lat, z);
		let sea = 0;
		for (let dx = -2; dx <= 2; dx++) {
			const grid = tileElevation(detail, z, x + dx, y);
			const pixels = buildDemPixels(detail, { ...grid, lake: undefined });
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
		const w = RELIEF_TILE_SIZE + 2;
		const lake = new Float32Array(w * w).fill(NaN);
		const inSquare = (i: number, j: number) => i >= 64 && i < 192 && j >= 64 && j < 192;
		for (let j = 0; j < w; j++) {
			for (let i = 0; i < w; i++) if (inSquare(i - 1, j - 1)) lake[j * w + i] = 1234.5;
		}
		const pixels = buildDemPixels(detail, { ...grid, lake });
		let inside = 0;
		let min = Infinity;
		let max = -Infinity;
		for (let j = 0; j < RELIEF_TILE_SIZE; j++) {
			for (let i = 0; i < RELIEF_TILE_SIZE; i++) {
				const decoded = decodeTerrarium(pixels, (j * RELIEF_TILE_SIZE + i) * 4);
				const e = sample(grid, i, j);
				if (inSquare(i, j)) {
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

	it("lay the world's own lakes flat at their level, inside their detailed shores", () => {
		for (const up of [0, 2, 5]) {
			let checked = 0;
			for (const lake of snapshot.lakes!.list.slice(0, 6)) {
				const z = Math.max(0, detail.thresholdZoom - 1) + up;
				const level = detail.levelForZoom(z - 1);
				const { x, y } = tileOf(...inLake(lake), z);
				const grid = tileElevation(detail, z, x, y);
				const pixels = buildDemPixels(detail, grid);
				for (let j = 0; j < RELIEF_TILE_SIZE; j += 2) {
					for (let i = 0; i < RELIEF_TILE_SIZE; i += 2) {
						const at = detail.lakeAt(grid.lons[i + 1]!, grid.lats[j + 1]!, level);
						const decoded = decodeTerrarium(pixels, (j * RELIEF_TILE_SIZE + i) * 4);
						const ground = at?.level ?? Math.max(0, sample(grid, i, j));
						expect(Math.abs(decoded - ground)).toBeLessThanOrEqual(1 / 256);
						if (at) checked++;
					}
				}
			}
			expect(checked).toBeGreaterThan(0);
		}
	});

	it('leave lakes unshaded, in the colour of their beds', () => {
		for (const level of [0, 6]) {
			let z = 1;
			while (detail.levelForZoom(z - 1) < level) z++;
			if (level === 0) z = detail.thresholdZoom;
			const { x, y } = tileOf(...inLake(snapshot.lakes!.list[0]!), z);
			const grid = tileElevation(detail, z, x, y);
			const shaded = colourRelief(detail, grid, true);
			const plain = colourRelief(detail, grid, false);
			let wet = 0;
			let shadedLand = 0;
			for (let j = 0; j < RELIEF_TILE_SIZE; j++) {
				for (let i = 0; i < RELIEF_TILE_SIZE; i++) {
					const k = (j * RELIEF_TILE_SIZE + i) * 4;
					const same = [0, 1, 2].every((c) => shaded[k + c] === plain[k + c]);
					const lake = detail.lakeAt(
						grid.lons[i + 1]!,
						grid.lats[j + 1]!,
						detail.levelForZoom(z - 1)
					);
					if (lake) {
						wet++;
						expect(same).toBe(true);
					} else if (!same) shadedLand++;
				}
			}
			expect(wet, `level ${level}`).toBeGreaterThan(0);
			// A tile up close may lie wholly in the lake.
			if (level === 0) expect(shadedLand).toBeGreaterThan(1000);
		}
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
		buildDemPixels(detail, grid);
		const reliefAfter = colourRelief(detail, grid, true);
		expect(reliefAfter).toEqual(reliefFirst);
		expect(colourRelief(detail, tileElevation(detail, z, x, y), true)).toEqual(reliefFirst);
	});
});
