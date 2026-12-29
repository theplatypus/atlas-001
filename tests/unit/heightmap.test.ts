import { beforeAll, describe, expect, it } from 'vitest';
import {
	heightmapGrid,
	heightmapLevel,
	sampleHeightBand
} from '../../src/lib/rendering/export/heightBand.js';
import type { HeightBandRequest } from '../../src/lib/rendering/export/heightBand.js';
import {
	heightmapName,
	makeHeightmap,
	WorldChanged
} from '../../src/lib/rendering/export/heightmap.js';
import type {
	Heightmap,
	HeightmapOptions,
	HeightSource
} from '../../src/lib/rendering/export/heightmap.js';
import { encodeHeights } from '../../src/lib/rendering/export/encodeHeights.js';
import { encodeGrey16 } from '../../src/lib/rendering/export/png16.js';
import { reliefElevation, tileElevation } from '../../src/lib/rendering/tiles/reliefTile.js';
import { createWorldDetail, snapshotForDetail } from '../../src/lib/world/detail/index.js';
import type { WorldDetail } from '../../src/lib/world/detail/index.js';
import { createWorld, GLOBE_EXTENT, setStepParameter } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import { readPng16 } from './helpers/readPng16.js';

const join = (parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));

/** Samples on this thread, as a worker would. */
function sourceOf(detail: WorldDetail, lanes = 3): HeightSource & { version: number } {
	return {
		lanes,
		version: 1,
		async heightBand(_lane, version, request) {
			await new Promise((resolve) => setTimeout(resolve));
			return version === this.version ? sampleHeightBand(detail, request) : null;
		}
	};
}

/** The metres of a pixel, from the scale the file gives. */
function reader(made: Heightmap) {
	const png = readPng16(join(made.parts));
	const min = Number(png.text['Minimum elevation (m)']);
	const max = Number(png.text['Maximum elevation (m)']);
	return {
		png,
		min,
		max,
		metres: (x: number, y: number) => min + (png.greys[y * png.width + x]! / 65535) * (max - min)
	};
}

describe('the 16-bit PNG encoder', () => {
	it.each([
		[1, 1],
		[7, 1],
		[255, 3],
		[333, 130]
	])('gives back every value of %i by %i pixels, and its text', async (width, height) => {
		const greys = Uint16Array.from({ length: width * height }, (_, i) => (i * 40503) & 65535);
		greys[0] = 65535;
		const text = { Description: 'Metres = 1 °', 'Minimum elevation (m)': '-12.5' };
		const row = (y: number, out: Uint16Array) =>
			out.set(greys.subarray(y * width, (y + 1) * width));
		const png = readPng16(join(await encodeGrey16({ width, height, row, text })));
		expect([png.width, png.height]).toEqual([width, height]);
		expect(png.greys).toEqual(greys);
		expect(png.text).toEqual(text);
	});
});

