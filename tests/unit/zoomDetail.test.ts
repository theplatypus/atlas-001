import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	FIELD_TEMPERATURE_SUMMER,
	GRAPH_REGIONS,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import { createValleys } from '../../src/lib/world/detail/valleys.js';
import type { ValleySample } from '../../src/lib/world/detail/valleys.js';
import type { World } from '../../src/lib/world/model/types.js';
import { pointInRing } from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { JsonWorldSerializer } from '../../src/lib/world/serialization/serializer.js';
import {
	createWorldDetail,
	sampleBicubic,
	sampleBilinear,
	sampleBSpline,
	reliefFields,
	snapshotForDetail as fullSnapshot,
	storedValley,
	valleyCalm
} from '../../src/lib/world/detail/index.js';
import type { DetailField, DetailSnapshot } from '../../src/lib/world/detail/index.js';
import {
	LAB_KM,
	prepareSkeleton,
	skeletonElevation,
	tributariesOf
} from '../../src/lib/world/skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import type { SkeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import { createSurfaceNoise } from '../../src/lib/world/generation/surfaceNoise.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';
import type { Bounds, WorldDetail } from '../../src/lib/world/detail/index.js';
import { traceLines } from '../../src/lib/world/generation/vector/contour.js';
import { latitudeSnowline } from '../../src/lib/world/generation/snowline.js';
import { landFromElevation } from '../../src/lib/world/generation/land.js';

let world: World;
let detail: WorldDetail;

/**
 * A world's detail snapshot, with finishing erosion off: it builds its
 * blocks wherever mountains are first asked for at close zoom, too slow
 * for checks spread over a world. Where erosion matters, a test takes the
 * full snapshot and keeps to one place; `finishingErosion.test.ts` checks
 * erosion itself.
 */
function snapshotForDetail(w: World): DetailSnapshot {
	const snap = fullSnapshot(w);
	return snap.skeleton
		? { ...snap, skeleton: { ...snap.skeleton, finishingErosion: false } }
		: snap;
}

/** The highest stored cell's centre: the heart of the highest range. */
function summitOf(w: World): { x: number; y: number } {
	const f = w.fields.get(FIELD_HEIGHT)!;
	let best = -Infinity;
	let at = { x: 0, y: 0 };
	for (let r = 0; r < f.height; r++) {
		for (let c = 0; c < f.width; c++) {
			const v = f.data[r * f.width + c]!;
			if (v <= best) continue;
			best = v;
			at = {
				x: f.extent.minX + ((c + 0.5) * (f.extent.maxX - f.extent.minX)) / f.width,
				y: f.extent.minY + ((r + 0.5) * (f.extent.maxY - f.extent.minY)) / f.height
			};
		}
	}
	return at;
}

beforeAll(async () => {
	world = createWorld({ seed: 'zoom-detail' });
	// Pinned as it was before the Poisson-disc sampler, which moves every
	// region: the limits below were set on this world's ranges.
	setStepParameter(world, 'controlPoints', 'sampler', 'dart');
	// Pinned as it was before continental islands: their straits change the
	// whole world downstream, and with them three cross-sections round the
	// summit stop matching at level 9 with finishing erosion.
	setStepParameter(world, 'landMask', 'continentalIslands', 0);
	await runStale(world);
	detail = createWorldDetail(snapshotForDetail(world));
}, 60_000);

/** Cells of a field, with their centre coordinates. */
function* centres(field: { width: number; height: number; extent: World['metadata']['extent'] }) {
	const { width, height, extent } = field;
	for (let r = 0; r < height; r++) {
		for (let c = 0; c < width; c++) {
			yield {
				i: r * width + c,
				x: extent.minX + ((c + 0.5) / width) * (extent.maxX - extent.minX),
				y: extent.minY + ((r + 0.5) / height) * (extent.maxY - extent.minY)
			};
		}
	}
}

/** Lines where the detailed potential crosses zero, over a small window sampled finely. */
function coastIn(box: Bounds, level: number, samples = 240): Position[][] {
	const values = new Float32Array(samples * samples);
	for (let r = 0; r < samples; r++) {
		for (let c = 0; c < samples; c++) {
			const x = box.minX + ((c + 0.5) / samples) * (box.maxX - box.minX);
			const y = box.minY + ((r + 0.5) / samples) * (box.maxY - box.minY);
			values[r * samples + c] = detail.potential(x, y, level);
		}
	}
	return (
		traceLines({ values, width: samples, height: samples, extent: box, wrapX: false }, [0], 0).get(
			0
		) ?? []
	);
}

const lengthOf = (lines: Position[][]) =>
	lines.reduce(
		(sum, line) =>
			sum +
			line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i]![0], p[1] - line[i]![1]), 0),
		0
	);

/** The stored height's cell size, in degrees. */
const heightCell = () => {
	const f = world.fields.get(FIELD_HEIGHT)!;
	return Math.max(
		(f.extent.maxX - f.extent.minX) / f.width,
		(f.extent.maxY - f.extent.minY) / f.height
	);
};

/** The plain fine-relief amplitude: a quarter of the elevation range around each cell, plus 20 m. */
function amplitudeOf(field: DetailField): DetailField {
	const { data } = field;
	const { width, height } = field.grid;
	const out = new Float32Array(width * height);
	for (let r = 0; r < height; r++) {
		for (let c = 0; c < width; c++) {
			let lo = Infinity;
			let hi = -Infinity;
			for (let dr = -1; dr <= 1; dr++) {
				for (let dc = -1; dc <= 1; dc++) {
					const v =
						data[
							Math.min(height - 1, Math.max(0, r + dr)) * width +
								Math.min(width - 1, Math.max(0, c + dc))
						]!;
					lo = Math.min(lo, v);
					hi = Math.max(hi, v);
				}
			}
			out[r * width + c] = 0.25 * (hi - lo) + 20;
		}
	}
	return { ...field, data: out };
}

/** Metres along a degree of the sphere the detail uses. */
const METRES_PER_DEGREE = 111_195;

interface ReliefMeasure {
	/** Median and 90th-percentile slope, in metres per metre. */
	median: number;
	p90: number;
	/** Highest minus lowest elevation in the square, metres. */
	relief: number;
	level: number;
}

/**
 * The relief a map shows around a point at a zoom: detailed elevation at that
 * zoom's level of detail over a square `sizeKm` across, sampled at the zoom's
 * pixel size (MapLibre's 512-pixel tiles), with slopes between neighbouring
 * samples.
 */
function measureRelief(
	d: WorldDetail,
	cx: number,
	cy: number,
	zoom: number,
	sizeKm = 16
): ReliefMeasure {
	const level = d.levelForZoom(zoom);
	const step = 360 / (512 * 2 ** zoom);
	const metresX = METRES_PER_DEGREE * Math.cos((cy * Math.PI) / 180);
	const n = Math.ceil((sizeKm * 1000) / (step * METRES_PER_DEGREE));
	const stepX = step * (METRES_PER_DEGREE / metresX);
	const x0 = cx - (n / 2) * stepX;
	const y0 = cy - (n / 2) * step;
	const area = d.within({
		minX: x0,
		maxX: x0 + (n + 1) * stepX,
		minY: y0,
		maxY: y0 + (n + 1) * step
	});
	const w = n + 1;
	const grid = new Float64Array(w * w);
	let min = Infinity;
	let max = -Infinity;
	for (let r = 0; r < w; r++) {
		for (let c = 0; c < w; c++) {
			const e = area.elevation(x0 + c * stepX, y0 + r * step, level);
			grid[r * w + c] = e;
			if (r < n && c < n) {
				min = Math.min(min, e);
				max = Math.max(max, e);
			}
		}
	}
	const metres = step * METRES_PER_DEGREE;
	const slopes: number[] = [];
	for (let r = 0; r < n; r++) {
		for (let c = 0; c < n; c++) {
			const e = grid[r * w + c]!;
			slopes.push(Math.hypot(grid[r * w + c + 1]! - e, grid[(r + 1) * w + c]! - e) / metres);
		}
	}
	slopes.sort((a, b) => a - b);
	return {
		median: slopes[slopes.length >> 1]!,
		p90: slopes[Math.floor(slopes.length * 0.9)]!,
		relief: max - min,
		level
	};
}

/** The centre of the highest stored cell, and its height. */
function highestCell(of: World = world): { x: number; y: number; height: number } {
	const f = of.fields.get(FIELD_HEIGHT)!;
	let best = 0;
	for (let i = 1; i < f.data.length; i++) if (f.data[i]! > f.data[best]!) best = i;
	const [x, y] = cellCentre(f, best);
	return { x, y, height: f.data[best]! };
}

function cellCentre(
	f: { width: number; height: number; extent: World['metadata']['extent'] },
	i: number
): Position {
	return [
		f.extent.minX + ((i % f.width) + 0.5) * ((f.extent.maxX - f.extent.minX) / f.width),
		f.extent.minY + (Math.floor(i / f.width) + 0.5) * ((f.extent.maxY - f.extent.minY) / f.height)
	];
}

/**
 * The calmest lowland plain: a stored cell between 20 and 200 m, well inland,
 * whose neighbourhood out to two cells is all below 200 m and at least three
 * cells from any river.
 */
function lowlandPlain(): Position {
	const f = world.fields.get(FIELD_HEIGHT)!;
	const cell = heightCell();
	const rivers = snapshotForDetail(world).rivers.flatMap((r) => r.points);
	let best: { p: Position; range: number } | undefined;
	for (let r = 2; r < f.height - 2; r++) {
		for (let c = 2; c < f.width - 2; c++) {
			const i = r * f.width + c;
			const h = f.data[i]!;
			if (h < 20 || h > 200) continue;
			let lo = Infinity;
			let hi = -Infinity;
			for (let dr = -2; dr <= 2; dr++) {
				for (let dc = -2; dc <= 2; dc++) {
					const v = f.data[(r + dr) * f.width + c + dc]!;
					lo = Math.min(lo, v);
					hi = Math.max(hi, v);
				}
			}
			if (lo < 5 || hi > 200) continue;
			const p = cellCentre(f, i);
			if (rivers.some(([x, y]) => Math.hypot(x - p[0], y - p[1]) < 3 * cell)) continue;
			if (!best || hi - lo < best.range) best = { p, range: hi - lo };
		}
	}
	if (!best) throw new Error('no lowland plain');
	return best.p;
}

const percent = (m: ReliefMeasure) =>
	`level ${m.level}: median ${(100 * m.median).toFixed(1)}%, p90 ${(100 * m.p90).toFixed(1)}%, relief ${m.relief.toFixed(0)} m`;

