import { beforeAll, describe, expect, it } from 'vitest';
import { sampleBilinear } from '../../src/lib/world/detail/bicubic.js';
import {
	FINEST_SPACING_KM,
	forThread,
	generationSpacings,
	tributariesOf
} from '../../src/lib/world/skeleton/evaluate.js';
import { calibrationWorld } from '../../src/lib/world/skeleton/calibrationWorld.js';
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
}, 120_000);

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
	}, 120_000);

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
	}, 120_000);
});

describe('generation spacings', () => {
	it('are the same on two threads, whatever either grew before', () => {
		const cw = worlds.region!;
		const a = forThread(cw.prepared);
		const b = forThread(cw.prepared);
		for (const s of someSpans(cw, 30)) tributariesOf(b, s, 3);
		const share = shareOf(cw);
		expect([...generationSpacings(b, share)]).toEqual([...generationSpacings(a, share)]);
	}, 120_000);

	it('are the same measured a generation at a time or all at once', () => {
		const cw = worlds.region!;
		const share = shareOf(cw);
		const a = forThread(cw.prepared);
		for (let g = 0; g <= 3; g++) generationSpacings(a, share, g);
		const b = forThread(cw.prepared);
		expect([...generationSpacings(a, share)]).toEqual([...generationSpacings(b, share)]);
	}, 120_000);

	for (const preset of ['region', 'continent']) {
		it(`fall with each generation, never below the finest spacing, on a ${preset}`, () => {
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
		}, 120_000);
	}
});
