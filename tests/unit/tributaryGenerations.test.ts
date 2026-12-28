import { rasterSpec } from '../../src/lib/world/fields/grid.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { sampleBicubic, sampleBilinear } from '../../src/lib/world/detail/bicubic.js';
import {
	FINEST_SPACING_KM,
	forThread,
	generationSpacings,
	growWholeSpans,
	skeletonElevation,
	tributariesOf
} from '../../src/lib/world/skeleton/evaluate.js';
import { calibrationWorld } from '../../src/lib/world/skeleton/calibrationWorld.js';
import { WORLD_PRESETS } from '../../src/lib/world/model/world.js';
import { snapshotForDetail } from '../../src/lib/world/detail/index.js';
import { KM_PER_DEGREE } from '../../src/lib/world/fields/lonLatGrid.js';
import type { CalibrationWorld } from '../../src/lib/world/skeleton/calibrationWorld.js';

/**
 * Finer tributaries in generations, and the valleys' spacing with each:
 * what the zoom-detail scenarios "Generations follow the level" and
 * "Finer valleys stop at the hillslope scale" are built on.
 */

const worlds: Record<string, CalibrationWorld> = {};
beforeAll(async () => {
	for (const preset of ['region', 'continent']) {
		worlds[preset] = await calibrationWorld(preset, 'bench-1');
	}
});

const shareOf = (cw: CalibrationWorld) => (x: number, y: number) =>
	sampleBilinear(cw.skeleton.share, x, y);

/** Every `step`-th span of a world's stored valleys. */
function someSpans(cw: CalibrationWorld, count: number): number[] {
	const total = cw.prepared.valleys.spans.count;
	const step = Math.ceil(total / count);
	const out: number[] = [];
	for (let s = 0; s < total; s += step) out.push(s);
	return out;
}

describe('tributaries in generations', () => {
	it('deepen to the same curves as grown that deep at once', () => {
		const cw = worlds.region!;
		const a = forThread(cw.prepared);
		const b = forThread(cw.prepared);
		for (const s of someSpans(cw, 40)) {
			tributariesOf(a, s, 2);
			expect(tributariesOf(a, s, 4)).toEqual(tributariesOf(b, s, 4));
		}
	});

	it('join a parent of the generation before, or the span itself', () => {
		const cw = worlds.region!;
		const prepared = forThread(cw.prepared);
		let deepest = 0;
		for (const s of someSpans(cw, 40)) {
			const set = tributariesOf(prepared, s, 4);
			expect(set.depth).toBe(4);
			for (let q = 0; q < set.count; q++) {
				const g = set.generation[q]!;
				deepest = Math.max(deepest, g);
				const p = set.parent[q]!;
				if (g === 1) expect(p).toBe(-1);
				else expect(set.generation[p]).toBe(g - 1);
			}
		}
		expect(deepest).toBe(4);
	});
});

describe('generation spacings', () => {
	it('are the same on two threads, whatever either grew before', () => {
		const cw = worlds.region!;
		const a = forThread(cw.prepared);
		const b = forThread(cw.prepared);
		for (const s of someSpans(cw, 30)) tributariesOf(b, s, 3);
		const share = shareOf(cw);
		expect([...generationSpacings(b, share)]).toEqual([...generationSpacings(a, share)]);
	});

	it('are the same measured a generation at a time or all at once', () => {
		const cw = worlds.region!;
		const share = shareOf(cw);
		const a = forThread(cw.prepared);
		for (let g = 0; g <= 3; g++) generationSpacings(a, share, g);
		const b = forThread(cw.prepared);
		expect([...generationSpacings(a, share)]).toEqual([...generationSpacings(b, share)]);
	});

	for (const preset of ['region', 'continent']) {
		it(`fall with each generation and stop at the hillslope scale on a ${preset}`, () => {
			const cw = worlds[preset]!;
			const spacings = generationSpacings(forThread(cw.prepared), shareOf(cw));
			console.log(
				`${preset} bench-1 spacings (km): ${spacings.map((s) => s.toFixed(2)).join(', ')}`
			);
			expect(spacings.length).toBeGreaterThan(2);
			for (let g = 1; g < spacings.length; g++) {
				expect(spacings[g]!).toBeLessThan(spacings[g - 1]!);
			}
			expect(spacings[spacings.length - 1]!).toBeGreaterThanOrEqual(FINEST_SPACING_KM);
		});
	}
});