/** A point on the stored coast: a mask cell next to one of the other kind. */
function coastPoint(): Position {
	const mask = world.fields.get(FIELD_LAND_MASK)!;
	for (const { i, x, y } of centres(mask)) {
		const c = i % mask.width;
		if (c + 1 < mask.width && mask.data[i]! !== mask.data[i + 1]!) {
			return [x + (mask.extent.maxX - mask.extent.minX) / mask.width / 2, y];
		}
	}
	throw new Error('no coast');
}

/** Whether a river's valley, or a lake's bank, can shape the ground at a place. */
const waterNear = (snap: DetailSnapshot): ((x: number, y: number) => boolean) => {
	const { extent } = snap;
	const cell = (extent.maxX - extent.minX) / snap.height!.grid.width;
	const valleys = createValleys(snap.rivers, extent, cell);
	const model = createWorldDetail({ ...snap, rivers: [] });
	// A river may be lengthened by a cell to the shore, its valley with it.
	const around = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i * cell, j * cell] as const));
	return (x, y) =>
		model.nearLake(x, y) || around.some(([dx, dy]) => valleys.distance(x + dx, y + dy) < cell);
};

describe('detail model foundations', () => {
	it('snapshots plain data, and keeps the detail model free of the UI', () => {
		const snapshot = snapshotForDetail(world);
		const copy = structuredClone(snapshot);
		expect(copy.regions.length).toBe(snapshot.regions.length);
		expect(copy.rivers.length).toBe(snapshot.rivers.length);
		// Every reach, a delta's branches marked: no valley is carved along those.
		const reaches = new Map<string, boolean>();
		world.graphs.get(GRAPH_RIVERS)!.forEachEdge((id, a) => {
			reaches.set(id, a.distributary === true);
		});
		expect(new Map(snapshot.rivers.map((r) => [r.id, r.distributary]))).toEqual(reaches);
		expect(reaches.size).toBeGreaterThan(10);
		expect(copy.height!.data.length).toBe(snapshot.height!.data.length);
		const dir = join(process.cwd(), 'src/lib/world/detail');
		for (const file of readdirSync(dir)) {
			const text = readFileSync(join(dir, file), 'utf8');
			expect(text, file).not.toMatch(/maplibre-gl|svelte/);
		}
	});

	it('samples bicubically through every stored value, continuously', () => {
		const field = snapshotForDetail(world).height!;
		for (const { i, x, y } of centres(field.grid)) {
			expect(sampleBicubic(field, x, y)).toBeCloseTo(field.data[i]!, 3);
		}
		const cellX = (field.grid.extent.maxX - field.grid.extent.minX) / field.grid.width;
		const x = field.grid.extent.minX + 10 * cellX;
		const y = (field.grid.extent.minY + field.grid.extent.maxY) / 2;
		const left = sampleBicubic(field, x - 1e-7, y);
		const right = sampleBicubic(field, x + 1e-7, y);
		expect(Math.abs(left - right)).toBeLessThan(1e-2);
	});

	it('samples a helper field by B-spline: within its range, its slope unbroken at cell lines', () => {
		const width = 12;
		const height = 9;
		const data = new Float32Array(width * height).map((_, i) => ((i * 7919) % 101) - 50);
		const field: DetailField = {
			grid: {
				kind: 'lonlat',
				width,
				height,
				extent: { minX: 0, minY: 0, maxX: 12, maxY: 9 }
			},
			data
		};
		for (let k = 0; k < 2000; k++) {
			const v = sampleBSpline(field, ((k * 0.6180339) % 1) * 12, ((k * 0.4142135) % 1) * 9);
			expect(v).toBeGreaterThanOrEqual(-50);
			expect(v).toBeLessThanOrEqual(50);
		}
		// Slopes either side of a cell line (between cell centres 4.5 and 5.5, at x = 5).
		const slopeJump = (sample: (f: DetailField, x: number, y: number) => number) => {
			const h = 1e-4;
			const left = (sample(field, 5 - h, 4.3) - sample(field, 5 - 2 * h, 4.3)) / h;
			const right = (sample(field, 5 + 2 * h, 4.3) - sample(field, 5 + h, 4.3)) / h;
			// Centres sit at half cells, so bilinear breaks at x = 5.5, the B-spline nowhere.
			const left2 = (sample(field, 5.5 - h, 4.3) - sample(field, 5.5 - 2 * h, 4.3)) / h;
			const right2 = (sample(field, 5.5 + 2 * h, 4.3) - sample(field, 5.5 + h, 4.3)) / h;
			return Math.max(Math.abs(left - right), Math.abs(left2 - right2));
		};
		expect(slopeJump(sampleBSpline)).toBeLessThan(0.01);
		expect(slopeJump(sampleBilinear)).toBeGreaterThan(1);
	});

	it('derives the level of detail from cell size in pixels', () => {
		expect(detail.levelForZoom(2)).toBe(0);
		expect(detail.thresholdZoom).toBeGreaterThanOrEqual(4);
		expect(detail.thresholdZoom).toBeLessThanOrEqual(6);
		expect(detail.levelForZoom(detail.thresholdZoom)).toBe(1);
		expect(detail.levelForZoom(detail.thresholdZoom + 3)).toBe(4);
		expect(detail.levelForZoom(20)).toBe(detail.levelForZoom(18));
		const planet = createWorld({
			seed: 'p',
			extent: WORLD_PRESETS.find((p) => p.id === 'planet')!.extent
		});
		// Same cell size in degrees as a region, so the same threshold.
		const planetDetail = createWorldDetail({
			...snapshotForDetail(world),
			extent: planet.metadata.extent
		});
		expect(planetDetail.thresholdZoom).toBe(detail.thresholdZoom);
	});
});

describe('detailed land and sea', () => {
	it('agrees with the stored land, the ground above the sea, at every cell centre at level 0', () => {
		const mask = world.fields.get(FIELD_LAND_MASK)!;
		const land = landFromElevation(world, mask.width, mask.height);
		for (const { i, x, y } of centres(mask)) {
			expect(detail.isLand(x, y, 0), `${x},${y}`).toBe(land[i]! >= 0.5);
		}
	});

	it('grows the coast finer, within one stored cell of the stored coast', () => {
		const [cx, cy] = coastPoint();
		const cell =
			(world.metadata.extent.maxX - world.metadata.extent.minX) /
			world.fields.get(FIELD_LAND_MASK)!.width;
		const box = { minX: cx - cell, maxX: cx + cell, minY: cy - cell, maxY: cy + cell };
		const lengths = [0, 4, 8].map((level) => lengthOf(coastIn(box, level, 400)));
		expect(lengths[1]!).toBeGreaterThan(lengths[0]!);
		expect(lengths[2]!).toBeGreaterThan(lengths[1]!);
		for (const line of coastIn(box, 8, 400)) {
			for (const [x, y] of line) {
				// Within a cell, the stored coast is crossed: level-0 land and sea both occur.
				const signs = new Set<boolean>([detail.isLand(x, y, 0)]);
				for (let a = 0; a < 16; a++) {
					const angle = (a / 16) * 2 * Math.PI;
					signs.add(detail.isLand(x + cell * Math.cos(angle), y + cell * Math.sin(angle), 0));
				}
				expect(signs.size).toBe(2);
			}
		}
	});

	it('answers land or sea exactly as the potential does, shortcut or not', () => {
		const { extent } = world.metadata;
		for (const level of [0, 1, 4, 9, 14]) {
			for (let k = 0; k < 4000; k++) {
				const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
				const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
				expect(detail.isLand(x, y, level)).toBe(detail.potential(x, y, level) > 0);
			}
		}
	});
});

describe('volcanic islands in detail', () => {
	let islandWorld: World;
	let islandDetail: WorldDetail;
	/** Islands on the mask's grid that stand apart from the continents and other islands, as their cells. */
	let islands: number[][];
	let land: Float32Array;
	let width: number;
	let height: number;

	beforeAll(async () => {
		islandWorld = createWorld({ seed: 'islands-downstream' });
		setStepParameter(islandWorld, 'hotspots', 'count', 14);
		await runStale(islandWorld);
		islandDetail = createWorldDetail(snapshotForDetail(islandWorld));
		const mask = islandWorld.fields.get(FIELD_LAND_MASK)!;
		({ width, height } = mask);
		land = landFromElevation(islandWorld, width, height);
		// Island cells, grouped by flood fill, kept where no mask land is near.
		const isIsland = (i: number) => land[i]! >= 0.5 && mask.data[i]! < 0.5;
		const seen = new Uint8Array(land.length);
		islands = [];
		for (let start = 0; start < land.length; start++) {
			if (!isIsland(start) || seen[start]) continue;
			const cells: number[] = [];
			const stack = [start];
			seen[start] = 1;
			while (stack.length > 0) {
				const i = stack.pop()!;
				cells.push(i);
				const r = Math.floor(i / width);
				const c = i % width;
				for (const [dr, dc] of [
					[-1, 0],
					[1, 0],
					[0, -1],
					[0, 1]
				]) {
					const j = (r + dr!) * width + (c + dc!);
					if (r + dr! < 0 || r + dr! >= height || c + dc! < 0 || c + dc! >= width) continue;
					if (isIsland(j) && !seen[j]) {
						seen[j] = 1;
						stack.push(j);
					}
				}
			}
			// Islands of an archipelago or an arc can stand within a few cells
			// of each other: only those with sea all round are kept.
			const own = new Set(cells);
			const nearMask = cells.some((i) => {
				const r = Math.floor(i / width);
				const c = i % width;
				for (let dr = -3; dr <= 3; dr++) {
					for (let dc = -3; dc <= 3; dc++) {
						const rr = r + dr;
						const cc = c + dc;
						if (rr < 0 || rr >= height || cc < 0 || cc >= width) return true;
						const j = rr * width + cc;
						if (mask.data[j]! >= 0.5) return true;
						if (land[j]! >= 0.5 && !own.has(j)) return true;
					}
				}
				return false;
			});
			if (!nearMask) islands.push(cells);
		}
	}, 120_000);

	const centreOf = (i: number): Position => {
		const { extent } = islandWorld.metadata;
		return [
			extent.minX + (((i % width) + 0.5) / width) * (extent.maxX - extent.minX),
			extent.minY + ((Math.floor(i / width) + 0.5) / height) * (extent.maxY - extent.minY)
		];
	};

	it('makes each island land at level 0 at its stored cells', () => {
		expect(islands.length).toBeGreaterThan(0);
		for (const cells of islands) {
			for (const i of cells) expect(islandDetail.isLand(...centreOf(i), 0), `cell ${i}`).toBe(true);
		}
	});

	it('keeps each island land surrounded by sea at level 8, at least 1 m high wherever it is land', () => {
		const { extent } = islandWorld.metadata;
		const cell = (extent.maxX - extent.minX) / width;
		for (const cells of islands) {
			// Its cell farthest from the sea is land at level 8.
			const inner = cells.reduce(
				(best, i) => {
					const r = Math.floor(i / width);
					const c = i % width;
					const sea = [
						[r - 1, c],
						[r + 1, c],
						[r, c - 1],
						[r, c + 1]
					].filter(([rr, cc]) => land[rr! * width + cc!]! < 0.5).length;
					return sea < best.sea ? { i, sea } : best;
				},
				{ i: cells[0]!, sea: 5 }
			).i;
			expect(islandDetail.isLand(...centreOf(inner), 8), `island cell ${inner}`).toBe(true);
			// Two cells out from every one of its cells, the sea.
			const [minX, maxX, minY, maxY] = cells.reduce(
				([a, b, c, d], i) => {
					const [x, y] = centreOf(i);
					return [Math.min(a, x), Math.max(b, x), Math.min(c, y), Math.max(d, y)];
				},
				[Infinity, -Infinity, Infinity, -Infinity]
			);
			const margin = 2.5 * cell;
			for (let a = 0; a < 64; a++) {
				const t = a / 64;
				const ring: Position[] = [
					[minX - margin + t * (maxX - minX + 2 * margin), minY - margin],
					[minX - margin + t * (maxX - minX + 2 * margin), maxY + margin],
					[minX - margin, minY - margin + t * (maxY - minY + 2 * margin)],
					[maxX + margin, minY - margin + t * (maxY - minY + 2 * margin)]
				];
				for (const [x, y] of ring) expect(islandDetail.isLand(x, y, 8), `${x},${y}`).toBe(false);
			}
			// At least 1 m wherever the island is land, sampled over its box.
			let landSamples = 0;
			for (let k = 0; k < 400; k++) {
				const x = minX - cell + ((k * 0.6180339) % 1) * (maxX - minX + 2 * cell);
				const y = minY - cell + ((k * 0.4142135) % 1) * (maxY - minY + 2 * cell);
				if (!islandDetail.isLand(x, y, 8)) continue;
				landSamples += 1;
				expect(islandDetail.elevation(x, y, 8), `${x},${y}`).toBeGreaterThanOrEqual(1);
			}
			expect(landSamples).toBeGreaterThan(0);
		}
	});
});

