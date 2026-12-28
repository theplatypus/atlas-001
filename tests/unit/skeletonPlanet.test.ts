import { beforeAll, describe, expect, it } from 'vitest';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import type { CubeSphereGrid } from '../../src/lib/world/fields/cubeSphere.js';
import { sphericalTriangles } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import { buildSkeleton } from '../../src/lib/world/skeleton/generate.js';
import type { SkeletonBuild } from '../../src/lib/world/skeleton/generate.js';
import { groundKm, LONGEST_EDGE } from '../../src/lib/world/skeleton/graph.js';
import { iceBalance } from '../../src/lib/world/skeleton/massBalance.js';
import { preclimateSampler } from '../../src/lib/world/skeleton/preclimate.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import {
	finishingSource,
	forThread,
	growWholeSpans,
	prepareSkeleton,
	skeletonElevation,
	skeletonWithin,
	tributariesOf,
	valleyChannel,
	valleyPlace,
	valleyPlaces
} from '../../src/lib/world/skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import { finishingErosion } from '../../src/lib/world/skeleton/finishing.js';
import { generateSkeleton, skeletonTerrain } from '../../src/lib/world/skeleton/generate.js';
import { placeOf } from '../../src/lib/world/skeleton/space.js';
import type { Place } from '../../src/lib/world/skeleton/space.js';
import { lonLatOf } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import { sampleGrid } from '../../src/lib/world/skeleton/domain.js';
import { skeletonGraphs } from '../../src/lib/world/generation/steps/skeleton.js';
import { planetBeltInput } from './helpers/skeletonFixtures.js';

const median = (values: number[]): number =>
	values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;

/** Which face of the planet's grid a place is on. */
const faces = cubeSphereGrid(4) as CubeSphereGrid;
const faceOf = (x: number, y: number): number => Math.floor(faces.cellAt(x, y) / 16);

let build: SkeletonBuild;
beforeAll(() => {
	build = buildSkeleton(planetBeltInput({ climate: {} }));
});

describe("a planet's skeleton points", () => {
	it('stand no closer together near the poles', () => {
		const { points, graph } = build;
		const spacing = (within: (latitude: number) => boolean): number => {
			const lengths: number[] = [];
			for (let i = 0; i < points!.count; i++) {
				if (points!.weight[i]! < 0.5 || !within(Math.abs(points!.y[i]!))) continue;
				for (let s = graph!.offsets[i]!; s < graph!.offsets[i + 1]!; s++) {
					lengths.push(graph!.lengthKm[s]!);
				}
			}
			expect(lengths.length).toBeGreaterThan(1000);
			return median(lengths);
		};
		const ratio = spacing((y) => y > 75) / spacing((y) => y < 45);
		expect(ratio).toBeGreaterThan(0.8);
		expect(ratio).toBeLessThan(1.2);
	});

	it('hold the ground they cover between them, within the budget', () => {
		const { points, domain } = build;
		let ground = 0;
		for (let i = 0; i < domain.cls.length; i++) {
			if (domain.cls[i] !== 0) ground += domain.grid.areaKm2(i);
		}
		const held = points!.areaKm2.reduce((sum, area) => sum + area, 0);
		expect(held / ground).toBeGreaterThan(0.97);
		expect(held / ground).toBeLessThan(1.03);
		expect(points!.count).toBeLessThanOrEqual(30_000 * 1.05);
	});
});

