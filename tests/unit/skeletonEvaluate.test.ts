import { beforeAll, describe, expect, it } from 'vitest';
import { generateSkeleton, skeletonTerrain } from '../../src/lib/world/skeleton/generate.js';
import { skeletonGraphs } from '../../src/lib/world/generation/steps/skeleton.js';
import { skeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import type { SkeletonCurves } from '../../src/lib/world/skeleton/curves.js';
import {
	prepareSkeleton,
	skeletonElevation,
	valleyWidths
} from '../../src/lib/world/skeleton/evaluate.js';
import type { PreparedSkeleton } from '../../src/lib/world/skeleton/evaluate.js';
import { sampleGrid } from '../../src/lib/world/skeleton/domain.js';
import type { TerrainGrid } from '../../src/lib/world/generation/height/landTerrain.js';
import type { SkeletonInput, SkeletonOutput } from '../../src/lib/world/skeleton/types.js';
import type { WorldExtent } from '../../src/lib/world/model/types.js';
import { placeOf, RADIUS_KM } from '../../src/lib/world/skeleton/space.js';
import type { Place } from '../../src/lib/world/skeleton/space.js';
import { lonLatOf } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import {
	BELT_EXTENT,
	beltInput,
	PLANET_BELT_LONGITUDE,
	planetBeltInput
} from './helpers/skeletonFixtures.js';

const KM = 111.32;

let input: SkeletonInput;
let output: SkeletonOutput;
let curves: SkeletonCurves;
let terrain: TerrainGrid;
let prepared: PreparedSkeleton;

/** The terrain's target and uplands at a point, as the height stage gives them. */
function landAt(x: number, y: number): { target: number; base: number } {
	const at = (data: Float32Array | undefined) => (data ? sampleGrid(data, terrain.grid, x, y) : 0);
	const sample = { value: 0, mountain: 0 };
	terrain.terrain.land(
		x,
		y,
		Math.max(0, at(terrain.coast)),
		at(terrain.tectonics),
		at(terrain.hotspot),
		at(terrain.suture),
		sample
	);
	const target = Math.min(sample.value, terrain.terrain.params.maxElevation);
	return { target, base: Math.max(0, Math.min(target, sample.value - sample.mountain)) };
}

function elevation(skeleton: PreparedSkeleton, x: number, y: number): number {
	const { target, base } = landAt(x, y);
	return skeletonElevation(skeleton, x, y, target, base);
}

/** The valleys in the opposite order. */
function reversed(source: SkeletonCurves): SkeletonCurves {
	const v = source.valleys;
	const count = v.offsets.length - 1;
	const offsets = new Int32Array(count + 1);
	const x = new Float64Array(v.x.length);
	const y = new Float64Array(v.y.length);
	const z = new Float32Array(v.z.length);
	const area = new Float32Array(v.area.length);
	const glacial = new Float32Array(v.glacial.length);
	const order = new Int32Array(count);
	const salt = new Int32Array(count);
	let k = 0;
	for (let n = 0; n < count; n++) {
		const c = count - 1 - n;
		offsets[n] = k;
		order[n] = v.order[c]!;
		salt[n] = v.salt[c]!;
		for (let a = v.offsets[c]!; a < v.offsets[c + 1]!; a++, k++) {
			x[k] = v.x[a]!;
			y[k] = v.y[a]!;
			z[k] = v.z[a]!;
			area[k] = v.area[a]!;
			glacial[k] = v.glacial[a]!;
		}
	}
	offsets[count] = k;
	return { ...source, valleys: { offsets, x, y, z, area, glacial, order, salt } };
}

/** A place on the ground `km` from `from` on the way to `to`. */
function towards(from: Place, to: Place, km: number): [number, number] {
	const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
	const mix = [0, 1, 2].map((k) => from[k]! + ((to[k]! - from[k]!) * km) / length);
	return lonLatOf(mix as Place);
}

interface BeltWorld {
	input: () => SkeletonInput;
	extent: WorldExtent;
	/** A place in or beside the belt, from two shares of 0 to 1. */
	place: (u: number, v: number) => [number, number];
	/** Lines across the belt: a place on each by its distance from the start, and their length, km. */
	lines: { at: (km: number) => [number, number]; length: number }[];
}

const onMap: BeltWorld = {
	input: beltInput,
	extent: BELT_EXTENT,
	place: (u, v) => [8 + 8 * u, 35 + 6 * v],
	lines: Array.from({ length: 10 }, (_, line) => {
		const y = BELT_EXTENT.minY + ((line + 0.5) / 10) * (BELT_EXTENT.maxY - BELT_EXTENT.minY);
		const kx = KM * Math.cos((y * Math.PI) / 180);
		return {
			at: (km) => [BELT_EXTENT.minX + km / kx, y],
			length: (BELT_EXTENT.maxX - BELT_EXTENT.minX) * kx
		};
	})
};

const onPlanet: BeltWorld = {
	input: planetBeltInput,
	extent: { minX: -180, minY: -90, maxX: 180, maxY: 90 },
	place: (u, v) => {
		const y = -10 + 88 * v;
		return [PLANET_BELT_LONGITUDE + (6 * (u - 0.5)) / Math.cos((y * Math.PI) / 180), y];
	},
	lines: [
		// Along the belt and over the edge between two faces, where a parallel
		// would run out of the belt; over the pole; and round it.
		[34, 10, 47, 11],
		[38, 30, 47, 38],
		[42, 32, 37, 41],
		[30, 45, 50, 47],
		[25, 60, 55, 62],
		[40, 86, -140, 86],
		[0, 88, 80, 87],
		[-50, 88.5, 130, 88.5]
	].map(([ax, ay, bx, by]) => {
		const from = placeOf(ax!, ay!, [0, 0, 0]);
		const to = placeOf(bx!, by!, [0, 0, 0]);
		return {
			at: (km) => towards(from, to, km),
			length: Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
		};
	})
};

describe.each([
	['a bounded world', onMap],
	['a planet', onPlanet]
])('mountain elevation from the skeleton of %s', (_name, world) => {
	beforeAll(() => {
		input = world.input();
		output = generateSkeleton(input);
		const graphs = skeletonGraphs(output);
		curves = skeletonCurves(graphs.valleys, graphs.ridges);
		terrain = skeletonTerrain(input);
		prepared = prepareSkeleton(curves, { extent: world.extent, seed: input.seed, variation: 0.75 });
	});

	it('does not depend on the order valleys are taken in', () => {
		const other = prepareSkeleton(reversed(curves), {
			extent: world.extent,
			seed: input.seed,
			variation: 0.75
		});
		let carved = 0;
		for (let k = 0; k < 4000; k++) {
			const [x, y] = world.place((k * 0.618034) % 1, (k * 0.7548777) % 1);
			const a = elevation(prepared, x, y);
			// To a micrometre: eased places sum their stretches in the order
			// the index holds them, which rounds a little differently.
			expect(elevation(other, x, y)).toBeCloseTo(a, 6);
			const { target, base } = landAt(x, y);
			if (a < base + 0.5 * (target - base)) carved++;
		}
		// The samples do cross valleys.
		expect(carved).toBeGreaterThan(250);
	});

	it('has no steps, on the inside of bends or between two ridges', () => {
		// Lines across the belt, sampled every 25 m: where neighbours differ
		// much, the gap is halved down to a millimetre. Steep ground then
		// differs by centimetres; a step keeps its height.
		const steps: string[] = [];
		let large = 0;
		const step = 0.025;
		for (const { at, length } of world.lines) {
			let prev = elevation(prepared, ...at(0));
			for (let km = step; km < length; km += step) {
				const e = elevation(prepared, ...at(km));
				if (Math.abs(e - prev) > 20) {
					large++;
					let a = km - step;
					let b = km;
					let ea = prev;
					let eb = e;
					for (let k = 0; k < 15; k++) {
						const m = (a + b) / 2;
						const em = elevation(prepared, ...at(m));
						if (Math.abs(em - ea) > Math.abs(eb - em)) {
							b = m;
							eb = em;
						} else {
							a = m;
							ea = em;
						}
					}
					if (Math.abs(eb - ea) > 2) {
						steps.push(`${at(a).map((v) => v.toFixed(5))}: ${(eb - ea).toFixed(1)} m`);
					}
				}
				prev = e;
			}
		}
		// The lines do cross steep ground.
		expect(large).toBeGreaterThan(50);
		expect(steps).toEqual([]);
	});

	it('lays the beds on the valleys’ profiles', () => {
		const v = output.valleys;
		const misses: number[] = [];
		let checked = 0;
		for (let a = 0; a < v.count; a++) {
			if (v.outlet[a] || v.down[a]! < 0) continue;
			const x = v.x[a]!;
			const y = v.y[a]!;
			const { target, base } = landAt(x, y);
			const relief = target - base;
			if (relief < 1000) continue;
			checked++;
			const error = Math.abs(elevation(prepared, x, y) - v.z[a]!) / relief;
			if (error > 0.02) misses.push(error);
		}
		expect(checked).toBeGreaterThan(2000);
		// Only where a lower valley's floor passes over another's anchor, as
		// at a confluence, may the elevation there be lower.
		expect(misses.length / checked).toBeLessThan(0.05);
	});

	it('shapes the two walls of a valley differently', () => {
		const lines = prepared.valleys;
		const correlations: number[] = [];
		for (let c = 0; c < curves.valleys.order.length; c++) {
			if (curves.valleys.order[c]! < 2) continue;
			const first = lines.curveFirst[c]!;
			const last = lines.curveFirst[c + 1]! - 1;
			if (lines.along[last]! < 25) continue;
			const left: number[] = [];
			const right: number[] = [];
			for (let j = first + 1; j < last; j++) {
				const y = lines.y[j]!;
				// Offsets in longitude and latitude, which a pole is too near for.
				if (Math.abs(y) > 80) continue;
				const kx = KM * Math.cos((y * Math.PI) / 180);
				const tx = (lines.x[j + 1]! - lines.x[j - 1]!) * kx;
				const ty = (lines.y[j + 1]! - lines.y[j - 1]!) * KM;
				const length = Math.hypot(tx, ty);
				const distance = lines.floor![j]! + 0.5 * lines.wall![j]!;
				const nx = (-ty / length) * distance;
				const ny = (tx / length) * distance;
				left.push(elevation(prepared, lines.x[j]! + nx / kx, y + ny / KM));
				right.push(elevation(prepared, lines.x[j]! - nx / kx, y - ny / KM));
			}
			if (left.length > 20) correlations.push(correlation(detrend(left), detrend(right)));
		}
		expect(correlations.length).toBeGreaterThan(10);
		const mean = correlations.reduce((sum, r) => sum + r, 0) / correlations.length;
		expect(mean).toBeLessThan(0.5);
	});

	it('follows the plain spline through the anchors at variation 0', () => {
		const plain = prepareSkeleton(curves, {
			extent: world.extent,
			seed: input.seed,
			variation: 0
		});
		const bent = prepared;
		for (const [skeleton, expectOnSpline] of [
			[plain, true],
			[bent, false]
		] as const) {
			let off = 0;
			let samples = 0;
			const set = curves.valleys;
			// On a planet the spline runs through the anchors' places in space.
			const { space } = skeleton.valleys;
			const anchorsAt = space ? inSpace(set) : [set.x, set.y];
			const samplesAt = space
				? [space.x, space.y, space.z]
				: [skeleton.valleys.x, skeleton.valleys.y];
			const near = space ? 1e-6 : 0;
			for (let c = 0; c < 300; c++) {
				const anchors = set.offsets[c + 1]! - set.offsets[c]!;
				const first = skeleton.valleys.curveFirst[c]!;
				const last = skeleton.valleys.curveFirst[c + 1]! - 1;
				// The samples between anchors i and i + 1 are the spline at k / m.
				const anchorSamples: number[] = [first];
				for (let j = first + 1; j <= last; j++) {
					const a = set.offsets[c]! + anchorSamples.length;
					if (
						a < set.offsets[c + 1]! &&
						samplesAt.every((values, k) => Math.abs(values[j]! - anchorsAt[k]![a]!) <= near)
					) {
						anchorSamples.push(j);
					}
				}
				expect(anchorSamples.length).toBe(anchors);
				for (let i = 0; i + 1 < anchors; i++) {
					const from = anchorSamples[i]!;
					const m = anchorSamples[i + 1]! - from;
					const p = (k: number) => set.offsets[c]! + Math.max(0, Math.min(anchors - 1, k));
					for (let k = 0; k < m; k++) {
						const t = k / m;
						const on = anchorsAt.map((values) =>
							catmullRom(values, p(i - 1), p(i), p(i + 1), p(i + 2), t)
						);
						// Brought back to the ground, where it runs through space.
						const scale = space ? RADIUS_KM / Math.hypot(...on) : 1;
						samples++;
						const off3 = samplesAt.map((values, d) => values[from + k]! - on[d]! * scale);
						if (Math.hypot(...off3) > (space ? 1e-6 : 1e-9)) off++;
					}
				}
			}
			expect(samples).toBeGreaterThan(1000);
			if (expectOnSpline) expect(off).toBe(0);
			else expect(off / samples).toBeGreaterThan(0.5);
		}
	});

	it('widens floors and walls with the area drained', () => {
		const trunk = valleyWidths(2000);
		expect(trunk.floor).toBeCloseTo(0.45, 5);
		expect(trunk.wall).toBeCloseTo(9, 5);
		// As the lab's narrowest side valleys: about a third of the trunk's
		// floor and under half its walls, draining a hundredth of its area.
		expect(valleyWidths(20).floor).toBeLessThan(0.25);
		expect(valleyWidths(20).wall).toBeLessThan(trunk.wall / 2);
		expect(valleyWidths(200).floor).toBeGreaterThan(valleyWidths(20).floor);
	});
});

/** The anchors' places in space, a list for each direction. */
function inSpace(set: { x: Float64Array; y: Float64Array }): Float64Array[] {
	const out = [0, 1, 2].map(() => new Float64Array(set.x.length));
	for (let a = 0; a < set.x.length; a++) {
		placeOf(set.x[a]!, set.y[a]!, [0, 0, 0]).forEach((value, k) => (out[k]![a] = value));
	}
	return out;
}

function catmullRom(
	values: Float64Array,
	ia: number,
	ib: number,
	ic: number,
	id: number,
	t: number
): number {
	const a = values[ia]!;
	const b = values[ib]!;
	const c = values[ic]!;
	const d = values[id]!;
	return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (-a + 3 * b - 3 * c + d)));
}

/** What is left of a profile once its trend over about 5 km is taken away. */
function detrend(values: number[]): number[] {
	const half = 5;
	return values.map((value, i) => {
		let sum = 0;
		let n = 0;
		for (let k = Math.max(0, i - half); k <= Math.min(values.length - 1, i + half); k++) {
			sum += values[k]!;
			n++;
		}
		return value - sum / n;
	});
}

function correlation(a: number[], b: number[]): number {
	const n = a.length;
	const ma = a.reduce((s, v) => s + v, 0) / n;
	const mb = b.reduce((s, v) => s + v, 0) / n;
	let ab = 0;
	let aa = 0;
	let bb = 0;
	for (let i = 0; i < n; i++) {
		ab += (a[i]! - ma) * (b[i]! - mb);
		aa += (a[i]! - ma) ** 2;
		bb += (b[i]! - mb) ** 2;
	}
	return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}