describe('detailed elevation', () => {
	it('is above the sea on land and below it at sea, at every level', () => {
		const { extent } = world.metadata;
		for (const level of [0, 2, 5, 9]) {
			for (let k = 0; k < 2000; k++) {
				const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
				const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
				const e = detail.elevation(x, y, level);
				if (detail.isLand(x, y, level)) expect(e).toBeGreaterThanOrEqual(1);
				else expect(e).toBeLessThan(0);
			}
		}
	});

	it('equals the stored elevation at cell centres at level 0, but where the coast corrects it', () => {
		const height = world.fields.get(FIELD_HEIGHT)!;
		let equal = 0;
		let total = 0;
		for (const { i, x, y } of centres(height)) {
			total += 1;
			const stored = height.data[i]!;
			const value = detail.elevation(x, y, 0);
			if (Math.abs(value - stored) < 1e-3) equal += 1;
			else {
				// Only a correction of sign at the coast: lifted to 1 m or sunk below 0.
				expect([1, -1]).toContain(value);
			}
		}
		expect(equal / total).toBeGreaterThan(0.97);
	});

	it('adds much less relief to plains than to ranges', () => {
		// Averaged over many places of each kind: any single place may sit in a
		// valley or where the noise happens to be near zero.
		const height = world.fields.get(FIELD_HEIGHT)!;
		const flat: { x: number; y: number }[] = [];
		const steep: { x: number; y: number; range: number }[] = [];
		for (const { i, x, y } of centres(height)) {
			const c = i % height.width;
			if (
				c === 0 ||
				c === height.width - 1 ||
				i < height.width ||
				i >= height.data.length - height.width
			)
				continue;
			const range = Math.max(
				Math.abs(height.data[i + 1]! - height.data[i - 1]!),
				Math.abs(height.data[i + height.width]! - height.data[i - height.width]!)
			);
			if (height.data[i]! > 50 && range < 5) flat.push({ x, y });
			if (height.data[i]! > 50) steep.push({ x, y, range });
		}
		steep.sort((a, b) => b.range - a.range);
		expect(flat.length).toBeGreaterThan(10);
		const spread = (places: { x: number; y: number }[]) => {
			let sum = 0;
			let count = 0;
			for (const p of places) {
				for (let k = 0; k < 9; k++) {
					const x = p.x + (k % 3) * 0.01;
					const y = p.y + Math.floor(k / 3) * 0.01;
					sum += Math.abs(detail.elevation(x, y, 8) - detail.elevation(x, y, 0));
					count++;
				}
			}
			return sum / count;
		};
		expect(spread(flat.slice(0, 40)) * 5).toBeLessThan(spread(steep.slice(0, 40)));
	});

	it('adds less slope at each finer level on plains, from level 2', () => {
		// Mountains are checked on their own, from two levels past erosion.
		const { extent } = world.metadata;
		const cell = heightCell();
		const { amplitude, mountain } = reliefFields(snapshotForDetail(world).height!);
		// Inland places, well clear of the coast at every level: calm plains,
		// off the rivers' valleys, whose channels narrow from level to level.
		const snap = snapshotForDetail(world);
		const valleys = createValleys(snap.rivers!, snap.extent, cell);
		const plains: Position[] = [];
		for (let k = 0; plains.length < 150 && k < 60000; k++) {
			const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
			if (detail.potential(x, y, 0) <= 0.3 || detail.elevation(x, y, 0) <= 20) continue;
			if (valleys.at(x, y, 1, { carve: 0, near: 1 }).near < 1) continue;
			if (sampleBSpline(mountain, x, y) === 0 && sampleBSpline(amplitude, x, y) < 120) {
				plains.push([x, y]);
			}
		}
		expect(plains.length).toBe(150);
		const addedSlope = (places: Position[], level: number) => {
			// A step well inside the finest wavelength added at this level.
			const h = cell / 2 ** (level + 3);
			const gain = (x: number, y: number) =>
				detail.elevation(x, y, level) - detail.elevation(x, y, level - 1);
			let sum = 0;
			for (const [x, y] of places) {
				const g = gain(x, y);
				sum += Math.hypot(gain(x + h, y) - g, gain(x, y + h) - g) / h;
			}
			return sum / places.length;
		};
		for (let level = 3; level <= 10; level++) {
			expect(addedSlope(plains, level), `plains, level ${level}`).toBeLessThan(
				addedSlope(plains, level - 1)
			);
		}
	});

	it('adds less slope at each finer level in mountains, from two levels past erosion', () => {
		// Round the summit, where finishing erosion builds its blocks once.
		const snap = fullSnapshot(world);
		const eroded = createWorldDetail(snap);
		const share = snap.skeleton!.share;
		const summit = summitOf(world);
		const cell = heightCell();
		const places: Position[] = [];
		for (let k = 0; places.length < 150 && k < 5000; k++) {
			const x = summit.x + (((k * 0.6180339) % 1) - 0.5) * 0.15;
			const y = summit.y + (((k * 0.4142135) % 1) - 0.5) * 0.15;
			if (sampleBicubic(share, x, y) >= 1) places.push([x, y]);
		}
		expect(places.length).toBe(150);
		const addedSlope = (level: number) => {
			// A step well inside the finest wavelength added at this level.
			const h = cell / 2 ** (level + 3);
			const gain = (x: number, y: number) =>
				eroded.elevation(x, y, level) - eroded.elevation(x, y, level - 1);
			let sum = 0;
			for (const [x, y] of places) {
				const g = gain(x, y);
				sum += Math.hypot(gain(x + h, y) - g, gain(x, y + h) - g) / h;
			}
			return sum / places.length;
		};
		// Each generation of finer tributaries adds about as much slope as
		// the one before, a level or so on: past the last one's fade, less.
		const levels = detail.tributaryLevels();
		const from = Math.max(detail.erosionLevel + 3, levels[levels.length - 1]! + 2);
		let before = addedSlope(from - 1);
		for (let level = from; level <= Math.max(from + 1, 11); level++) {
			const added = addedSlope(level);
			console.log(`mountains, level ${level}: ${added.toFixed(0)} against ${before.toFixed(0)}`);
			expect(added, `mountains, level ${level}`).toBeLessThan(before);
			before = added;
		}
	});

	it('keeps the added relief within its amplitude off the skeleton, and plains as they were', () => {
		const snap = snapshotForDetail(world);
		const share = snap.skeleton!.share;
		// The relief alone: no valleys, no lakes to hold their banks up, and no
		// sediment to calm it.
		const plain = createWorldDetail({
			...snap,
			rivers: [],
			lakes: undefined,
			sediment: undefined
		});
		const field = snap.height!;
		const { amplitude, mountain } = reliefFields(field);
		const cell = heightCell();
		const noise = createSurfaceNoise(rngFromString(`${snap.seed}::height::relief`), snap.extent);
		const { extent } = world.metadata;
		let calm = 0;
		let rough = 0;
		for (let k = 0; k < 12000; k++) {
			const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
			if (plain.potential(x, y, 0) < 0.3) continue;
			const base = sampleBicubic(field, x, y);
			if (base < 5) continue;
			// Inside the skeleton's domain, the mountains are its own.
			if (sampleBicubic(share, x, y) > 0) continue;
			const a = sampleBSpline(amplitude, x, y);
			const m = sampleBSpline(mountain, x, y);
			for (const level of [1, 3, 8]) {
				const added = plain.elevation(x, y, level) - base;
				if (plain.elevation(x, y, level) > 1) {
					expect(Math.abs(added)).toBeLessThanOrEqual(a + 1e-6);
				}
				if (a >= 120) rough++;
				if (a < 120 && m === 0) {
					// Calm plains: the plain octaves as before, the newest at half weight.
					let expected = 0;
					for (let o = 0; o < level; o++) {
						const share = o === level - 1 ? 0.5 : 1;
						expected += share * 0.5 * 0.42 ** o * noise.raw(x, y, 2 ** o / cell);
					}
					expect(added).toBeCloseTo(Math.max(base + a * expected, 1) - base, 6);
					calm++;
				}
			}
		}
		expect(calm).toBeGreaterThan(50);
		expect(rough).toBeGreaterThan(50);
	});

	it('fades new detail in: level 1 adds at most 60% of what level 3 adds over a range', () => {
		const snap = snapshotForDetail(world);
		const share = snap.skeleton!.share;
		const { extent } = world.metadata;
		let first = 0;
		let third = 0;
		let count = 0;
		for (let k = 0; k < 200000 && count < 300; k++) {
			const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
			if (sampleBicubic(share, x, y) < 0.9 || detail.potential(x, y, 1) < 0.3) continue;
			const stored = detail.elevation(x, y, 0);
			first += (detail.elevation(x, y, 1) - stored) ** 2;
			third += (detail.elevation(x, y, 3) - stored) ** 2;
			count++;
		}
		expect(count).toBe(300);
		expect(Math.sqrt(first / count)).toBeLessThanOrEqual(0.6 * Math.sqrt(third / count));
		expect(Math.sqrt(first / count)).toBeGreaterThan(0.1 * Math.sqrt(third / count));
	});
});

