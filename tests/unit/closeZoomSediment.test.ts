import { rasterSpec } from '../../src/lib/world/fields/grid.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { createWorld, setStepParameter, WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { runStale } from '../../src/lib/world/pipeline/pipeline.js';
import {
	createWorldDetail,
	sampleBicubic,
	sampleBilinear,
	snapshotForDetail
} from '../../src/lib/world/detail/index.js';
import type { DetailSnapshot, WorldDetail } from '../../src/lib/world/detail/index.js';
import { createValleys, valleyHalfWidth } from '../../src/lib/world/detail/valleys.js';
import type { Valleys } from '../../src/lib/world/detail/valleys.js';
import { prepareSkeleton, skeletonElevation } from '../../src/lib/world/skeleton/evaluate.js';

interface Place {
	snapshot: DetailSnapshot;
	/** Without finishing erosion, which only wears mountains and is slow over scattered places. */
	detail: WorldDetail;
	/** Along the stored lines. */
	valleys: Valleys;
	cell: number;
	/** Depth of the skeleton valleys' inner channel at a place, metres. */
	channel: (x: number, y: number) => number;
}

const place = async (deposition?: number): Promise<Place> => {
	const extent = WORLD_PRESETS.find((p) => p.id === 'region')!.extent;
	const world = createWorld({ seed: 'bench-3', extent });
	if (deposition !== undefined) setStepParameter(world, 'height', 'deposition', deposition);
	await runStale(world);
	const snapshot = snapshotForDetail(world);
	const cell = (extent.maxX - extent.minX) / rasterSpec(snapshot.height!.grid).width;
	const { curves, seed, variation, target, base } = snapshot.skeleton!;
	const prepared = prepareSkeleton(curves, { extent, seed, variation });
	const floor = { blend: 1, bed: 0, channel: 0 };
	return {
		snapshot,
		detail: createWorldDetail({
			...snapshot,
			skeleton: { ...snapshot.skeleton!, finishingErosion: false }
		}),
		valleys: createValleys(snapshot.rivers, extent, cell),
		cell,
		channel: (x, y) => {
			const top = sampleBicubic(target, x, y);
			const low = Math.max(0, Math.min(top, sampleBicubic(base, x, y)));
			skeletonElevation(prepared, x, y, top, low, undefined, 0, floor);
			return floor.channel;
		}
	};
};

let filled: Place;
let bare: Place;

beforeAll(async () => {
	[filled, bare] = await Promise.all([place(), place(0)]);
});

/** Clear of river valleys, inner channels and lakes. */
const clear = ({ valleys, detail, channel }: Place, x: number, y: number): boolean =>
	valleys.at(x, y, 1, { carve: 0, near: 1 }).near >= 1 &&
	!detail.nearLake(x, y) &&
	channel(x, y) < 0.1;