describe("a planet's skeleton graph", () => {
	it('misses no edge between two faces', () => {
		const { points, graph } = build;
		const triangles = sphericalTriangles(points!.directions!)!;
		let across = 0;
		for (let t = 0; t < triangles.length; t++) {
			const a = triangles[t]!;
			const b = triangles[t % 3 === 2 ? t - 2 : t + 1]!;
			if (faceOf(points!.x[a]!, points!.y[a]!) === faceOf(points!.x[b]!, points!.y[b]!)) continue;
			const length = groundKm(points!.x[a]!, points!.y[a]!, points!.x[b]!, points!.y[b]!);
			if (length > LONGEST_EDGE * Math.max(points!.spacingKm[a]!, points!.spacingKm[b]!)) continue;
			across++;
			const slots = graph!.neighbors.subarray(graph!.offsets[a]!, graph!.offsets[a + 1]!);
			const slot = slots.indexOf(b);
			expect(slot).toBeGreaterThanOrEqual(0);
			expect(graph!.lengthKm[graph!.offsets[a]! + slot]! / length).toBeCloseTo(1, 6);
		}
		expect(across).toBeGreaterThan(100);
	});

	it('takes the strike along the belt, on every face it crosses', () => {
		const { points, fields } = build;
		const checked = new Map<number, number>();
		for (let i = 0; i < points!.count; i++) {
			const y = points!.y[i]!;
			if (fields!.coherence[i]! < 0.5 || points!.weight[i]! < 0.3 || y < -10 || y > 88) continue;
			// The belt follows a meridian: within a few degrees of it, north and south.
			if (Math.abs(points!.x[i]! - 40) > 2) continue;
			expect(Math.abs(fields!.strikeY[i]!)).toBeGreaterThan(0.9);
			const face = faceOf(points!.x[i]!, y);
			checked.set(face, (checked.get(face) ?? 0) + 1);
		}
		expect(checked.size).toBeGreaterThanOrEqual(2);
		for (const count of checked.values()) expect(count).toBeGreaterThan(100);
	});
});

describe("a planet's preliminary climate", () => {
	it('has a snowline that does not jump between two faces', () => {
		const at = preclimateSampler(build.preclimate!);
		const here = { mean: 0, warmest: 0, coldest: 0, lapse: 0, rainfall: 0 };
		const snowline = (x: number, y: number): number => {
			at.at(x, y, here);
			let low = -10_000;
			let high = 20_000;
			while (high - low > 0.1) {
				const middle = (low + high) / 2;
				if (iceBalance(here, middle) > 0) high = middle;
				else low = middle;
			}
			return high;
		};
		const step = 0.05;
		const between: number[] = [];
		const within: number[] = [];
		for (let y = -88; y <= 88; y += 0.73) {
			const stretch = step / Math.cos((y * Math.PI) / 180);
			for (let k = -200; k < 200; k++) {
				const x = 45 + k * stretch;
				const jump = Math.abs(snowline(x, y) - snowline(x + stretch, y));
				(faceOf(x, y) === faceOf(x + stretch, y) ? within : between).push(jump);
			}
		}
		expect(between.length).toBeGreaterThan(100);
		expect(Math.max(...between)).toBeLessThanOrEqual(Math.max(...within));
	});
});