describe('mountain relief field', () => {
	it('keeps plains as they were, and a range within its height above the lowland', () => {
		const field = snapshotForDetail(world).height!;
		const { amplitude, mountain } = reliefFields(field);
		const old = amplitudeOf(field);
		const { data } = field;
		const { width, height } = field.grid;
		let plains = 0;
		let ranges = 0;
		for (let i = 0; i < data.length; i++) {
			if (mountain.data[i] === 0) {
				expect(amplitude.data[i]).toBeCloseTo(old.data[i]!, 3);
				plains++;
			}
			if (mountain.data[i] === 1) {
				// Height above the lowest stored cell within four cells, never below the sea.
				const r = Math.floor(i / width);
				const c = i % width;
				let lowland = Infinity;
				for (let dr = -4; dr <= 4; dr++) {
					for (let dc = -4; dc <= 4; dc++) {
						const rr = Math.min(height - 1, Math.max(0, r + dr));
						const cc = Math.min(width - 1, Math.max(0, c + dc));
						lowland = Math.min(lowland, data[rr * width + cc]!);
					}
				}
				expect(amplitude.data[i]!).toBeLessThanOrEqual(data[i]! - Math.max(0, lowland) + 1e-3);
				ranges++;
			}
		}
		expect(plains).toBeGreaterThan(100);
		expect(ranges).toBeGreaterThan(20);
		const summit = highestCell();
		const best = data.indexOf(Math.max(...data));
		expect(amplitude.data[best]!).toBeLessThanOrEqual(summit.height);
		expect(amplitude.data[best]!).toBeGreaterThan(500);
	});

	it('shows no crease along stored cell lines', () => {
		const field = snapshotForDetail(world).height!;
		const { amplitude } = reliefFields(field);
		const cellX = (field.grid.extent.maxX - field.grid.extent.minX) / field.grid.width;
		const cellY = (field.grid.extent.maxY - field.grid.extent.minY) / field.grid.height;
		// The second difference over a step h: it shrinks as h squared where the
		// field is smooth, but only as h across a crease.
		const bend = (x: number, y: number, h: number) =>
			Math.abs(
				sampleBSpline(amplitude, x + h, y) -
					2 * sampleBSpline(amplitude, x, y) +
					sampleBSpline(amplitude, x - h, y)
			);
		let checked = 0;
		for (let k = 0; k < 400; k++) {
			const c = 10 + ((k * 37) % (field.grid.width - 20));
			const y = field.grid.extent.minY + (10 + ((k * 53) % (field.grid.height - 20)) + 0.3) * cellY;
			// Cell edges and centres both: the spline's knots sit at centres.
			for (const at of [0, 0.5]) {
				const x = field.grid.extent.minX + (c + at) * cellX;
				const coarse = bend(x, y, cellX * 1e-2);
				if (coarse < 1e-6) continue;
				expect(bend(x, y, cellX * 1e-3) / coarse).toBeLessThan(0.02);
				checked++;
			}
		}
		expect(checked).toBeGreaterThan(300);
	});
});

describe('climate in the detail', () => {
	it('gives the stored summer temperature on the stored surface, colder higher up', () => {
		const snap = snapshotForDetail(world);
		const summer = world.fields.get(FIELD_TEMPERATURE_SUMMER)!;
		expect(snap.summer).toBeDefined();
		expect(snap.lapseRate).toBe(6.5);
		let checked = 0;
		for (const { i, x, y } of centres(summer)) {
			if (i % 7 !== 0) continue;
			const e = detail.elevation(x, y, 0);
			// Where the coast corrects the stored height, the surface moves a metre.
			expect(detail.warmestMonth(x, y, e)).toBeCloseTo(summer.data[i]!, 1);
			if (e > 0) {
				expect(detail.warmestMonth(x, y, e + 1000)).toBeCloseTo(summer.data[i]! - 6.5, 1);
			}
			checked++;
		}
		expect(checked).toBeGreaterThan(1000);
	});

	it('falls back to a latitude snowline without a climate', () => {
		const snap = snapshotForDetail(world);
		const bare = createWorldDetail({ ...snap, summer: undefined });
		for (const lat of [-60, -20, 0, 35, 70]) {
			const snowline = 600 + 4600 * Math.cos((lat * Math.PI) / 180) ** 1.5;
			expect(bare.warmestMonth(10, lat, snowline)).toBeCloseTo(0, 9);
			expect(bare.warmestMonth(10, lat, snowline + 1000)).toBeCloseTo(-6.5, 9);
		}
	});
});

describe('relief as the map shows it', () => {
	it('gives the highest range mountain slopes at zoom 11', async () => {
		// The median of five worlds whose highest ranges stand above 3,000 m, as
		// the scenario asks. One world is no measure: a summit beside a broad
		// trough or on a high plateau can stand on gentle ground.
		const measures: ReliefMeasure[] = [];
		for (const seed of ['zoom-detail-range', 'slope-1', 'slope-2', 'slope-3', 'slope-4']) {
			const ranged = createWorld({ seed });
			await runStale(ranged);
			const detail = createWorldDetail(snapshotForDetail(ranged));
			const summit = highestCell(ranged);
			expect(summit.height, seed).toBeGreaterThan(3000);
			const m = measureRelief(detail, summit.x, summit.y, 11);
			console.log(`zoom 11, ${seed} (${summit.height.toFixed(0)} m): ${percent(m)}`);
			expect(m.relief, seed).toBeGreaterThanOrEqual(800);
			measures.push(m);
		}
		const medians = measures.map((m) => m.median).sort((a, b) => a - b);
		expect(medians[2]).toBeGreaterThanOrEqual(0.2);
	}, 120_000);

	it('keeps lowland plains gentle at zoom 11', () => {
		const [x, y] = lowlandPlain();
		const m = measureRelief(detail, x, y, 11);
		console.log(`zoom 11, plain: ${percent(m)}`);
		expect(m.median).toBeLessThan(0.05);
	}, 60_000);
});