/** Centres of the land cells holding at least so much sediment, spread over the world. */
function* cellsWith(thickness: number) {
	const { sediment, height } = filled.snapshot;
	const { data, grid } = sediment!;
	const { width, height: rows, extent } = rasterSpec(grid);
	for (let k = 0; k < data.length; k++) {
		const i = (k * 7919) % data.length;
		if (!(data[i]! >= thickness) || !(height!.data[i]! > 5)) continue;
		yield [
			extent.minX + (((i % width) + 0.5) / width) * (extent.maxX - extent.minX),
			extent.minY + ((Math.floor(i / width) + 0.5) / rows) * (extent.maxY - extent.minY)
		] as const;
	}
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

describe('sediment at close zoom', () => {
	it('leaves filled floors flat', () => {
		const ratios: number[] = [];
		for (const [cx, cy] of cellsWith(50)) {
			if (ratios.length >= 40) break;
			const half = 1 / 111.2;
			const places = Array.from({ length: 81 }, (_, k): [number, number] => [
				cx + (((k % 9) / 4 - 1) * half) / Math.cos((cy * Math.PI) / 180),
				cy + (Math.floor(k / 9) / 4 - 1) * half
			]);
			if (places.some(([x, y]) => !clear(filled, x, y) || !clear(bare, x, y))) continue;
			if (places.some(([x, y]) => sampleBilinear(filled.snapshot.sediment!, x, y) < 50)) continue;
			// About the stored ground, whose own slope is no detail.
			const [on, off] = [filled, bare].map(({ detail, snapshot }) =>
				spread(
					places.map(([x, y]) => detail.elevation(x, y, 8) - sampleBicubic(snapshot.height!, x, y))
				)
			);
			ratios.push(on! / off!);
		}
		expect(ratios.length).toBeGreaterThan(15);
		for (const ratio of ratios) expect(ratio).toBeLessThanOrEqual(0.2);
	});

	it('never lies below the fill, at any level', () => {
		const { snapshot, detail, cell } = filled;
		const worn = createWorldDetail(snapshot);
		const checked = [0, 0];
		for (const [cx, cy] of cellsWith(10)) {
			if (checked[0]! >= 1000 && checked[1]! >= 30) break;
			const inside = sampleBicubic(snapshot.skeleton!.share, cx, cy) > 0.5 ? 1 : 0;
			if (checked[inside]! >= [1000, 30][inside]!) continue;
			for (let k = 0; k < 6; k++) {
				const x = cx + (((k * 0.618) % 1) - 0.5) * cell;
				const y = cy + (((k * 0.414) % 1) - 0.5) * cell;
				const level = 1 + ((checked[0]! + checked[1]!) % 10);
				if (!clear(filled, x, y) || !detail.isLand(x, y, level)) continue;
				const surface = sampleBicubic(snapshot.height!, x, y);
				// Mountains as they are drawn, finishing erosion and all.
				const ground = (inside ? worn : detail).elevation(x, y, level);
				expect(ground, `${x},${y}`).toBeGreaterThan(surface - 1);
				checked[inside]!++;
			}
		}
		expect(checked[0]).toBeGreaterThan(500);
		expect(checked[1]).toBeGreaterThanOrEqual(30);
	});

	it('is cut by its rivers, in the mountains and outside', () => {
		const { snapshot, detail, cell } = filled;
		const checked = [0, 0];
		snapshot.rivers.forEach((river, r) => {
			if (river.order < 2 || river.distributary) return;
			const line = detail.riverLine(r, 6);
			for (let i = 3; i < line.length - 3; i += 29) {
				const [x, y] = line[i]!;
				if (sampleBilinear(snapshot.sediment!, x, y) < 10) continue;
				const surface = sampleBicubic(snapshot.height!, x, y);
				// At a mouth the stored ground is already the sea's.
				if (detail.nearLake(x, y) || !detail.isLand(x, y, 6) || surface < 3) continue;
				const inside = sampleBicubic(snapshot.skeleton!.share, x, y) > 0.5;
				const ground = detail.elevation(x, y, 6);
				expect(ground, `${river.id} ${i}`).toBeLessThan(surface - 1);
				// The ground beside it, on both sides, so its slope across counts for nothing.
				const scale = Math.cos((y * Math.PI) / 180);
				const dx = (line[i + 1]![0] - line[i - 1]![0]) * scale;
				const dy = line[i + 1]![1] - line[i - 1]![1];
				const away =
					(inside ? 0.8 / 111.2 : 1.05 * valleyHalfWidth(cell, river.order)) / Math.hypot(dx, dy);
				const beside = [-away, away].map((t) =>
					detail.elevation(x - (t * dy) / scale, y + t * dx, 6)
				);
				expect(ground, `${river.id} ${i}`).toBeLessThan((beside[0]! + beside[1]!) / 2);
				checked[inside ? 1 : 0]!++;
			}
		});
		expect(checked[0]).toBeGreaterThan(200);
		expect(checked[1]).toBeGreaterThan(100);
	});

	it('changes nothing where there is none', () => {
		expect(bare.snapshot.sediment).toBeUndefined();
		// Nor does it reach further than a stored cell from where it lies.
		const { sediment, ...rest } = filled.snapshot;
		const without = createWorldDetail({
			...rest,
			skeleton: { ...rest.skeleton!, finishingErosion: false }
		});
		const { data, grid } = sediment!;
		const { width, height, extent } = rasterSpec(grid);
		let checked = 0;
		for (let k = 0; k < data.length && checked < 1000; k++) {
			const i = (k * 7919) % data.length;
			const c = i % width;
			const r = (i - c) / width;
			if (c < 3 || r < 3 || c >= width - 3 || r >= height - 3) continue;
			let near = false;
			for (let j = r - 2; j <= r + 2; j++) {
				for (let q = c - 2; q <= c + 2; q++) near ||= data[j * width + q]! > 0;
			}
			if (near) continue;
			const x = extent.minX + ((c + 0.3) / width) * (extent.maxX - extent.minX);
			const y = extent.minY + ((r + 0.7) / height) * (extent.maxY - extent.minY);
			const level = checked % 11;
			expect(filled.detail.elevation(x, y, level)).toBe(without.elevation(x, y, level));
			checked++;
		}
		expect(checked).toBe(1000);
	});
});