describe('deeper generations grown where they are needed', () => {
	it('carve the same ground as grown span by span, whole', () => {
		const cw = worlds.region!;
		const shares = [1, 1, 0.7, 0.4];
		const at = (prepared: ReturnType<typeof forThread>) => {
			const out: number[] = [];
			for (const w of cw.windows.slice(0, 3)) {
				const kx = Math.cos((w.y * Math.PI) / 180);
				for (let j = 0; j < 24; j++) {
					for (let i = 0; i < 24; i++) {
						const x = w.x + ((i - 12) * 0.15) / (111.32 * kx);
						const y = w.y + ((j - 12) * 0.15) / 111.32;
						const target = sampleBicubic(cw.skeleton.target, x, y);
						const base = Math.max(0, Math.min(target, sampleBicubic(cw.skeleton.base, x, y)));
						out.push(skeletonElevation(prepared, x, y, target, base, shares));
					}
				}
			}
			return out;
		};
		const local = at(forThread(cw.prepared));
		growWholeSpans(true);
		try {
			// Curves are visited in another order, so the last bit may differ.
			const whole = at(forThread(cw.prepared));
			const worst = Math.max(...whole.map((v, k) => Math.abs(v - local[k]!)));
			expect(worst).toBeLessThan(1e-9);
		} finally {
			growWholeSpans(false);
		}
	}, 300_000);
});

describe('generations by level', () => {
	for (const preset of ['region', 'continent']) {
		it(`each shows from where the valleys before it lie 40 pixels apart on a ${preset}`, () => {
			const cw = worlds[preset]!;
			const spacings = cw.detail.tributarySpacings();
			const levels = cw.detail.tributaryLevels();
			expect(levels.length).toBe(spacings.length - 1);
			const extent = WORLD_PRESETS.find((p) => p.id === preset)!.extent;
			// A stored cell spans 8 pixels at level 1, twice as many each level on.
			const height = rasterSpec(snapshotForDetail(cw.world).height!.grid);
			const cellKm =
				Math.max(
					(height.extent.maxX - height.extent.minX) / height.width,
					(height.extent.maxY - height.extent.minY) / height.height
				) * KM_PER_DEGREE;
			const pixelsApart = (level: number, spacing: number) =>
				(spacing / cellKm) * 8 * 2 ** (level - 1);
			const zooms = levels.map((level) => {
				let zoom = 0;
				while (cw.detail.levelForZoom(zoom) < level) zoom++;
				return zoom;
			});
			console.log(
				`${preset} bench-1 (${extent.maxX - extent.minX}°): generations from levels ${levels.join(', ')}, zooms ${zooms.join(', ')}`
			);
			for (let g = 0; g < levels.length; g++) {
				expect(pixelsApart(levels[g]!, spacings[g]!)).toBeGreaterThanOrEqual(40 - 1e-9);
				if (levels[g]! > 1) expect(pixelsApart(levels[g]! - 1, spacings[g]!)).toBeLessThan(40);
			}
		});
	}

	it('add no generation that would bring the spacing below 0.4 km', () => {
		const cw = worlds.region!;
		const spacings = cw.detail.tributarySpacings();
		// At the deepest level, every generation shows and none more.
		expect(cw.detail.tributaryLevels().length).toBe(spacings.length - 1);
		expect(spacings[spacings.length - 1]!).toBeGreaterThanOrEqual(FINEST_SPACING_KM);
	});
});