/** Whether any two segments of these lines cross, binned so it stays quick. */
function anyCrossing(lines: Position[][], cell: number): string | undefined {
	const bins = new Map<string, [number, number][]>();
	const binOf = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
	lines.forEach((line, l) => {
		for (let s = 0; s < line.length - 1; s++) {
			const a = line[s]!;
			const b = line[s + 1]!;
			const keys = new Set([binOf(a[0], a[1]), binOf(b[0], b[1])]);
			for (const key of keys) bins.set(key, [...(bins.get(key) ?? []), [l, s]]);
		}
	});
	const cross = (p: Position, q: Position, r: Position, s: Position) => {
		const d = (a: Position, b: Position, c: Position) =>
			(b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
		const d1 = d(r, s, p);
		const d2 = d(r, s, q);
		const d3 = d(p, q, r);
		const d4 = d(p, q, s);
		return d1 * d2 < 0 && d3 * d4 < 0;
	};
	for (const entries of bins.values()) {
		for (let m = 0; m < entries.length; m++) {
			for (let n = m + 1; n < entries.length; n++) {
				const [l1, s1] = entries[m]!;
				const [l2, s2] = entries[n]!;
				const line1 = lines[l1]!;
				const line2 = lines[l2]!;
				if (l1 === l2 && Math.abs(s1 - s2) <= 1) continue;
				if (
					l1 === l2 &&
					((s1 === 0 && s2 === line1.length - 2) || (s2 === 0 && s1 === line1.length - 2))
				)
					continue;
				if (cross(line1[s1]!, line1[s1 + 1]!, line2[s2]!, line2[s2 + 1]!))
					return `${l1}:${s1} x ${l2}:${s2}`;
			}
		}
	}
	return undefined;
}

describe('detailed region borders', () => {
	it('returns the stored outline at level 0', () => {
		const snapshot = snapshotForDetail(world);
		for (const { id, ring } of snapshot.regions.slice(0, 20)) {
			expect(detail.regionRing(id, 0)).toEqual(ring);
		}
	});

	it('gives neighbours exactly the same detailed border', () => {
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		let checked = 0;
		regions.forEachEdge((_e, _a, a, b) => {
			if (checked >= 15) return;
			const ringA = detail.regionRing(a, 6)!;
			const ringB = detail.regionRing(b, 6)!;
			const onB = new Set(ringB.map(([x, y]) => `${x},${y}`));
			const shared = ringA.filter(([x, y]) => onB.has(`${x},${y}`)).length;
			const stored = detail.regionRing(a, 0)!;
			const storedB = new Set(detail.regionRing(b, 0)!.map(([x, y]) => `${x},${y}`));
			const storedShared = stored.filter(([x, y]) => storedB.has(`${x},${y}`)).length;
			if (storedShared < 2) return;
			// The detailed border has many more points, and both rings hold all of them.
			expect(shared).toBeGreaterThan(storedShared * 4);
			checked += 1;
		});
		expect(checked).toBe(15);
	});

	it('never crosses, even at the deepest level with the wildest borders', async () => {
		const wild = createWorld({ seed: 'zoom-borders' });
		setStepParameter(wild, 'regions', 'curvature', 0.9);
		setStepParameter(wild, 'regions', 'borderNoise', 1);
		await runStale(wild);
		const wildDetail = createWorldDetail(snapshotForDetail(wild));
		const deepest = wildDetail.levelForZoom(18);
		// Whole outlines at a middle level...
		const ids = snapshotForDetail(wild).regions.map((r) => r.id);
		const middle = ids.map((id) => wildDetail.regionRing(id, 4)!);
		expect(anyCrossing(middle, 0.2)).toBeUndefined();
		// ...and the deepest level around a few junctions, where borders meet.
		const regions = wild.graphs.get(GRAPH_REGIONS)!;
		for (const id of ids.slice(0, 6)) {
			const [x, y] = wildDetail.regionRing(id, 0)![0]!;
			const near = { minX: x - 0.004, maxX: x + 0.004, minY: y - 0.004, maxY: y + 0.004 };
			const around = [id, ...regions.neighbors(id)].map((r) =>
				wildDetail
					.regionRing(r, deepest, near)!
					.filter(
						([px, py]) => px >= near.minX && px <= near.maxX && py >= near.minY && py <= near.maxY
					)
			);
			expect(anyCrossing(around, 0.0005), id).toBeUndefined();
		}
	}, 60_000);

	it('places a point in a detailed bulge in the region that bulges', () => {
		const regions = world.graphs.get(GRAPH_REGIONS)!;
		const level = 6;
		let found = 0;
		regions.forEachEdge((_e, _a, a, b) => {
			if (found) return;
			const ringA = detail.regionRing(a, level)!;
			const storedB = detail.regionRing(b, 0)!;
			// A detailed point of A's border lying inside B's stored outline...
			for (const [x, y] of ringA) {
				if (!pointInRing(storedB, x, y)) continue;
				// ...nudged a hair into A's side of its own detailed border.
				for (const [dx, dy] of [
					[1e-5, 0],
					[-1e-5, 0],
					[0, 1e-5],
					[0, -1e-5]
				]) {
					const px = x + dx!;
					const py = y + dy!;
					if (pointInRing(ringA, px, py) && pointInRing(storedB, px, py)) {
						expect(detail.regionAt(px, py, 0)).toBe(b);
						expect(detail.regionAt(px, py, level)).toBe(a);
						found += 1;
						return;
					}
				}
			}
		});
		expect(found).toBe(1);
	});
});

describe('river-guided valleys', () => {
	const bruteDistance = (rivers: { points: Position[] }[], x: number, y: number, turn = 0) => {
		const scale = Math.max(0.2, Math.cos((y * Math.PI) / 180));
		let best = Infinity;
		for (const { points } of rivers) {
			for (let i = 1; i < points.length; i++) {
				for (const shift of turn ? [-turn, 0, turn] : [0]) {
					const [ax, ay] = points[i - 1]!;
					let bx = points[i]![0];
					const by = points[i]![1];
					// A segment over the antimeridian is the short way round.
					if (turn && Math.abs(bx - ax) > turn / 2) bx -= Math.sign(bx - ax) * turn;
					const dx = (bx - ax) * scale;
					const dy = by - ay;
					const qx = (x + shift - ax) * scale;
					const qy = y - ay;
					const t = Math.max(0, Math.min(1, (qx * dx + qy * dy) / (dx * dx + dy * dy || 1)));
					best = Math.min(best, Math.hypot(qx - t * dx, qy - t * dy));
				}
			}
		}
		return best;
	};

	it('finds the nearest river line as a full search does, on a region and across the antimeridian', () => {
		const cell = 0.25;
		const wiggly = (x0: number, y0: number, n: number, step: number) =>
			Array.from(
				{ length: n },
				(_, i) => [x0 + i * step, y0 + Math.sin(i * 1.3) * 0.2] as Position
			);
		const region = { minX: -10, minY: -10, maxX: 10, maxY: 10 };
		const regionRivers = [
			{ points: wiggly(-9, -3, 60, 0.3), order: 3 },
			{ points: wiggly(-5, 4, 20, 0.2), order: 1 },
			{ points: wiggly(2, -8, 30, 0.25).map(([x, y]) => [y, x] as Position), order: 5 }
		];
		const planet = { minX: -180, minY: -85, maxX: 180, maxY: 85 };
		// A river running east across the antimeridian, and one in the far north.
		const crossing = wiggly(176, 10, 30, 0.3).map(
			([x, y]) => [x > 180 ? x - 360 : x, y] as Position
		);
		const planetRivers = [
			{ points: crossing, order: 4 },
			{ points: wiggly(-30, 78, 40, 0.4), order: 2 }
		];
		for (const [box, rivers, turn] of [
			[region, regionRivers, 0],
			[planet, planetRivers, 360]
		] as const) {
			const valleys = createValleys(rivers, box, cell);
			// The index's reach: one valley half-width at the highest order.
			const reach = valleys.halfWidth(Math.max(...rivers.map((r) => r.order)));
			let near = 0;
			for (let k = 0; k < 4000; k++) {
				const anchor =
					rivers[k % rivers.length]!.points[(k * 7) % rivers[k % rivers.length]!.points.length]!;
				let x = anchor[0] + (((k * 0.6180339) % 1) - 0.5) * 0.6;
				const y = anchor[1] + (((k * 0.4142135) % 1) - 0.5) * 0.6;
				if (turn) x = ((x + 540) % 360) - 180;
				const brute = bruteDistance(rivers, x, y, turn);
				if (brute > reach) continue;
				near++;
				expect(valleys.distance(x, y), `${x},${y}`).toBeCloseTo(brute, 9);
			}
			expect(near).toBeGreaterThan(500);
		}
	});

	const snap = () => snapshotForDetail(world);
	const across = (level: number) => {
		// Each reach of order 2+ on land: its middle, and the ground a valley's width to either side.
		const s = snap();
		const valleys = createValleys(s.rivers, s.extent, heightCell());
		const out: { river: number; left: number; right: number }[] = [];
		for (const { points, order } of s.rivers) {
			if (order < 2) continue;
			for (let i = 1; i < points.length; i += 3) {
				const [ax, ay] = points[i - 1]!;
				const [bx, by] = points[i]!;
				const mx = (ax + bx) / 2;
				const my = (ay + by) / 2;
				const length = Math.hypot(bx - ax, by - ay);
				if (length === 0 || detail.elevation(mx, my, 0) < 50) continue;
				const w = 1.2 * valleys.halfWidth(order);
				const nx = (-(by - ay) / length) * w;
				const ny = ((bx - ax) / length) * w;
				out.push({
					river: detail.elevation(mx, my, level),
					left: detail.elevation(mx + nx, my + ny, level),
					right: detail.elevation(mx - nx, my - ny, level)
				});
			}
		}
		return out;
	};

	it('runs rivers in valleys at close zoom', () => {
		for (const level of [4, 8]) {
			const samples = across(level);
			expect(samples.length).toBeGreaterThan(30);
			const inValley = samples.filter((s) => s.river < s.left && s.river < s.right).length;
			expect(inValley / samples.length, `level ${level}`).toBeGreaterThan(0.95);
		}
	});

	it('cuts valleys without drowning the ground, and not at the stored scale', () => {
		const s = snap();
		const plain = createWorldDetail({ ...s, rivers: [] });
		let carved = 0;
		let mountain = 0;
		for (const { points } of s.rivers) {
			for (let i = 0; i < points.length; i += 2) {
				for (const [dx, dy] of [
					[0, 0],
					[0.01, 0.005],
					[-0.02, 0.01]
				]) {
					const x = points[i]![0] + dx!;
					const y = points[i]![1] + dy!;
					expect(detail.elevation(x, y, 0)).toBe(plain.elevation(x, y, 0));
					const level = 8;
					if (!detail.isLand(x, y, level)) continue;
					const value = detail.elevation(x, y, level);
					expect(value).toBeGreaterThanOrEqual(1);
					// Inside the skeleton's domain, its valleys replace these.
					if (sampleBicubic(s.skeleton!.share, x, y) > 0) {
						mountain++;
						continue;
					}
					const base = sampleBicubic(s.height!, x, y);
					const free = plain.elevation(x, y, level);
					if (free < 2) continue;
					// The uncarved height: the same fine relief, calmed on the valley
					// floor, by 70% at most.
					const uncarved = Math.min(free, base + (free - base) * 0.3);
					expect(value).toBeGreaterThanOrEqual(Math.max(1, 0.3 * uncarved) - 1e-6);
					if (value < uncarved - 1) carved++;
				}
			}
		}
		expect(carved).toBeGreaterThan(100);
		expect(mountain).toBeGreaterThan(20);
	});

	it('answers the same from a view gathered for an area, inside it and out', () => {
		const s = snap();
		const reach = s.rivers.find((r) => r.order >= 3)!;
		const [cx, cy] = reach.points[Math.floor(reach.points.length / 2)]!;
		const box = { minX: cx - 0.05, maxX: cx + 0.05, minY: cy - 0.05, maxY: cy + 0.05 };
		const area = detail.within(box);
		let carvedInside = 0;
		for (let k = 0; k < 2000; k++) {
			const x = cx + (((k * 0.6180339) % 1) - 0.5) * 0.3;
			const y = cy + (((k * 0.4142135) % 1) - 0.5) * 0.3;
			for (const level of [3, 8]) {
				expect(area.elevation(x, y, level)).toBe(detail.elevation(x, y, level));
				expect(area.elevation(x, y, level, level - 2)).toBe(
					detail.elevation(x, y, level, level - 2)
				);
			}
			if (Math.abs(x - cx) < 0.05 && Math.abs(y - cy) < 0.05) carvedInside++;
		}
		expect(carvedInside).toBeGreaterThan(100);
	});

	it('takes generalised relief at a coarser level, still on the detailed coast', () => {
		const { extent } = world.metadata;
		for (const level of [4, 9]) {
			for (let k = 0; k < 3000; k++) {
				const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
				const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
				const e = detail.elevation(x, y, level, level - 2);
				if (detail.isLand(x, y, level)) expect(e).toBeGreaterThanOrEqual(1);
				else expect(e).toBeLessThan(0);
			}
		}
	});
});

describe('determinism', () => {
	it('gives the same answers from independent details, and saves nothing', () => {
		// The export time aside, which differs between any two exports.
		const saved = () =>
			new JsonWorldSerializer().stringify(world).replace(/"exportedAt": "[^"]*"/, '');
		const before = saved();
		// As the tile worker receives it: a structured clone.
		const snap = snapshotForDetail(world);
		const other = createWorldDetail(structuredClone(snap));
		const { extent } = world.metadata;
		let mountains = 0;
		for (let k = 0; k < 500; k++) {
			const x = extent.minX + ((k * 0.7548776) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.5698402) % 1) * (extent.maxY - extent.minY);
			if (sampleBicubic(snap.skeleton!.share, x, y) > 0.9) mountains++;
			for (const level of [0, 3, 10]) {
				expect(other.potential(x, y, level)).toBe(detail.potential(x, y, level));
				expect(other.elevation(x, y, level)).toBe(detail.elevation(x, y, level));
			}
		}
		expect(mountains).toBeGreaterThan(10);
		expect(saved()).toBe(before);
	});
});

