import { beforeAll, describe, expect, it } from 'vitest';
import type { SkeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import { prepareSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import { generateSkeleton } from '../../src/lib/world/skeleton/generate.js';
import {
	bifurcationRatios,
	fitPowerLaw,
	floorWidth,
	fullShare,
	hackFit,
	hortonCounts,
	hypsometry,
	median,
	outletSpacing,
	sampleWindow,
	slopeStats,
	valleyDensity,
	windowRelief
} from '../../src/lib/world/skeleton/geomorphometry.js';
import type { CalibrationWindow } from '../../src/lib/world/skeleton/geomorphometry.js';
import {
	BELT_MEASURES,
	inBand,
	MEASURES,
	RELIEF_STEP_KM,
	SLOPE_SQUARE_KM,
	SLOPE_STEP_KM,
	SLOPE_ZOOM
} from '../../src/lib/world/skeleton/calibration.js';
import { calibrationWorld } from '../../src/lib/world/skeleton/calibrationWorld.js';
import type { CalibrationWorld } from '../../src/lib/world/skeleton/calibrationWorld.js';
import { BELT_EXTENT, BELT_LATITUDE, beltInput } from './helpers/skeletonFixtures.js';

const KM = 111.32;

/** Valleys as curves: each a list of [x, y, area] anchors from its mouth up. */
function curvesOf(valleys: [number, number, number][][]): SkeletonCurves {
	const total = valleys.reduce((n, v) => n + v.length, 0);
	const offsets = new Int32Array(valleys.length + 1);
	const x = new Float64Array(total);
	const y = new Float64Array(total);
	const area = new Float32Array(total);
	let k = 0;
	valleys.forEach((v, c) => {
		offsets[c] = k;
		for (const [ax, ay, aa] of v) {
			x[k] = ax;
			y[k] = ay;
			area[k++] = aa;
		}
	});
	offsets[valleys.length] = k;
	const none = {
		offsets: new Int32Array(1),
		x: new Float64Array(0),
		y: new Float64Array(0),
		z: new Float32Array(0),
		salt: new Int32Array(0)
	};
	return {
		spacingKm: 4.5,
		valleys: {
			offsets,
			x,
			y,
			z: new Float32Array(total),
			salt: new Int32Array(valleys.length).map((_, c) => c + 1),
			area,
			glacial: new Float32Array(total),
			order: new Int32Array(valleys.length).fill(1)
		},
		ridges: none
	};
}

const EXTENT = { minX: -10, minY: -10, maxX: 10, maxY: 10 };

/**
 * Region `bench-3`, generated once for the whole file. The bands are for the
 * median of many worlds, and this one is close to it: single worlds can stand
 * just outside, as `bench-1` does (docs/binary-world-format/measurements.md).
 */
let regionWorld: Promise<CalibrationWorld> | undefined;
const regionBench = () => (regionWorld ??= calibrationWorld('region', 'bench-3'));

/** A band check. */
function bandCheck(id: string, value: () => number | Promise<number>, timeout?: number) {
	const measure = [...MEASURES, ...BELT_MEASURES].find((m) => m.id === id)!;
	it(
		`${measure.label}: within ${measure.band[0]}–${measure.band[1]} (${measure.source})`,
		async () => {
			const v = await value();
			console.log(`${measure.label}: ${v}`);
			expect(inBand(measure, v)).toBe(true);
		},
		timeout
	);
}

describe('calibration windows', () => {
	let region: CalibrationWorld;
	beforeAll(async () => {
		region = await regionBench();
	}, 60_000);

	it('are the same every time, in the same order', async () => {
		const again = await calibrationWorld('region', 'bench-3');
		expect(again.windows.map((w) => [w.x, w.y])).toEqual(region.windows.map((w) => [w.x, w.y]));
	}, 60_000);

	it('are at least four on the region, each where the skeleton alone shapes the ground', () => {
		console.log(
			`region bench-3: ${region.windows.length} windows, beds ${region.windows.map((w) => w.z.toFixed(0)).join(', ')} m`
		);
		expect(region.windows.length).toBeGreaterThanOrEqual(4);
		for (const w of region.windows) expect(fullShare(region.skeleton.share, w.x, w.y)).toBe(true);
	});

	it('prints the stored tree measures of the region', () => {
		const hack = hackFit(region.curves, region.prepared);
		const ratios = bifurcationRatios(hortonCounts(region.curves.valleys.order));
		console.log(
			`region bench-3: Hack exponent ${hack.exponent.toFixed(3)} over ${hack.count} anchors, ` +
				`bifurcation ratios ${ratios.map((r) => r.toFixed(2)).join(', ')}`
		);
		expect(hack.count).toBeGreaterThan(50);
		expect(ratios.length).toBeGreaterThan(0);
	});
});

describe('drainage measures', () => {
	it('fit Hack’s law along the valley tree', () => {
		// A trunk east along the equator, a tributary joining it at x = 1 and
		// running north: lengths upstream of each anchor in degrees.
		const curves = curvesOf([
			[
				[0, 0, 4000],
				[1, 0, 2000],
				[2, 0, 1000],
				[3, 0, 10]
			],
			[
				[1, 0, 2000],
				[1, 1, 1500],
				[1, 2, 10]
			]
		]);
		const prepared = prepareSkeleton(curves, { extent: EXTENT, seed: 'hack', variation: 0 });
		const fit = hackFit(curves, prepared, [500, 5000]);
		// The mouth: 3 degrees either way; x = 1: 2 either way; x = 2: 1; the
		// tributary's middle anchor: 1.
		const expected = fitPowerLaw([4000, 2000, 1000, 1500], [3 * KM, 2 * KM, KM, KM]);
		expect(fit.count).toBe(4);
		expect(fit.exponent).toBeCloseTo(expected.exponent, 2);
	});

	it('find the binary tree’s exponent', () => {
		// Each level: twice the length, four times the area (h = 0.5).
		const valleys: [number, number, number][][] = [];
		for (let k = 0; k < 5; k++) {
			const length = 0.1 * 2 ** k;
			const area = 100 * 4 ** k;
			valleys.push([
				[0, k, area],
				[length, k, 1]
			]);
		}
		const curves = curvesOf(valleys);
		const prepared = prepareSkeleton(curves, { extent: EXTENT, seed: 'tree', variation: 0 });
		const fit = hackFit(curves, prepared, [50, 1e6]);
		expect(fit.count).toBe(5);
		expect(fit.exponent).toBeCloseTo(0.5, 3);
	});

	it('count Horton’s streams and their bifurcation ratios', () => {
		const stems = [
			...new Array(18).fill(1),
			...new Array(6).fill(2),
			...new Array(2).fill(3),
			...new Array(1).fill(4)
		];
		const counts = hortonCounts(stems);
		expect(counts).toEqual([27, 9, 3, 1]);
		expect(bifurcationRatios(counts, 1)).toEqual([3, 3, 3]);
		// Pairs whose higher order has fewer than 10 streams are left out.
		expect(bifurcationRatios(counts)).toEqual([]);
	});

	it('measure outlet spacing exactly on evenly spaced outlets', () => {
		// Outlets every 10 km on both sides, 25 km from the divide at 38 N.
		const kx = KM * Math.cos((38 * Math.PI) / 180);
		const xs: number[] = [];
		const ys: number[] = [];
		const down: number[] = [];
		for (let i = 0; i < 40; i++) {
			for (const side of [1, -1]) {
				const x = (i * 10) / kx;
				// Outlet, then a head near the divide draining to it.
				xs.push(x, x);
				ys.push(38 + (side * 25) / KM, 38 + (side * 2) / KM);
				down.push(-1, xs.length - 2);
			}
		}
		const spacing = outletSpacing({ count: xs.length, x: xs, y: ys, down }, 38, 0, 400 / kx);
		expect(spacing.spacingKm).toBeCloseTo(10, 6);
		expect(spacing.halfWidthKm).toBeCloseTo(25, 6);
		expect(spacing.ratio).toBeCloseTo(2.5, 6);
	});

	it('prints the belt’s outlet spacing', () => {
		for (const strikeAlignment of [0.5, 0]) {
			const { valleys } = generateSkeleton(beltInput({ params: { strikeAlignment } }));
			const spacing = outletSpacing(valleys, BELT_LATITUDE, BELT_EXTENT.minX, BELT_EXTENT.maxX);
			console.log(
				`belt at strike alignment ${strikeAlignment}: ${spacing.outlets} outlets, ` +
					`spacing ${spacing.spacingKm.toFixed(1)} km, half-width ${spacing.halfWidthKm.toFixed(1)} km, ` +
					`ratio ${spacing.ratio.toFixed(2)}`
			);
			expect(Number.isNaN(spacing.ratio) || spacing.ratio > 0).toBe(true);
		}
	}, 60_000);
});

describe('relief measures', () => {
	const window: CalibrationWindow = { x: 0, y: 0, z: 0, area: 0, radiusKm: 5 };

	it('take a tilted plane’s relief and hypsometry', () => {
		// 1,000 m from one side of the window to the other.
		const plane = (x: number) => 1000 * ((x * KM) / 10 + 0.5);
		const sample = sampleWindow(plane, window, 0.1);
		expect(windowRelief(sample)).toBeCloseTo(1000, 6);
		expect(hypsometry(sample)).toBeCloseTo(0.5, 6);
	});

	it('find a known floor within 20 m', () => {
		// A floor 1 km wide, with walls rising 1,000 m over 50 m on each side.
		const valley = (x: number) => Math.min(1000, Math.max(0, Math.abs(x * KM) - 0.5) * 20_000);
		const width = floorWidth(valley, { x: 0, y: 0, dx: 1, dy: 0, halfLengthKm: 3, area: 100 });
		expect(Math.abs(width - 1)).toBeLessThanOrEqual(0.02);
	});
});

describe('close-zoom measures', () => {
	const window: CalibrationWindow = { x: 0, y: 0, z: 0, area: 0, radiusKm: 5 };

	it('find parallel valleys 1 km apart at 1 km per km²', () => {
		const valleys = (x: number) => 50 * Math.cos(2 * Math.PI * x * KM);
		const density = valleyDensity(valleys, window, 14);
		expect(Math.abs(density - 1)).toBeLessThanOrEqual(0.1);
	});

	it('find a 30° plane’s slope', () => {
		const plane = (x: number) => Math.tan(Math.PI / 6) * x * KM * 1000;
		const slopes = slopeStats(plane, 0, 0, 10, 0.09);
		expect(slopes.mean).toBeCloseTo(30, 6);
		expect(slopes.steep).toBe(0);
		expect(slopes.flat).toBe(0);
	});
});

describe('region bench-3 against real ranges', () => {
	let region: CalibrationWorld;
	beforeAll(async () => {
		region = await regionBench();
	}, 60_000);
	const windows = () =>
		region.windows.map((w) => sampleWindow(region.elevation, w, RELIEF_STEP_KM));

	bandCheck('hack', () => hackFit(region.curves, region.prepared).exponent);
	bandCheck('bifurcation', () =>
		median(bifurcationRatios(hortonCounts(region.curves.valleys.order)))
	);
	bandCheck('relief', () => median(windows().map(windowRelief)));
	bandCheck('hypsometry', () => median(windows().map(hypsometry)));
	// The median over the first three windows' squares: one square alone
	// can be a gentle window of a range that is steep enough.
	let slopeSquares: ReturnType<typeof slopeStats>[] | undefined;
	const slopes = () => (slopeSquares ??= squareSlopes());
	const squareSlopes = () => {
		const level = region.detail.levelForZoom(SLOPE_ZOOM);
		return region.windows
			.slice(0, 3)
			.map((w) =>
				slopeStats(
					(x, y) => region.detail.elevation(x, y, level),
					w.x,
					w.y,
					SLOPE_SQUARE_KM,
					SLOPE_STEP_KM
				)
			);
	};
	bandCheck('slope', () => median(slopes().map((s) => s.mean)), 30_000);
	bandCheck('flat', () => median(slopes().map((s) => s.flat)));
	bandCheck(
		'outletRatio',
		() => {
			const { valleys } = generateSkeleton(beltInput());
			return outletSpacing(valleys, BELT_LATITUDE, BELT_EXTENT.minX, BELT_EXTENT.maxX).ratio;
		},
		60_000
	);
});