describe("the ground a planet's skeleton shapes", () => {
	const extent = { minX: -180, minY: -90, maxX: 180, maxY: 90 };
	let prepared: PreparedSkeleton;
	/** The terrain's target and uplands at a place. */
	const land = new Float64Array(2);
	beforeAll(() => {
		const input = planetBeltInput();
		const { grid, terrain, coast, tectonics } = skeletonTerrain(input);
		const sample = { value: 0, mountain: 0 };
		const graphs = skeletonGraphs(generateSkeleton(input));
		prepared = prepareSkeleton(skeletonCurves(graphs.valleys, graphs.ridges), {
			extent,
			seed: input.seed,
			variation: 0.75,
			terrain(x, y, out) {
				const inland = Math.max(0, sampleGrid(coast, grid, x, y));
				terrain.land(x, y, inland, sampleGrid(tectonics!, grid, x, y), 0, 0, sample);
				out[0] = Math.min(sample.value, terrain.params.maxElevation);
				out[1] = Math.max(0, Math.min(out[0], sample.value - sample.mountain));
			}
		});
	});
	const elevation = (x: number, y: number, shares?: number[], within = prepared): number => {
		within.terrain!(x, y, land);
		return skeletonElevation(within, x, y, land[0]!, land[1]!, shares);
	};

	/** Places `km` apart, a line of them each way from a middle. */
	const line = (x: number, y: number, bearing: number, km: number, count: number) => {
		const [px, py, pz] = placeOf(x, y, [0, 0, 0]);
		const [lambda, phi, turn] = [x, y, bearing].map((v) => (v * Math.PI) / 180) as Place;
		const way = [
			-Math.sin(turn) * Math.sin(lambda) - Math.cos(turn) * Math.sin(phi) * Math.cos(lambda),
			Math.sin(turn) * Math.cos(lambda) - Math.cos(turn) * Math.sin(phi) * Math.sin(lambda),
			Math.cos(turn) * Math.cos(phi)
		];
		return Array.from({ length: count }, (_, k) => {
			const far = (k - (count - 1) / 2) * km;
			return lonLatOf([px + way[0]! * far, py + way[1]! * far, pz + way[2]! * far]);
		});
	};
	/** Where the polar face begins on the belt's meridian: as far up as it is round. */
	const POLAR_EDGE = (Math.atan(Math.cos((40 * Math.PI) / 180)) * 180) / Math.PI;
	/** Where the ground may be torn: edges between faces, the pole and the antimeridian. */
	const seams: [string, number, number, number][] = [
		['an edge between two faces round the equator', 45, 20, 90],
		['an edge of the polar face', 40, POLAR_EDGE, 0],
		['the pole', 40, 89.99, 0],
		['the pole, the other way', 130, 89.99, 0]
	];

	it.each(seams)('has no step across %s, finer tributaries and wear included', (_n, x, y, way) => {
		const shares = [1, 1, 1, 0.5];
		const places = line(x, y, way, 1e-6, 60);
		const heights = places.map(([px, py]) => elevation(px, py, shares));
		const wear = places.map(([px, py]) => finishingErosion(prepared, px, py));
		for (let k = 1; k < places.length; k++) {
			// Steep ground differs by centimetres over a millimetre; a step keeps its height.
			expect(Math.abs(heights[k]! - heights[k - 1]!)).toBeLessThan(0.5);
			expect(Math.abs(wear[k]! - wear[k - 1]!)).toBeLessThan(0.5);
		}
	});

	it('carries a valley over an edge between two faces with its bed and curve whole', () => {
		const { valleys } = prepared;
		let crossings = 0;
		for (let c = 0; c + 1 < valleys.curveFirst.length; c++) {
			for (let j = valleys.curveFirst[c]!; j + 1 < valleys.curveFirst[c + 1]!; j++) {
				const [ax, ay] = [valleys.x[j]!, valleys.y[j]!];
				const [bx, by] = [valleys.x[j + 1]!, valleys.y[j + 1]!];
				if (faceOf(ax, ay) === faceOf(bx, by)) continue;
				crossings++;
				// No gap: samples are no farther apart than along the rest of a curve.
				expect(groundKm(ax, ay, bx, by)).toBeLessThan(5);
				// The bed either side of the edge itself, found by halving.
				let [low, high] = [0, 1];
				const from = placeOf(ax, ay, [0, 0, 0]);
				const to = placeOf(bx, by, [0, 0, 0]);
				const at = (t: number) =>
					lonLatOf([0, 1, 2].map((k) => from[k]! + (to[k]! - from[k]!) * t) as Place);
				while (high - low > 1e-9) {
					const middle = (low + high) / 2;
					if (faceOf(...at(middle)) === faceOf(ax, ay)) low = middle;
					else high = middle;
				}
				expect(Math.abs(elevation(...at(low)) - elevation(...at(high)))).toBeLessThan(1);
			}
		}
		expect(crossings).toBeGreaterThan(3);
	});

	it('grows the same finer tributaries whichever way, as long and as wide at the pole', () => {
		const { spans } = prepared.valleys;
		const own = forThread(prepared);
		const sizes = { near: [0, 0], far: [0, 0] };
		for (let s = 0; s < spans.count; s += 11) {
			const y = prepared.valleys.y[spans.first[s]!]!;
			const at = y > 75 ? sizes.near : y < 45 ? sizes.far : undefined;
			if (!at) continue;
			const set = tributariesOf(own, s, 1);
			for (let q = 0; q < set.count; q++) at[0]! += set.along[set.curveFirst[q + 1]! - 1]!;
			at[1]! += prepared.valleys.along[spans.last[s]!]! - prepared.valleys.along[spans.first[s]!]!;
		}
		const [near, far] = [sizes.near, sizes.far].map(([length, along]) => length! / along!);
		expect(far!).toBeGreaterThan(0.1);
		expect(near! / far!).toBeGreaterThan(0.6);
		expect(near! / far!).toBeLessThan(1.6);

		const places = [...line(40, 89.9, 0, 1.7, 40), ...line(45, 30, 90, 1.7, 40)];
		const shares = [1, 1, 1, 1];
		const byCurve = places.map(([x, y]) => elevation(x, y, shares, forThread(prepared)));
		growWholeSpans(true);
		try {
			const whole = forThread(prepared);
			places.forEach(([x, y], k) => {
				expect(elevation(x, y, shares, whole)).toBeCloseTo(byCurve[k]!, 6);
			});
		} finally {
			growWholeSpans(false);
		}
	});

	it('wears down ground near the pole as much as elsewhere', () => {
		/** The mean wear over a square of ground round the belt's middle. */
		const mean = (y: number): number => {
			let sum = 0;
			let count = 0;
			for (const [mx, my] of line(40, y, 0, 2, 12)) {
				for (const [px, py] of line(mx!, my!, 90, 2, 12)) {
					const worn = finishingErosion(prepared, px, py);
					expect(worn).toBeLessThanOrEqual(0);
					sum += worn;
					count++;
				}
			}
			return sum / count;
		};
		const polar = (mean(86) + mean(89.9)) / 2;
		const elsewhere = (mean(27) + mean(41)) / 2;
		expect(polar).toBeLessThan(-20);
		expect(polar / elsewhere).toBeGreaterThan(0.3);
		expect(polar / elsewhere).toBeLessThan(3);
	});

	it('finds the place of a point on a valley, and its channel, over the pole too', () => {
		const { valleys } = prepared;
		let polar = 0;
		for (let c = 0; c + 1 < valleys.curveFirst.length; c++) {
			const first = valleys.curveFirst[c]!;
			const last = valleys.curveFirst[c + 1]! - 1;
			const length = valleys.along[last]!;
			if (length < 60) continue;
			const near = Array.from(valleys.y.subarray(first, last)).some((y) => y > 88.5);
			if (!near && c % 9 !== 0) continue;
			if (near) polar++;
			const channel = valleyChannel(prepared, c, 0, length);
			const found = valleyPlaces(prepared, c, channel);
			channel.forEach(([x, y], k) => {
				// In the floor, the next point along no farther than the samples are apart.
				expect(found[k]!.distance).toBeLessThan(found[k]!.floor);
				expect(valleyPlace(prepared, c, x, y).distance).toBeCloseTo(found[k]!.distance, 6);
				if (k > 0) {
					const [bx, by] = channel[k - 1]!;
					// Only as far apart as the samples, and as the channel swings within the floor.
					const apart = Math.abs(found[k]!.along - found[k - 1]!.along);
					const swing = found[k]!.floor + found[k - 1]!.floor;
					expect(groundKm(x, y, bx, by)).toBeLessThan(apart + swing);
					expect(Math.abs(x - bx)).toBeLessThanOrEqual(180);
				}
			});
		}
		expect(polar).toBeGreaterThan(0);
	});

	it('knows which bounds a valley or ridge reaches', () => {
		const within = (minX: number, minY: number, maxX: number, maxY: number) =>
			skeletonWithin(prepared, { minX, minY, maxX, maxY });
		expect(within(39, 20, 41, 21)).toBe(true);
		expect(within(-180, 89, 180, 90)).toBe(true);
		expect(within(-141, 75, -139, 76)).toBe(true);
		expect(within(179, 0, 180, 1)).toBe(false);
		expect(within(100, 20, 110, 30)).toBe(false);
		expect(within(39, -60, 41, -50)).toBe(false);
		// No place that is carved lies in bounds said to be empty.
		for (let k = 0; k < 3000; k++) {
			const y = (Math.asin(2 * ((k * 0.618034) % 1) - 1) * 180) / Math.PI;
			const x = 360 * ((k * 0.7548777) % 1) - 180;
			if (within(x - 0.01, y, x + 0.01, y)) continue;
			prepared.terrain!(x, y, land);
			const cell = { elevation: 0, blend: 1, uplift: 0 };
			finishingSource(prepared, x, y, land[0]!, land[1]!, cell);
			expect(cell.blend).toBe(1);
		}
	});
});