describe('glacial troughs', () => {
	// A straight river of order 3 running north along x = 0, on a region.
	const box = { minX: -10, minY: -10, maxX: 10, maxY: 10 };
	const cell = 0.25;
	const rivers = [
		{
			points: Array.from({ length: 21 }, (_, k) => [0, -5 + k * 0.5] as Position),
			order: 3
		}
	];
	const profile = (glacial?: (x: number, y: number) => number) => {
		const valleys = createValleys(rivers, box, cell, glacial);
		const sample: ValleySample = { carve: 0, near: 1 };
		return (x: number) => valleys.at(x, 0.1, 1000, sample).carve;
	};
	const edgeOf = (carve: (x: number) => number) => {
		let x = 0;
		while (carve(x) > 0) x += 0.0005;
		return x;
	};

	it('makes a glaciated valley a trough: wider, with a broad flat floor', () => {
		const river = profile();
		const trough = profile(() => 1);
		const riverEdge = edgeOf(river);
		const troughEdge = edgeOf(trough);
		expect(troughEdge).toBeGreaterThanOrEqual(1.5 * riverEdge);
		const depth = trough(0);
		expect(depth).toBeGreaterThan(0);
		// A third of the way out, the ground has barely risen.
		expect(depth - trough(troughEdge / 3)).toBeLessThanOrEqual(0.15 * depth);
		// The river valley, by contrast, is already well up its sides there.
		expect(river(0) - river(riverEdge / 3)).toBeGreaterThan(0.15 * river(0));
	});

	it('shifts smoothly from river valley to trough, and changes nothing without glaciers', () => {
		const river = profile();
		const none = profile(() => 0);
		for (let x = 0; x < 0.5; x += 0.003) expect(none(x)).toBe(river(x));
		const half = profile(() => 0.5);
		const full = profile(() => 1);
		expect(edgeOf(half)).toBeGreaterThan(edgeOf(river));
		expect(edgeOf(half)).toBeLessThan(edgeOf(full));
	});

	it('carves troughs in a glaciated world, and only river valleys far below the snowline', async () => {
		// A world whose ranges rise above the snowline, far enough north that
		// rivers, which keep to the valley floors, still reach towards it.
		const ranged = createWorld({
			seed: 'zoom-detail-range',
			extent: { minX: -30, minY: 35, maxX: 30, maxY: 75 }
		});
		await runStale(ranged);
		const snap = snapshotForDetail(ranged);
		const glaciated = createWorldDetail({ ...snap, glaciation: 1 });
		const plain = createWorldDetail({ ...snap, glaciation: 0 });
		const { extent } = ranged.metadata;
		let differ = 0;
		let checked = 0;
		// Below the level finer tributaries show from: this samples the whole
		// world, and would grow them all.
		const level = 5;
		for (let k = 0; k < 3000; k++) {
			const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
			const a = glaciated.elevation(x, y, level);
			const b = plain.elevation(x, y, level);
			// Far below any glacier, valleys are the rivers'.
			if (sampleBicubic(snap.height!, x, y) < latitudeSnowline(y) - 2000) {
				expect(a).toBe(b);
				checked++;
			}
		}
		// Beside the stored rivers whose floor nears the snowline, troughs widen the valleys.
		for (const { points } of snap.rivers) {
			for (const [x, y] of points) {
				if (sampleBicubic(snap.height!, x, y) < latitudeSnowline(y) - 1000) continue;
				for (const dx of [-0.08, -0.04, 0.04, 0.08]) {
					if (glaciated.elevation(x + dx, y, level) !== plain.elevation(x + dx, y, level)) {
						differ++;
					}
				}
			}
		}
		expect(checked).toBeGreaterThan(500);
		expect(differ).toBeGreaterThan(10);
	});
});

/** A world's skeleton, prepared as detail prepares it. */
function preparedOf(w: World): PreparedSkeleton {
	const skeleton = snapshotForDetail(w).skeleton!;
	return prepareSkeleton(skeleton.curves, {
		extent: w.metadata.extent,
		seed: skeleton.seed,
		variation: skeleton.variation,
		terrain: (x, y, out) => {
			const target = sampleBicubic(skeleton.target, x, y);
			out[0] = target;
			out[1] = Math.max(0, Math.min(target, sampleBicubic(skeleton.base, x, y)));
		}
	});
}

/**
 * How calm the skeleton's valley floors are at a level: the root-mean-square
 * of the ground's roughness - its height over the mean of four points 200 m
 * away, times as far as the skeleton is coarser - on the floors of valleys
 * wider than that, over that on the ridge crests, all where the skeleton
 * shapes the ground wholly.
 */
function measureValleyCalm(
	w: World,
	level: number
): { valleys: number; ridges: number; ratio: number } {
	const snap = snapshotForDetail(w);
	const d = createWorldDetail({ ...snap, rivers: [] });
	const prepared = preparedOf(w);
	const share = snap.skeleton!.share;
	// 200 m, wider where the skeleton is coarser and its ridges broader.
	const stencilKm = 0.2 * (prepared.labKm / LAB_KM);
	const h = stencilKm / 111.32;
	const pick = (lines: PreparedSkeleton['valleys'], stride: number, floors: boolean) => {
		const out: Position[] = [];
		for (let j = 0; j < lines.x.length && out.length < 400; j += stride) {
			const x = lines.x[j]!;
			const y = lines.y[j]!;
			if (sampleBicubic(share, x, y) < 0.95) continue;
			// Floors whose half-width holds the stencil three times over.
			if (floors && lines.floor![j]! < 3 * stencilKm) continue;
			out.push([x, y]);
		}
		return out;
	};
	const rms = (points: Position[]) => {
		let sum = 0;
		for (const [x, y] of points) {
			const kx = Math.cos((y * Math.PI) / 180);
			const around =
				(d.elevation(x + h / kx, y, level) +
					d.elevation(x - h / kx, y, level) +
					d.elevation(x, y + h, level) +
					d.elevation(x, y - h, level)) /
				4;
			sum += (d.elevation(x, y, level) - around) ** 2;
		}
		return Math.sqrt(sum / points.length);
	};
	const floors = pick(prepared.valleys, 2, true);
	const crests = pick(prepared.ridges, 53, false);
	expect(floors.length).toBeGreaterThan(100);
	expect(crests.length).toBeGreaterThan(100);
	const valleys = rms(floors);
	const ridges = rms(crests);
	return { valleys, ridges, ratio: valleys / ridges };
}

describe('calm stored valleys', () => {
	let planet: World;
	let ranged: World;
	let plainRegion: World;
	const plains = JSON.parse(
		readFileSync(join(__dirname, 'fixtures', 'plainsDetail.json'), 'utf8')
	) as Record<string, { points: [number, number][]; levels: number[][] }>;

	beforeAll(async () => {
		// A region with high ranges, and a planet, as they were before the
		// Poisson-disc sampler: the fixture below was recorded on those.
		ranged = createWorld({ seed: 'zoom-detail-range' });
		setStepParameter(ranged, 'controlPoints', 'sampler', 'dart');
		await runStale(ranged);
		// The plains fixture (scripts/record-plains-detail.ts) was recorded
		// without intra-plate heights, which raise some of its plains, and
		// without arc volcanoes or coastal islands, which change the sea floor
		// its coastal plains are read with: they are turned off so the test
		// still compares the detail alone.
		plainRegion = createWorld({ seed: 'zoom-detail' });
		planet = createWorld({
			seed: 'erosion-noise-planet',
			extent: WORLD_PRESETS.find((p) => p.id === 'planet')!.extent
		});
		for (const w of [plainRegion, planet]) {
			setStepParameter(w, 'controlPoints', 'sampler', 'dart');
			setStepParameter(w, 'height', 'hotspotRelief', 0);
			setStepParameter(w, 'height', 'ancientRelief', 0);
			setStepParameter(w, 'height', 'arcVolcanoes', 0);
			setStepParameter(w, 'height', 'coastalIslands', 0);
			setStepParameter(w, 'landMask', 'continentalIslands', 0);
			// Nor with land sunk near closed edges, which moves the coasts there.
			setStepParameter(w, 'height', 'islandsOffEdges', false);
			// Nor with a planet's regions built on the sphere, which moves its plates.
			setStepParameter(w, 'regions', 'diagram', 'mercator');
			// Nor with the climate that keeps its water, the relief it shapes, or
			// the sediment laid on it, which have other rivers and other ground.
			setStepParameter(w, 'height', 'deposition', 0);
			setStepParameter(w, 'climate', 'conserveMoisture', false);
			setStepParameter(w, 'climate', 'evaporationModel', 'mean');
			setStepParameter(w, 'skeleton', 'snowline', 'latitude');
			setStepParameter(w, 'skeleton', 'rainErosion', 0);
			// Nor with water spreading over open ground, which moves the springs.
			setStepParameter(w, 'flow', 'diffuseFlow', 0);
			await runStale(w);
		}
	}, 120_000);

	it('leaves plains exactly as they were, away from rivers and lakes', () => {
		for (const [name, w] of [
			['region', plainRegion],
			['planet', planet]
		] as const) {
			const snap = snapshotForDetail(w);
			const d = createWorldDetail(snap);
			const { points, levels } = plains[name]!;
			// Off the skeleton's domain and its edge: the plains' own detail.
			const water = waterNear(snap);
			const off = points.filter(([x, y]) => sampleBicubic(snap.skeleton!.share, x, y) === 0);
			expect(off.length, name).toBeGreaterThan(0.8 * points.length);
			for (let level = 1; level <= 9; level++) {
				let checked = 0;
				points.forEach(([x, y], k) => {
					if (sampleBicubic(snap.skeleton!.share, x, y) > 0 || water(x, y)) return;
					checked++;
					expect(d.elevation(x, y, level), `${name} level ${level}`).toBe(levels[level - 1]![k]);
				});
				expect(checked, name).toBeGreaterThan(0.3 * points.length);
			}
		}
	});

	it('finds stored valleys between crests, and calms their relief, not the plains', () => {
		// A narrow range across a lowland: crests at columns 4 and 8, a valley at 6.
		const profile = [0, 0, 0, 1500, 3000, 2400, 1800, 2400, 3000, 1500];
		const width = 20;
		const height = 12;
		const data = new Float32Array(width * height);
		for (let r = 0; r < height; r++) {
			for (let c = 0; c < width; c++) data[r * width + c] = profile[c] ?? 0;
		}
		const field: DetailField = {
			grid: {
				kind: 'lonlat',
				width,
				height,
				extent: { minX: 0, minY: 0, maxX: width / 4, maxY: height / 4 }
			},
			data
		};
		const { around, reach, mountain } = reliefFields(field);
		const row = 6 * width;
		const valleyAt = (c: number) =>
			storedValley(data[row + c]!, around.data[row + c]!, reach.data[row + c]!);
		expect(valleyAt(6)).toBeGreaterThan(0.9);
		expect(valleyAt(4)).toBe(0);
		expect(valleyAt(8)).toBe(0);
		// The valley floor stands well above the lowland, so it is a mountain,
		// and keeps a third of its fine relief; the crests keep all of theirs.
		expect(mountain.data[row + 6]).toBe(1);
		expect(valleyCalm(valleyAt(6), 1)).toBeLessThan(0.4);
		expect(valleyCalm(valleyAt(4), 1)).toBe(1);
		// Plains keep all of theirs, valley or not.
		expect(valleyCalm(1, 0)).toBe(1);
	});

	it('keeps skeleton valley floors at most half as rough as ridges at zoom 9', () => {
		const ratios = (
			[
				['region', ranged],
				['planet', planet]
			] as const
		).map(([name, w]) => {
			const level = createWorldDetail(snapshotForDetail(w)).levelForZoom(9);
			const { valleys, ridges, ratio } = measureValleyCalm(w, level);
			console.log(
				`${name}, level ${level}: valleys ${valleys.toFixed(0)} m, ridges ${ridges.toFixed(0)} m, ratio ${ratio.toFixed(2)}`
			);
			return ratio;
		});
		for (const ratio of ratios) expect(ratio).toBeLessThanOrEqual(0.5);
	}, 120_000);
});