describe('the heightmap of a region', () => {
	let detail: WorldDetail;
	const make = (options: Partial<HeightmapOptions> = {}, source = sourceOf(detail)) =>
		makeHeightmap(source, detail.extent, {
			size: 1024,
			flattenSea: false,
			encode: encodeHeights,
			...options
		});

	beforeAll(async () => {
		const world = createWorld({ seed: 'zoom-tiles' });
		await runStale(world);
		detail = createWorldDetail(snapshotForDetail(world));
	});

	it('covers the world with square pixels', () => {
		expect(heightmapGrid(detail.extent, 1024)).toEqual({ width: 1024, height: 683 });
		expect(heightmapGrid(GLOBE_EXTENT, 4096)).toEqual({ width: 4096, height: 2048 });
		expect(heightmapGrid({ minX: 0, minY: -50, maxX: 5, maxY: 50 }, 2048)).toEqual({
			width: 102,
			height: 2048
		});
	});

	it('takes the level of the relief the map draws at that scale', () => {
		// So many pixels of a region 60 degrees wide are the whole world's at zoom 6.
		const width = (512 * 2 ** 6 * 60) / 360;
		expect(heightmapLevel(detail, { width, height: 1 })).toBe(detail.levelForZoom(6));
		const relief = reliefElevation(detail, 7, 16384, 12000, 2, 2);
		const at = detail.elevation(
			relief.lons[1]!,
			relief.lats[1]!,
			heightmapLevel(detail, { width, height: 1 })
		);
		expect(relief.elevation[5]).toBeCloseTo(at, 2);
	});

	it('has relief tiles with more pixels for images, of the same ground', () => {
		const [usual, dense] = [1, 3].map((density) => tileElevation(detail, 6, 32, 24, density));
		expect(dense!.width).toBe(3 * usual!.width);
		// The middle one of every three pixels is where the usual one is.
		for (let j = 0; j < usual!.height; j += 5) {
			for (let i = 0; i < usual!.width; i += 5) {
				const at = (j + 1) * (usual!.width + 2) + i + 1;
				const same = (3 * j + 2) * (dense!.width + 2) + 3 * i + 2;
				expect(dense!.elevation[same]).toBeCloseTo(usual!.elevation[at]!, 1);
			}
		}
	});

	it('gives the heights back, lakes level at their water', async () => {
		const made = await make();
		const { png, min, max, metres } = reader(made);
		expect([png.width, png.height]).toEqual([1024, 683]);
		expect(png.greys.reduce((a, b) => Math.min(a, b))).toBe(0);
		expect(png.greys.reduce((a, b) => Math.max(a, b))).toBe(65535);
		expect(min).toBeLessThan(0);
		expect(heightmapName('wld_1', made)).toBe(
			`wld_1.heightmap_1024x683_${min.toFixed(1)}m_to_${max.toFixed(1)}m.png`
		);
		const level = heightmapLevel(detail, png);
		const { minX, maxX, minY, maxY } = detail.extent;
		let lakes = 0;
		for (let y = 0; y < png.height; y += 7) {
			for (let x = 0; x < png.width; x += 7) {
				const lon = minX + ((x + 0.5) / png.width) * (maxX - minX);
				const lat = maxY - ((y + 0.5) / png.height) * (maxY - minY);
				const lake = detail.lakeAt(lon, lat, level);
				if (lake) lakes++;
				const expected = lake?.level ?? detail.elevation(lon, lat, level);
				expect(Math.abs(metres(x, y) - expected)).toBeLessThan(0.2);
			}
		}
		expect(lakes).toBeGreaterThan(0);
	});

	it('samples the same whichever band a row is in', () => {
		const grid = { width: 4096, height: 2731 };
		const whole = sampleHeightBand(detail, { ...grid, top: 1000, rows: 24 });
		for (const [top, rows] of [
			[1000, 11],
			[1011, 13]
		] as const) {
			const { metres } = sampleHeightBand(detail, { ...grid, top, rows });
			const from = (top - 1000) * grid.width;
			expect(metres).toEqual(whole.metres.subarray(from, from + metres.length));
		}
	});

	it('is finer when it is larger', () => {
		const rows = { 1024: 8, 4096: 32 } as const;
		const [small, large] = ([1024, 4096] as const).map((size) => {
			const grid = heightmapGrid(detail.extent, size);
			const top = Math.round(grid.height * 0.4);
			return sampleHeightBand(detail, { ...grid, top, rows: rows[size] }).metres;
		});
		expect(heightmapLevel(detail, { width: 4096, height: 2731 })).toBeGreaterThan(
			heightmapLevel(detail, { width: 1024, height: 683 })
		);
		// Ridges and valleys within one small pixel, along a row of the large one:
		// a smaller heightmap, enlarged, is straight there.
		let turns = 0;
		for (let x = 0; x < 1024; x++) {
			const at = (i: number) => large![4 * x + i]!;
			const rise = [at(1) - at(0), at(2) - at(1), at(3) - at(2)];
			if (rise.some((r) => r > 5) && rise.some((r) => r < -5)) turns++;
		}
		expect(small!.length).toBe(1024 * 8);
		expect(turns).toBeGreaterThan(20);
	});

	it('flattens the sea', async () => {
		const { png, min, metres } = reader(await make({ flattenSea: true }));
		expect(min).toBe(0);
		const level = heightmapLevel(detail, png);
		const { minX, maxX, minY, maxY } = detail.extent;
		let sea = 0;
		for (let y = 3; y < png.height; y += 11) {
			for (let x = 3; x < png.width; x += 11) {
				const lon = minX + ((x + 0.5) / png.width) * (maxX - minX);
				const lat = maxY - ((y + 0.5) / png.height) * (maxY - minY);
				if (detail.isLand(lon, lat, level)) continue;
				sea++;
				expect(metres(x, y)).toBe(0);
			}
		}
		expect(sea).toBeGreaterThan(100);
	});

	it('tells how far it is, never more than a band ahead in each lane', async () => {
		const shares: number[] = [];
		const inside = sourceOf(detail);
		const asked: number[] = [0, 0, 0];
		const source: HeightSource = {
			lanes: 3,
			version: 1,
			async heightBand(lane, version, request) {
				expect(++asked[lane]!).toBe(1);
				const band = await inside.heightBand(lane, version, request);
				asked[lane]!--;
				return band;
			}
		};
		await make({ onProgress: (share) => shares.push(share) }, source);
		expect(shares.length).toBeGreaterThan(4);
		expect(shares).toEqual([...shares].sort((a, b) => a - b));
		expect(shares.at(-1)).toBe(1);
	});

	it('stops when it is cancelled, also while it is written', async () => {
		for (const share of [0.2, 1]) {
			const control = new AbortController();
			const source = sourceOf(detail);
			let asked = 0;
			const count: HeightSource = {
				lanes: 3,
				version: 1,
				heightBand: (...of: [number, number, HeightBandRequest]) => {
					asked++;
					return source.heightBand(...of);
				}
			};
			const onProgress = (done: number) => done >= share && control.abort();
			await expect(make({ signal: control.signal, onProgress }, count)).rejects.toThrow(
				control.signal.reason
			);
			const then = asked;
			await new Promise((resolve) => setTimeout(resolve, 300));
			expect(asked).toBe(then);
		}
	});

	it('stops when the world changes, also while it is written', async () => {
		for (const share of [0.2, 1]) {
			const source = sourceOf(detail);
			const onProgress = (done: number) => {
				if (done >= share) source.version = 2;
			};
			await expect(make({ onProgress }, source)).rejects.toThrow(WorldChanged);
		}
	});
});

describe('the heightmap of a planet', () => {
	it('goes on from its last column to its first', async () => {
		const world = createWorld({ seed: 'seam', extent: GLOBE_EXTENT });
		setStepParameter(world, 'height', 'resolution', 128);
		await runStale(world);
		const detail = createWorldDetail(snapshotForDetail(world));
		const { width, height } = heightmapGrid(detail.extent, 1024);
		const { metres } = sampleHeightBand(detail, { width, height, top: 0, rows: height });
		/** The mean step between two columns, over every row. */
		const step = (a: number, b: number) => {
			let sum = 0;
			for (let y = 0; y < height; y++) {
				sum += Math.abs(metres[y * width + a]! - metres[y * width + b]!);
			}
			return sum / height;
		};
		const inside = Array.from({ length: 64 }, (_, i) => step(16 * i, 16 * i + 1));
		expect(step(width - 1, 0)).toBeLessThan(Math.max(...inside));
		expect(step(width - 1, 0)).toBeGreaterThan(0);
	});
});
