import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	FIELD_HEIGHT,
	FIELD_LAND_MASK,
	GRAPH_REGIONS,
	GRAPH_RIVERS
} from '../../src/lib/world/model/types.js';
import { createValleys } from '../../src/lib/world/detail/valleys.js';
import type { ValleySample } from '../../src/lib/world/detail/valleys.js';
import type { World } from '../../src/lib/world/model/types.js';
import { pointInRing } from '../../src/lib/world/geometry/geometry.js';
import type { Position } from '../../src/lib/world/geometry/geometry.js';
import { worldSerializer } from '../../src/lib/world/serialization/serializer.js';
import {
	createWorldDetail,
	sampleBicubic,
	sampleBilinear,
	sampleBSpline,
	snapshotForDetail
} from '../../src/lib/world/detail/index.js';
import type { DetailField } from '../../src/lib/world/detail/index.js';
import { createSurfaceNoise } from '../../src/lib/world/generation/surfaceNoise.js';
import { rngFromString } from '../../src/lib/world/generation/rng.js';
import type { Bounds, WorldDetail } from '../../src/lib/world/detail/index.js';
import { traceLines } from '../../src/lib/world/generation/vector/contour.js';

let world: World;
let detail: WorldDetail;

beforeAll(async () => {
	world = createWorld({ seed: 'zoom-detail' });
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

/** The fine-relief bound: a quarter of the elevation range around each cell, plus 20 m. */
function amplitudeOf(field: DetailField): DetailField {
	const { width, height, data } = field;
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

describe('detail model foundations', () => {
	it('snapshots plain data, and keeps the detail model free of the UI', () => {
		const snapshot = snapshotForDetail(world);
		const copy = structuredClone(snapshot);
		expect(copy.regions.length).toBe(snapshot.regions.length);
		expect(copy.rivers.length).toBe(snapshot.rivers.length);
		let reaches = 0;
		world.graphs.get(GRAPH_RIVERS)!.forEachEdge((_e, a) => {
			if (!a.distributary) reaches++;
		});
		expect(snapshot.rivers.length).toBe(reaches);
		expect(reaches).toBeGreaterThan(10);
		expect(copy.height!.data.length).toBe(snapshot.height!.data.length);
		const dir = join(process.cwd(), 'src/lib/world/detail');
		for (const file of readdirSync(dir)) {
			const text = readFileSync(join(dir, file), 'utf8');
			expect(text, file).not.toMatch(/maplibre-gl|svelte/);
		}
	});

	it('samples bicubically through every stored value, continuously', () => {
		const field = snapshotForDetail(world).height!;
		for (const { i, x, y } of centres(field)) {
			expect(sampleBicubic(field, x, y)).toBeCloseTo(field.data[i]!, 3);
		}
		const cellX = (field.extent.maxX - field.extent.minX) / field.width;
		const x = field.extent.minX + 10 * cellX;
		const y = (field.extent.minY + field.extent.maxY) / 2;
		const left = sampleBicubic(field, x - 1e-7, y);
		const right = sampleBicubic(field, x + 1e-7, y);
		expect(Math.abs(left - right)).toBeLessThan(1e-2);
	});

	it('samples a helper field by B-spline: within its range, its slope unbroken at cell lines', () => {
		const width = 12;
		const height = 9;
		const data = new Float32Array(width * height).map((_, i) => ((i * 7919) % 101) - 50);
		const field: DetailField = {
			width,
			height,
			extent: { minX: 0, minY: 0, maxX: 12, maxY: 9 },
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
	it('agrees with the stored mask at every cell centre at level 0', () => {
		const mask = world.fields.get(FIELD_LAND_MASK)!;
		for (const { i, x, y } of centres(mask)) {
			expect(detail.isLand(x, y, 0), `${x},${y}`).toBe(mask.data[i]! >= 0.5);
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

	it('adds less slope at each finer level', () => {
		const { extent } = world.metadata;
		const cell = heightCell();
		// Inland places, well clear of the coast at every level.
		const places: Position[] = [];
		for (let k = 0; places.length < 150 && k < 20000; k++) {
			const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
			if (detail.potential(x, y, 0) > 0.3 && detail.elevation(x, y, 0) > 20) places.push([x, y]);
		}
		expect(places.length).toBe(150);
		const added: number[] = [];
		for (let level = 2; level <= 10; level++) {
			// A step well inside the finest wavelength added at this level.
			const h = cell / 2 ** (level + 3);
			const gain = (x: number, y: number) =>
				detail.elevation(x, y, level) - detail.elevation(x, y, level - 1);
			let sum = 0;
			for (const [x, y] of places) {
				const g = gain(x, y);
				sum += Math.hypot(gain(x + h, y) - g, gain(x, y + h) - g) / h;
			}
			added.push(sum / places.length);
		}
		for (let i = 1; i < added.length; i++)
			expect(added[i]!, `level ${i + 2}`).toBeLessThan(added[i - 1]!);
	});

	it('keeps the added relief within its bound, and ridges only where it is rough', () => {
		const snap = snapshotForDetail(world);
		const plain = createWorldDetail({ ...snap, rivers: [] });
		const field = snap.height!;
		const amplitude = amplitudeOf(field);
		const cell = heightCell();
		const noise = createSurfaceNoise(rngFromString(`${snap.seed}::height::relief`), snap.extent);
		const { extent } = world.metadata;
		let calm = 0;
		for (let k = 0; k < 3000; k++) {
			const x = extent.minX + ((k * 0.6180339) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.4142135) % 1) * (extent.maxY - extent.minY);
			if (plain.potential(x, y, 0) < 0.3) continue;
			const base = sampleBicubic(field, x, y);
			if (base < 5) continue;
			const a = sampleBSpline(amplitude, x, y);
			for (const level of [3, 8]) {
				const added = plain.elevation(x, y, level) - base;
				expect(Math.abs(added)).toBeLessThanOrEqual(a + 1e-6);
				if (a < 120) {
					// Calm ground: plain octaves, no ridging.
					let expected = 0;
					for (let o = 0; o < level; o++)
						expected += 0.5 * 0.42 ** o * noise.raw(x, y, 2 ** o / cell);
					expect(added).toBeCloseTo(Math.max(base + a * expected, 1) - base, 6);
					calm++;
				}
			}
		}
		expect(calm).toBeGreaterThan(50);
	});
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
		const valleys = createValleys(s.rivers, s.extent, heightCell());
		const amplitude = amplitudeOf(s.height!);
		const sample: ValleySample = { carve: 0, near: 1 };
		let carved = 0;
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
					const base = sampleBicubic(s.height!, x, y);
					const free = plain.elevation(x, y, level);
					if (free < 2) continue;
					// The uncarved height: the same fine relief, calmed on the valley floor.
					valleys.at(x, y, sampleBSpline(amplitude, x, y), sample);
					const t = Math.min(1, sample.near);
					const uncarved = base + (free - base) * (0.3 + 0.7 * t * t * (3 - 2 * t));
					expect(value).toBeGreaterThanOrEqual(Math.max(1, 0.3 * uncarved) - 1e-6);
					if (value < uncarved - 1) carved++;
				}
			}
		}
		expect(carved).toBeGreaterThan(100);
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
		const saved = () => worldSerializer.stringify(world).replace(/"exportedAt": "[^"]*"/, '');
		const before = saved();
		const other = createWorldDetail(structuredClone(snapshotForDetail(world)));
		const { extent } = world.metadata;
		for (let k = 0; k < 500; k++) {
			const x = extent.minX + ((k * 0.7548776) % 1) * (extent.maxX - extent.minX);
			const y = extent.minY + ((k * 0.5698402) % 1) * (extent.maxY - extent.minY);
			for (const level of [0, 3, 10]) {
				expect(other.potential(x, y, level)).toBe(detail.potential(x, y, level));
				expect(other.elevation(x, y, level)).toBe(detail.elevation(x, y, level));
			}
		}
		expect(saved()).toBe(before);
	});
});