describe('mountains from the relief skeleton', () => {
	it('is the stored elevation at level 0 and the skeleton’s own from level 3, cut by tributaries', () => {
		const snap = snapshotForDetail(world);
		const skeleton = snap.skeleton!;
		const prepared = preparedOf(world);
		const { extent } = world.metadata;
		let whole = 0;
		let cut = 0;
		for (let k = 0; k < 4000; k++) {
			const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
			// No skeleton elevation at the stored scale.
			const stored = sampleBicubic(snap.height!, x, y);
			const coast = (value: number) =>
				detail.isLand(x, y, 0) ? Math.max(value, 1) : Math.min(value, -1);
			expect(detail.elevation(x, y, 0)).toBe(coast(stored));
			if (sampleBicubic(skeleton.share, x, y) < 1 - 1e-9) continue;
			const target = sampleBicubic(skeleton.target, x, y);
			const base = Math.max(0, Math.min(target, sampleBicubic(skeleton.base, x, y)));
			for (const level of [3, detail.tributaryLevel - 1, detail.tributaryLevel + 1, 9]) {
				if (!detail.isLand(x, y, level)) continue;
				// With the high ground's finer octaves from the erosion level on.
				const fine = Math.max(0, level - detail.erosionLevel + 2);
				const e = Math.max(
					Math.min(1, target),
					skeletonElevation(prepared, x, y, target, base, undefined, fine)
				);
				const at = detail.elevation(x, y, level);
				if (level < detail.tributaryLevel) {
					expect(at).toBeCloseTo(Math.max(e, 1), 3);
				} else {
					// Finer tributaries only cut into it.
					expect(at).toBeLessThanOrEqual(Math.max(e, 1) + 1e-6);
					if (at < Math.max(e, 1) - 1) cut++;
				}
			}
			whole++;
		}
		expect(whole).toBeGreaterThan(50);
		expect(cut).toBeGreaterThan(10);
	});

	it('leaves the ground off the skeleton exactly as it is without one', () => {
		const snap = snapshotForDetail(world);
		const without = createWorldDetail({ ...snap, skeleton: undefined });
		const { extent } = world.metadata;
		// Rivers keep to the channels of the skeleton's valleys a little way
		// outside it too, and the ground beside them follows.
		const water = waterNear(snap);
		let off = 0;
		for (let k = 0; k < 4000; k++) {
			const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
			if (sampleBicubic(snap.skeleton!.share, x, y) > 0 || water(x, y)) continue;
			for (const level of [1, 4, 9]) {
				expect(detail.elevation(x, y, level)).toBe(without.elevation(x, y, level));
			}
			off++;
		}
		expect(off).toBeGreaterThan(1000);
	});

	/**
	 * Cross-sections of order-2 valleys, every `stride` samples, within
	 * `near` if given: at each level, how many have their lowest ground on
	 * the floor, within 5% of the local relief of the bed.
	 */
	const sameValleys = (
		d: WorldDetail,
		stride: number,
		near?: { x: number; y: number; km: number }
	): Map<number, { pass: number; total: number }> => {
		const share = snapshotForDetail(world).skeleton!.share;
		const prepared = preparedOf(world);
		const lines = prepared.valleys;
		const results = new Map<number, { pass: number; total: number }>();
		for (let c = 0; c < lines.count; c++) {
			if (prepared.valleyOrder[c]! < 2) continue;
			const first = lines.curveFirst[c]!;
			const last = lines.curveFirst[c + 1]! - 1;
			for (let j = first + 1; j < last; j += stride) {
				// Clear of the valley's mouth and head, where others join it.
				if (lines.head![j]! < 0.15 || lines.head![j]! > 0.85) continue;
				const x = lines.x[j]!;
				const y = lines.y[j]!;
				if (sampleBicubic(share, x, y) < 1 - 1e-9) continue;
				const kx = 111.32 * Math.cos((y * Math.PI) / 180);
				if (near && Math.hypot((x - near.x) * kx, (y - near.y) * 111.32) > near.km) continue;
				const tx = (lines.x[j + 1]! - lines.x[j - 1]!) * kx;
				const ty = (lines.y[j + 1]! - lines.y[j - 1]!) * 111.32;
				const length = Math.hypot(tx, ty) || 1;
				const floor = lines.floor![j]!;
				const wall = lines.wall![j]!;
				for (const level of [3, 6, 9]) {
					// The lowest ground between the lower halves of its walls, and
					// the local relief from wall top to wall top. Further out, a
					// neighbouring valley may lie lower.
					let lowest = Infinity;
					let lowestAt = 0;
					let highest = -Infinity;
					for (let k = -80; k <= 80; k++) {
						const s = (k / 80) * (floor + wall);
						const px = x + ((-ty / length) * s) / kx;
						const py = y + ((tx / length) * s) / 111.32;
						const e = d.elevation(px, py, level);
						if (Math.abs(s) <= floor + 0.5 * wall && e < lowest) {
							lowest = e;
							lowestAt = s;
						}
						highest = Math.max(highest, e);
					}
					const bed = lines.z[j]!;
					const r = results.get(level) ?? { pass: 0, total: 0 };
					r.total++;
					if (
						Math.abs(lowestAt) <= floor &&
						Math.abs(lowest - bed) <= 0.05 * Math.max(1, highest - lowest)
					) {
						r.pass++;
					}
					results.set(level, r);
				}
			}
		}
		return results;
	};

	/**
	 * The same valleys at every level; a few cross-sections reach a
	 * neighbouring valley lying lower within half the walls, and finer
	 * tributaries joining on the floor may move the lowest point.
	 */
	const expectSameValleys = (
		results: Map<number, { pass: number; total: number }>,
		least: number
	) => {
		const passes = [...results.values()].map((r) => r.pass);
		for (const [level, { pass, total }] of results) {
			console.log(`level ${level}: ${pass} of ${total} cross-sections`);
			expect(total).toBeGreaterThan(least);
			expect(pass / total, `level ${level}`).toBeGreaterThan(0.9);
		}
		const total = results.get(3)!.total;
		expect(Math.max(...passes) - Math.min(...passes)).toBeLessThanOrEqual(
			Math.max(1, 0.02 * total)
		);
	};

	it('shows the same valleys at every scale', () => {
		expectSameValleys(sameValleys(detail, 41), 40);
	}, 120_000);

	it('shows the same valleys at every scale with finishing erosion, round the summit', () => {
		// Erosion builds its blocks where it is first asked: round one place.
		const eroded = createWorldDetail(fullSnapshot(world));
		expectSameValleys(sameValleys(eroded, 5, { ...summitOf(world), km: 30 }), 15);
	});

	it('makes glaciated valleys troughs', () => {
		// A straight valley of order 3 running north, with and without ice:
		// close zoom shows the skeleton's elevation from level 3.
		const curves = (ice: number, area: number): SkeletonCurves => {
			const n = 21;
			const valleys = {
				offsets: Int32Array.from([0, n]),
				x: new Float64Array(n),
				y: new Float64Array(n),
				z: new Float32Array(n),
				salt: Int32Array.from([12345]),
				area: new Float32Array(n),
				glacial: new Float32Array(n),
				order: Int32Array.from([3])
			};
			for (let k = 0; k < n; k++) {
				valleys.y[k] = 40 + k * 0.05;
				valleys.z[k] = 1000 + 40 * k;
				valleys.area[k] = area * (1 - (0.5 * k) / n);
				valleys.glacial[k] = ice;
			}
			const none = {
				offsets: Int32Array.from([0]),
				x: new Float64Array(0),
				y: new Float64Array(0),
				z: new Float32Array(0),
				salt: new Int32Array(0)
			};
			return { spacingKm: 4.5, valleys, ridges: none };
		};
		const extent = { minX: -5, minY: 35, maxX: 5, maxY: 45 };
		for (const area of [500, 2000]) {
			// Averaged over cross-sections all along the valley: each meets its
			// spurs and gullies at a different place.
			const [river, trough] = [0, 1].map((ice) => {
				const prepared = prepareSkeleton(curves(ice, area), {
					extent,
					seed: 'trough',
					variation: 0
				});
				const lines = prepared.valleys;
				let half = 0;
				let third = 0;
				let edge = 0;
				let sections = 0;
				for (let y = 40.2; y <= 40.8; y += 0.02) {
					const kx = 111.32 * Math.cos((y * Math.PI) / 180);
					const profile = Array.from({ length: 301 }, (_, i) =>
						skeletonElevation(prepared, (i * 0.05) / kx, y, 4000, 500)
					);
					// The valley's edge, where its walls end, from the sample abreast.
					let j = 0;
					for (let i = 1; i < lines.x.length; i++) {
						if (Math.abs(lines.y[i]! - y) < Math.abs(lines.y[j]! - y)) j = i;
					}
					const end = Math.round((lines.floor![j]! + lines.wall![j]!) / 0.05);
					const bed = profile[0]!;
					const rise = profile[end]! - bed;
					// Its width: where its side has risen half way.
					half += profile.findIndex((v) => v - bed >= 0.5 * rise) * 0.05;
					third += profile[Math.round(end / 3)]! - bed;
					edge += rise;
					sections++;
				}
				return { half: half / sections, third: third / edge };
			});
			expect(trough!.half, `area ${area}`).toBeGreaterThanOrEqual(1.5 * river!.half);
			expect(trough!.third, `area ${area}`).toBeLessThanOrEqual(0.15);
			expect(river!.third, `area ${area}`).toBeGreaterThan(0.15);
		}
	});
});

describe('finer tributaries', () => {
	/** Distance in km between two points. */
	const km = (ax: number, ay: number, bx: number, by: number) =>
		Math.hypot(
			(ax - bx) * 111.32 * Math.cos((((ay + by) / 2) * Math.PI) / 180),
			(ay - by) * 111.32
		);
	/** The nearest point of a polyline's samples `first` to `last`: segment, place and distance. */
	const nearestOn = (
		xs: ArrayLike<number>,
		ys: ArrayLike<number>,
		first: number,
		last: number,
		x: number,
		y: number
	) => {
		const kx = 111.32 * Math.cos((y * Math.PI) / 180);
		let best = { j: first, t: 0, d: Infinity };
		for (let j = first; j < last; j++) {
			const ax = (xs[j]! - x) * kx;
			const ay = (ys[j]! - y) * 111.32;
			const sx = (xs[j + 1]! - xs[j]!) * kx;
			const sy = (ys[j + 1]! - ys[j]!) * 111.32;
			const length2 = sx * sx + sy * sy;
			const t = Math.min(1, Math.max(0, length2 > 0 ? -(ax * sx + ay * sy) / length2 : 0));
			const d = Math.hypot(ax + t * sx, ay + t * sy);
			if (d < best.d) best = { j, t, d };
		}
		return best;
	};

	it('shows each generation from where the valleys before it lie 40 pixels apart', () => {
		const spacings = detail.tributarySpacings();
		const levels = detail.tributaryLevels();
		expect(levels.length).toBe(spacings.length - 1);
		expect(levels.length).toBeGreaterThan(2);
		// A stored cell spans 8 pixels at level 1, twice as many each level on.
		const apart = (l: number, spacing: number) =>
			(spacing / (heightCell() * 111.32)) * 8 * 2 ** (l - 1);
		for (let g = 0; g < levels.length; g++) {
			expect(apart(levels[g]!, spacings[g]!)).toBeGreaterThanOrEqual(40);
			expect(apart(levels[g]! - 1, spacings[g]!)).toBeLessThan(40);
		}
		// Until the next would bring the valleys closer than 0.4 km.
		expect(spacings[spacings.length - 1]!).toBeGreaterThanOrEqual(0.4);
		const prepared = preparedOf(world);
		const generations = new Set<number>();
		for (
			let s = 0;
			s < prepared.valleys.spans.count && generations.size < levels.length;
			s += 211
		) {
			for (const g of tributariesOf(prepared, s, levels.length).generation) generations.add(g);
		}
		expect([...generations].sort((a, b) => a - b)).toEqual(levels.map((_, g) => g + 1));
	});

	it('joins each to its parent, at its bed, raises its bed upstream and stops short of the ridge', () => {
		// The skeleton's own ground, without the sediment that fills some valleys.
		const bare = createWorldDetail({ ...snapshotForDetail(world), sediment: undefined });
		const prepared = preparedOf(world);
		const share = snapshotForDetail(world).skeleton!.share;
		const lines = prepared.valleys;
		const ridges = prepared.ridges;
		const level = detail.tributaryLevel + 2;
		const depth = detail.tributaryLevels().length;
		let first = 0;
		let deeper = 0;
		const seen = new Set<number>();
		let followed = 0;
		let rising = 0;
		for (let s = 0; s < lines.spans.count && first < 200; s += 37) {
			const c = lines.spans.curve[s]!;
			// Every generation, on a few spans: grown that deep, a span holds hundreds.
			const set = tributariesOf(prepared, s, first < 40 ? depth : 2);
			for (let q = 0; q < set.count; q++) {
				const from = set.curveFirst[q]!;
				const to = set.curveFirst[q + 1]! - 1;
				const mx = set.x[from]!;
				const my = set.y[from]!;
				// Its mouth: on its parent, at the parent's bed there.
				let parentWall: number;
				if (set.generation[q] === 1) {
					const at = nearestOn(
						lines.x,
						lines.y,
						lines.curveFirst[c]!,
						lines.curveFirst[c + 1]! - 1,
						mx,
						my
					);
					expect(at.d).toBeLessThan(1e-6);
					const bed = lines.z[at.j]! + (lines.z[at.j + 1]! - lines.z[at.j]!) * at.t;
					expect(set.z[from]).toBeCloseTo(bed, 2);
					parentWall = lines.wall![at.j]! + (lines.wall![at.j + 1]! - lines.wall![at.j]!) * at.t;
					first++;
				} else {
					// On its parent, of the generation before.
					const p = set.parent[q]!;
					expect(set.generation[p]).toBe(set.generation[q]! - 1);
					const at = nearestOn(
						set.x,
						set.y,
						set.curveFirst[p]!,
						set.curveFirst[p + 1]! - 1,
						mx,
						my
					);
					expect(at.d).toBeLessThan(1e-6);
					expect(set.z[from]).toBeCloseTo(
						set.z[at.j]! + (set.z[at.j + 1]! - set.z[at.j]!) * at.t,
						2
					);
					parentWall = set.wall[at.j]!;
					deeper++;
				}
				seen.add(set.generation[q]!);
				// Its bed rises upstream.
				for (let k = from + 1; k <= to; k++)
					expect(set.z[k]!).toBeGreaterThanOrEqual(set.z[k - 1]!);
				expect(set.z[to]!).toBeGreaterThan(set.z[from]!);
				// Its head stops short of the ridge above: 0.15 of the parent's
				// wall, where the ridge is near enough to steer it.
				if (set.generation[q] === 1) {
					let ridge = Infinity;
					for (let r = 0; r + 1 < ridges.curveFirst.length; r++) {
						const a = ridges.curveFirst[r]!;
						const b = ridges.curveFirst[r + 1]! - 1;
						if (b > a)
							ridge = Math.min(
								ridge,
								nearestOn(ridges.x, ridges.y, a, b, set.x[to]!, set.y[to]!).d
							);
					}
					if (ridge < 0.27 * prepared.labKm) expect(ridge).toBeGreaterThan(0.15 * parentWall);
				}
				// Followed down at a level where it shows, the ground along it
				// falls to its mouth, on its parent's floor at its bed.
				if (
					set.generation[q] === 1 &&
					sampleBicubic(share, mx, my) >= 1 &&
					detail.isLand(mx, my, level)
				) {
					const along = (u: number) => {
						const k = from + Math.round(u * (to - from));
						return bare.elevation(set.x[k]!, set.y[k]!, level);
					};
					expect(Math.abs(along(0) - set.z[from]!)).toBeLessThan(70);
					// Where its axis meets a lower neighbouring valley, that one wins.
					if (along(0.9) > along(0)) rising++;
					followed++;
				}
				expect(km(mx, my, set.x[to]!, set.y[to]!)).toBeGreaterThan(0);
			}
		}
		expect(first).toBeGreaterThan(100);
		expect(deeper).toBeGreaterThan(100);
		expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: depth }, (_, g) => g + 1));
		expect(followed).toBeGreaterThan(20);
		expect(rising / followed).toBeGreaterThan(0.9);
	});

	it('grows the same tributaries whichever tile asks first', () => {
		const snap = snapshotForDetail(world);
		const a = preparedOf(world);
		const b = preparedOf(world);
		const spans: number[] = [];
		for (let s = 0; s < a.valleys.spans.count; s += 97) spans.push(s);
		for (const s of spans) tributariesOf(a, s);
		for (const s of [...spans].reverse()) tributariesOf(b, s);
		for (const s of spans) expect(tributariesOf(b, s)).toEqual(tributariesOf(a, s));

		// Two overlapping tiles' worth of ground, on two threads' details
		// asked in different orders, agree where they overlap.
		const prepared = preparedOf(world);
		let cx = 0;
		let cy = 0;
		let most = -1;
		for (let s = 0; s < prepared.valleys.spans.count; s += 13) {
			const n = tributariesOf(prepared, s).count;
			const j = prepared.valleys.spans.first[s]!;
			const x = prepared.valleys.x[j]!;
			const y = prepared.valleys.y[j]!;
			if (n > most && sampleBicubic(snap.skeleton!.share, x, y) >= 1) {
				most = n;
				cx = x;
				cy = y;
			}
		}
		const level = detail.tributaryLevel + 2;
		const size = 0.1;
		const one = createWorldDetail(structuredClone(snap)).within({
			minX: cx - size,
			maxX: cx + size / 2,
			minY: cy - size,
			maxY: cy + size / 2
		});
		const other = createWorldDetail(structuredClone(snap)).within({
			minX: cx - size / 2,
			maxX: cx + size,
			minY: cy - size / 2,
			maxY: cy + size
		});
		const grid = (d: WorldDetail, reverse: boolean) => {
			const out = new Map<string, number>();
			for (let i = 0; i <= 30; i++) {
				for (let j = 0; j <= 30; j++) {
					const u = reverse ? 30 - i : i;
					const v = reverse ? 30 - j : j;
					const x = cx - size / 2 + (u / 30) * size;
					const y = cy - size / 2 + (v / 30) * size;
					out.set(`${u},${v}`, d.elevation(x, y, level));
				}
			}
			return out;
		};
		const fromOne = grid(one, false);
		const fromOther = grid(other, true);
		let differs = 0;
		for (const [key, value] of fromOne) {
			expect(fromOther.get(key)).toBe(value);
			if (value !== detail.elevation(0, 0, 0)) differs++;
		}
		expect(differs).toBeGreaterThan(0);
	});
});
