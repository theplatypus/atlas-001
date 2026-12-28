import { beforeAll, describe, expect, it } from 'vitest';
import {
	buildSkeleton,
	generateSkeleton,
	MAX_ANCHORS
} from '../../src/lib/world/skeleton/generate.js';
import type { SkeletonBuild } from '../../src/lib/world/skeleton/generate.js';
import {
	computeDomain,
	DOMAIN_THRESHOLD,
	INSIDE,
	OUTSIDE,
	RING
} from '../../src/lib/world/skeleton/domain.js';
import { chooseSpacing, latticePoints } from '../../src/lib/world/skeleton/points.js';
import { groundKm, offsetKm } from '../../src/lib/world/skeleton/graph.js';
import { placeOf } from '../../src/lib/world/skeleton/space.js';
import { cross, dot, lonLatOf } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import type { Vector } from '../../src/lib/world/geometry/sphericalVoronoi.js';
import { latitudeSnowline } from '../../src/lib/world/generation/snowline.js';
import { iceBalance } from '../../src/lib/world/skeleton/massBalance.js';
import { preclimateSampler } from '../../src/lib/world/skeleton/preclimate.js';
import { ICE_FLOOR } from '../../src/lib/world/skeleton/relief.js';
import type {
	SkeletonInput,
	SkeletonOutput,
	SkeletonValleys
} from '../../src/lib/world/skeleton/types.js';
import {
	BELT_EXTENT,
	BELT_LATITUDE,
	beltInput,
	directionShares,
	PLANET_BELT_LONGITUDE,
	planetBeltInput,
	presetInput
} from './helpers/skeletonFixtures.js';

const cellKey = (cell: Int32Array, i: number): string =>
	`${cell[3 * i]}_${cell[3 * i + 1]}_${cell[3 * i + 2]}`;

/** The belt of a bounded world, and one that crosses a planet's faces and its pole. */
const BELTS = [
	{
		name: 'a bounded world',
		make: beltInput,
		/** How far a place is from the belt's middle line, degrees. */
		beside: (_x: number, y: number) => Math.abs(y - BELT_LATITUDE)
	},
	{
		name: 'a planet',
		make: planetBeltInput,
		beside: (x: number, y: number) => {
			const turn = ((x - PLANET_BELT_LONGITUDE) * Math.PI) / 180;
			const aside = Math.cos((y * Math.PI) / 180) * Math.abs(Math.sin(turn));
			return (Math.asin(aside) * 180) / Math.PI;
		}
	}
];

const topOrder = (valleys: SkeletonValleys): number => {
	let top = 0;
	for (let a = 0; a < valleys.count; a++) top = Math.max(top, valleys.order[a]!);
	return top;
};

const median = (values: number[]): number => {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)] ?? NaN;
};

describe('skeleton points', () => {
	it('are the same for the same input', () => {
		const a = buildSkeleton(beltInput()).points!;
		const b = buildSkeleton(beltInput()).points!;
		expect(a.count).toBeGreaterThan(1000);
		expect(Array.from(b.x)).toEqual(Array.from(a.x));
		expect(Array.from(b.y)).toEqual(Array.from(a.y));
		expect(Array.from(b.cell)).toEqual(Array.from(a.cell));
	});

	it('keep their place when the density changes elsewhere', () => {
		const base = beltInput({ params: { pointBudget: 1_000_000 } });
		// A second belt far to the north changes the density there only.
		const changed = beltInput({
			params: { pointBudget: 1_000_000 },
			upliftAt: (x, y) =>
				0.6 * Math.exp(-(((y - BELT_LATITUDE) / 1.6) ** 2)) +
				(x > 16 ? 0.6 * Math.exp(-(((y - 44.5) / 0.8) ** 2)) : 0)
		});
		const a = buildSkeleton(base);
		const b = buildSkeleton(changed);
		expect(b.spacing!.spacingKm).toBe(a.spacing!.spacingKm);
		const where = new Map<string, [number, number]>();
		for (let i = 0; i < b.points!.count; i++) {
			where.set(cellKey(b.points!.cell, i), [b.points!.x[i]!, b.points!.y[i]!]);
		}
		let compared = 0;
		for (let i = 0; i < a.points!.count; i++) {
			if (a.points!.y[i]! > 41) continue; // the changed part of the world
			const other = where.get(cellKey(a.points!.cell, i));
			expect(other).toBeDefined();
			expect(other).toEqual([a.points!.x[i], a.points!.y[i]]);
			compared++;
		}
		expect(compared).toBeGreaterThan(1000);
	});

	it('resolve a region finely and keep a planet within the budget', async () => {
		const region = await presetInput('region');
		const regionBuild = buildSkeleton(region);
		expect(regionBuild.spacing!.spacingKm).toBeLessThanOrEqual(5);
		const planet = await presetInput('planet');
		const domain = computeDomain(
			buildSkeleton({ ...planet, params: { ...planet.params, pointBudget: 1 } }).prepared
		);
		const spacing = chooseSpacing(domain, planet.params.pointBudget);
		const points = latticePoints(domain, 1, spacing);
		expect(points.count).toBeLessThanOrEqual(120_000);
		expect(points.count).toBeGreaterThan(20_000);
	});
});

describe('skeleton graph', () => {
	let build: SkeletonBuild;
	beforeAll(() => {
		build = buildSkeleton(beltInput());
	});

	it('gives every point neighbours', () => {
		const { graph } = build;
		for (let i = 0; i < graph!.count; i++) {
			expect(graph!.offsets[i + 1]! - graph!.offsets[i]!).toBeGreaterThan(0);
		}
	});

	it('puts outlets only at the domain edge, the sea or the world edge', () => {
		const { points, fields, domain } = build;
		const extent = BELT_EXTENT;
		for (let i = 0; i < points!.count; i++) {
			if (!fields!.outlet[i]) continue;
			const edge = points!.spacingKm[i]! / 111.32;
			const nearEdge =
				points!.x[i]! - extent.minX < edge ||
				extent.maxX - points!.x[i]! < edge ||
				points!.y[i]! - extent.minY < edge ||
				extent.maxY - points!.y[i]! < edge;
			expect(points!.ring[i] === 1 || nearEdge).toBe(true);
		}
		expect(domain.cls.some((c) => c === RING)).toBe(true);
	});

	it('takes the strike square to the uplift gradient', () => {
		const { points, fields } = build;
		let checked = 0;
		for (let i = 0; i < points!.count; i++) {
			if (fields!.coherence[i]! < 0.5) continue;
			// The belt runs east-west: its strike is along x.
			expect(Math.abs(fields!.strikeX[i]!)).toBeGreaterThan(0.95);
			checked++;
		}
		expect(checked).toBeGreaterThan(1000);
	});
});

describe.each(BELTS)('stream power on the skeleton graph of $name', ({ name, make }) => {
	it('drains every point to an outlet', () => {
		const { drainage, graph } = buildSkeleton(make());
		const n = graph!.count;
		let stranded = 0;
		for (let i = 0; i < n; i++) {
			let p = i;
			let steps = 0;
			while (p >= 0 && !drainage!.outlet[p] && steps <= n) {
				p = drainage!.receiver[p]!;
				steps++;
			}
			if (p < 0 || !drainage!.outlet[p]) stranded++;
		}
		expect(stranded).toBe(0);
	});

	it('gives the same skeleton twice', () => {
		const a = generateSkeleton(make());
		const b = generateSkeleton(make());
		expect(Array.from(b.valleys.cell)).toEqual(Array.from(a.valleys.cell));
		expect(Array.from(b.valleys.z)).toEqual(Array.from(a.valleys.z));
		expect(Array.from(b.ridges.cells)).toEqual(Array.from(a.ridges.cells));
	});

	it('runs the long valleys along the belt and the tributaries across it', () => {
		const free = generateSkeleton(make({ params: { strikeAlignment: 0 } }));
		const aligned = generateSkeleton(make({ params: { strikeAlignment: 0.5 } }));
		const shares = (valleys: SkeletonValleys, keep: (order: number) => boolean) =>
			name === 'a planet'
				? directionShares(
						valleys,
						keep,
						(y, x) => y > -10 && y < 75 && Math.abs(x - PLANET_BELT_LONGITUDE) < 1.5,
						true
					)
				: directionShares(valleys, keep);
		const longFree = shares(free.valleys, (o) => o >= topOrder(free.valleys) - 1);
		const longAligned = shares(aligned.valleys, (o) => o >= topOrder(aligned.valleys) - 1);
		// Without alignment the trunks have no preference for the belt.
		expect(longFree.along).toBeLessThan(0.4);
		expect(longAligned.along).toBeGreaterThan(longFree.along + 0.2);
		const tributaries = shares(aligned.valleys, (o) => o === 1);
		expect(tributaries.across).toBeGreaterThan(tributaries.along);
	});
});

describe.each(BELTS)('skeleton elevations of $name', ({ make, beside }) => {
	it('puts the highest crest at the strongest uplift, under the ceiling', () => {
		const input = make();
		const build = buildSkeleton(input);
		const { ridges } = build.extracted;
		let top = -1;
		for (let a = 0; a < ridges.count; a++) if (top < 0 || ridges.z[a]! > ridges.z[top]!) top = a;
		let highestTarget = 0;
		for (let i = 0; i < build.points!.count; i++) {
			highestTarget = Math.max(highestTarget, build.fields!.target[i]!);
		}
		expect(ridges.z[top]!).toBeLessThanOrEqual(input.heightParams.maxElevation);
		expect(ridges.z[top]!).toBeGreaterThanOrEqual(0.9 * highestTarget);
		expect(beside(ridges.x[top]!, ridges.y[top]!)).toBeLessThan(1.6);
	});

	it('cuts deeper valleys with more erosion, keeping the crests', () => {
		const depths = (erosion: number): { depth: number; crest: number } => {
			const build = buildSkeleton(make({ params: { erosion, glaciation: 0 } }));
			const cut: number[] = [];
			const valleys = build.extracted.valleys;
			let crest = 0;
			for (let a = 0; a < build.extracted.ridges.count; a++) {
				crest = Math.max(crest, build.extracted.ridges.z[a]!);
			}
			for (let i = 0; i < build.points!.count; i++) {
				if (build.drainage!.outlet[i]) continue;
				cut.push(build.fields!.target[i]! - build.z![i]!);
			}
			void valleys;
			return { depth: median(cut), crest };
		};
		const low = depths(0.5);
		const high = depths(1.5);
		expect(high.depth).toBeGreaterThan(low.depth);
		expect(Math.abs(high.crest - low.crest)).toBeLessThanOrEqual(0.1 * 7000);
	});

	it('cuts nothing at erosion 0', () => {
		const build = buildSkeleton(make({ params: { erosion: 0, glaciation: 0 } }));
		for (let i = 0; i < build.points!.count; i++) {
			if (build.drainage!.outlet[i]) continue;
			expect(build.z![i]).toBe(build.fields!.target[i]);
		}
	});
});

describe.each(BELTS)('the valley tree and the ridges of $name', ({ make, beside }) => {
	let output: SkeletonOutput;
	let build: SkeletonBuild;
	beforeAll(() => {
		build = buildSkeleton(make({ params: { glaciation: 0 } }));
		output = generateSkeleton(make({ params: { glaciation: 0 } }));
	});

	it('leads every valley to an outlet', () => {
		const { valleys } = output;
		for (let a = 0; a < valleys.count; a++) {
			let p = a;
			let steps = 0;
			while (valleys.down[p]! >= 0) {
				p = valleys.down[p]!;
				expect(++steps).toBeLessThanOrEqual(valleys.count);
			}
			expect(valleys.outlet[p]).toBe(1);
		}
	});

	it('runs water downhill and gathers it downstream without ice', () => {
		const { valleys } = output;
		for (let a = 0; a < valleys.count; a++) {
			const d = valleys.down[a]!;
			if (d < 0) continue;
			expect(valleys.z[d]!).toBeLessThanOrEqual(valleys.z[a]!);
			expect(valleys.area[d]!).toBeGreaterThanOrEqual(valleys.area[a]!);
		}
	});

	it('shares confluences between the valleys that meet there', () => {
		const { valleys } = output;
		const inflows = new Map<number, Set<number>>();
		for (let a = 0; a < valleys.count; a++) {
			const d = valleys.down[a]!;
			if (d < 0 || valleys.outlet[d]) continue;
			const set = inflows.get(d) ?? new Set<number>();
			set.add(valleys.stem[a]!);
			inflows.set(d, set);
		}
		const confluences = [...inflows.values()].filter((stems) => stems.size >= 2);
		expect(confluences.length).toBeGreaterThan(50);
	});

	it('stands every ridge above the valleys beside it', () => {
		const { valleys, ridges } = output;
		const reach = 2 * output.spacingKm;
		let compared = 0;
		for (let r = 0; r < ridges.count; r++) {
			for (let a = 0; a < valleys.count; a++) {
				if (Math.abs(valleys.y[a]! - ridges.y[r]!) * 111.32 > reach) continue;
				if (groundKm(ridges.x[r]!, ridges.y[r]!, valleys.x[a]!, valleys.y[a]!) > reach) continue;
				expect(ridges.z[r]!).toBeGreaterThan(valleys.z[a]!);
				compared++;
			}
		}
		expect(compared).toBeGreaterThan(100);
	});

	it('separates the catchments of different valleys', () => {
		const { valleys, ridges } = output;
		const nearest = (x: number, y: number): number => {
			let best = -1;
			let bestD = Infinity;
			for (let a = 0; a < valleys.count; a++) {
				if (valleys.outlet[a] || Math.abs(valleys.y[a]! - y) > 1) continue;
				const d = groundKm(x, y, valleys.x[a]!, valleys.y[a]!);
				if (d < bestD) {
					bestD = d;
					best = a;
				}
			}
			return best;
		};
		let different = 0;
		let total = 0;
		for (let l = 0; l < ridges.links.length; l += 2) {
			const p = ridges.links[l]!;
			const q = ridges.links[l + 1]!;
			const from = placeOf(ridges.x[p]!, ridges.y[p]!, [0, 0, 0]);
			const to = placeOf(ridges.x[q]!, ridges.y[q]!, [0, 0, 0]);
			const middle: Vector = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
			const square = cross(middle, [to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
			const length = Math.sqrt(dot(square, square));
			if (length === 0) continue;
			// A step either side, square to the ridge.
			const beside = (km: number): [number, number] =>
				lonLatOf([
					middle[0] + (square[0] / length) * km,
					middle[1] + (square[1] / length) * km,
					middle[2] + (square[2] / length) * km
				]);
			const left = nearest(...beside(output.spacingKm));
			const right = nearest(...beside(-output.spacingKm));
			if (left < 0 || right < 0) continue;
			total++;
			if (valleys.stem[left] !== valleys.stem[right]) different++;
		}
		expect(total).toBeGreaterThan(100);
		expect(different / total).toBeGreaterThan(0.75);
	});

	it('stores only valleys and ridges on mountain ground', () => {
		expect(build.extracted.valleys.count).toBe(output.valleys.count);
		for (let a = 0; a < output.ridges.count; a++) {
			expect(beside(output.ridges.x[a]!, output.ridges.y[a]!)).toBeLessThan(5);
		}
	});
});

describe('the skeleton domain', () => {
	it('holds all land a belt raises by more than 1,000 m, and no anchor beyond its margin', async () => {
		const build = buildSkeleton(await presetInput('region'));
		const { prepared, domain } = build;
		let raised = 0;
		for (let i = 0; i < prepared.mask.length; i++) {
			if (prepared.mask[i]! < 0.5) continue;
			const belt = prepared.terrain.mountainBound(prepared.tectonics![i]!, 0, 0);
			if (belt <= 1000) continue;
			raised++;
			expect(domain.cls[i], `cell ${i}`).toBe(INSIDE);
		}
		expect(raised).toBeGreaterThan(1000);
		// Ridges lie on the core or its margin. Valleys run on to their outlets
		// on the ring of cells beyond, where they leave for the plains: points
		// are jittered within their own lattice, so within a cell of it.
		const outside: string[] = [];
		const { valleys, ridges } = build.extracted;
		const nearDomain = (cell: number): boolean => {
			const row = Math.floor(cell / domain.grid.columns);
			const col = cell - row * domain.grid.columns;
			for (let dr = -1; dr <= 1; dr++) {
				for (let dc = -1; dc <= 1; dc++) {
					const r = row + dr;
					const c = col + dc;
					if (r < 0 || r >= domain.grid.rows || c < 0 || c >= domain.grid.columns) continue;
					if (domain.cls[r * domain.grid.columns + c] !== OUTSIDE) return true;
				}
			}
			return false;
		};
		let onRing = 0;
		for (let a = 0; a < valleys.count; a++) {
			const cell = domain.grid.cellAt(valleys.x[a]!, valleys.y[a]!);
			if (domain.cls[cell] !== INSIDE) onRing++;
			if (!nearDomain(cell)) outside.push(`valley ${a}`);
		}
		expect(onRing / valleys.count).toBeLessThan(0.05);
		for (let a = 0; a < ridges.count; a++) {
			if (domain.cls[domain.grid.cellAt(ridges.x[a]!, ridges.y[a]!)] !== INSIDE) {
				outside.push(`ridge ${a}`);
			}
		}
		expect(valleys.count).toBeGreaterThan(1000);
		expect(outside).toEqual([]);
		// The core is the land mountains raise by more than the threshold.
		let core = 0;
		for (let i = 0; i < prepared.mask.length; i++) {
			if (prepared.mask[i]! >= 0.5 && domain.bound[i]! > DOMAIN_THRESHOLD) core++;
		}
		expect(core).toBe(domain.coreCells);
	});

	it('is empty, and so is the skeleton, without the plates', async () => {
		const input = await presetInput('region');
		const flat = { ...input, heightParams: { ...input.heightParams, tectonicInfluence: 0 } };
		expect(buildSkeleton(flat).domain.coreCells).toBe(0);
		const output = generateSkeleton(flat);
		expect(output.valleys.count).toBe(0);
		expect(output.ridges.count).toBe(0);
	});
});

describe('skeleton density', () => {
	it("spaces a region's first-order valleys finely", async () => {
		const build = buildSkeleton(await presetInput('region'));
		const valleys = build.extracted.valleys;
		// Inside the belts: anchors on the most mountainous points.
		const weight = new Map<string, number>();
		for (let i = 0; i < build.points!.count; i++) {
			weight.set(cellKey(build.points!.cell, i), build.points!.weight[i]!);
		}
		const firsts: number[] = [];
		for (let a = 0; a < valleys.count; a++) {
			if (valleys.order[a] !== 1 || valleys.outlet[a]) continue;
			if ((weight.get(cellKey(valleys.cell, a)) ?? 0) < 0.5) continue;
			firsts.push(a);
		}
		// Segments of first-order valleys, bucketed; then, from each anchor,
		// the nearest segment of another first-order valley.
		const size = 0.25;
		const buckets = new Map<string, number[]>();
		const key = (x: number, y: number): string => `${Math.floor(x / size)},${Math.floor(y / size)}`;
		for (const a of firsts) {
			const d = valleys.down[a]!;
			if (d < 0) continue;
			for (const k of new Set([
				key(valleys.x[a]!, valleys.y[a]!),
				key(valleys.x[d]!, valleys.y[d]!)
			])) {
				const list = buckets.get(k) ?? [];
				list.push(a);
				buckets.set(k, list);
			}
		}
		const gaps: number[] = [];
		for (const a of firsts) {
			let best = Infinity;
			const bx = Math.floor(valleys.x[a]! / size);
			const by = Math.floor(valleys.y[a]! / size);
			for (let i = -1; i <= 1; i++) {
				for (let j = -1; j <= 1; j++) {
					for (const b of buckets.get(`${bx + i},${by + j}`) ?? []) {
						if (valleys.stem[b] === valleys.stem[a]) continue;
						const d = valleys.down[b]!;
						const [ux, uy] = offsetKm(valleys.x[a]!, valleys.y[a]!, valleys.x[b]!, valleys.y[b]!);
						const [vx, vy] = offsetKm(valleys.x[a]!, valleys.y[a]!, valleys.x[d]!, valleys.y[d]!);
						const ex = vx - ux;
						const ey = vy - uy;
						const len2 = ex * ex + ey * ey;
						const t = len2 > 0 ? Math.max(0, Math.min(1, -(ux * ex + uy * ey) / len2)) : 0;
						best = Math.min(best, Math.hypot(ux + t * ex, uy + t * ey));
					}
				}
			}
			if (best < Infinity) gaps.push(best);
		}
		expect(gaps.length).toBeGreaterThan(1000);
		expect(median(gaps)).toBeLessThanOrEqual(8);
	});

	it('keeps a planet within its anchor cap', async () => {
		const input = await presetInput('planet');
		expect(input.heightParams.maxElevation).toBe(7000);
		const output = generateSkeleton(input);
		expect(output.valleys.count + output.ridges.count).toBeLessThanOrEqual(MAX_ANCHORS);
		expect(output.valleys.count).toBeGreaterThan(5000);
		// The hardest collision holds the highest crest: under the ceiling, within 10% of it.
		let highest = 0;
		for (let a = 0; a < output.ridges.count; a++) highest = Math.max(highest, output.ridges.z[a]!);
		expect(highest).toBeLessThanOrEqual(7000);
		expect(highest).toBeGreaterThanOrEqual(0.9 * 7000);
	});
});

describe.each(['latitude', 'climate'] as const)(
	'glaciers on the skeleton, snowline by %s',
	(snowline) => {
		// A belt far enough north for its valleys to reach above the snowline.
		const north = (glaciation: number, maxElevation = 7000): SkeletonInput =>
			beltInput({
				params: { glaciation, snowline },
				climate: {},
				height: { maxElevation },
				extent: { minX: 0, minY: 55, maxX: 24, maxY: 71 },
				upliftAt: (_x, y) => 0.6 * Math.exp(-(((y - 63) / 1.6) ** 2))
			});

		it('turns valleys ice runs through into lower troughs, all those above the snowline', () => {
			const iced = generateSkeleton(north(1));
			const bare = generateSkeleton(north(0));
			const climate = preclimateSampler(buildSkeleton(north(0)).preclimate!);
			const here = { mean: 0, warmest: 0, coldest: 0, lapse: 0, rainfall: 0 };
			const aboveSnowline = (x: number, y: number, z: number): boolean =>
				snowline === 'latitude'
					? z > latitudeSnowline(y)
					: iceBalance(climate.at(x, y, here), z) > 0;
			expect(Array.from(iced.valleys.cell)).toEqual(Array.from(bare.valleys.cell));
			let full = 0;
			let troughs = 0;
			for (let a = 0; a < iced.valleys.count; a++) {
				if (iced.valleys.order[a]! < 2 || iced.valleys.outlet[a]) continue;
				expect(iced.valleys.z[a]!).toBeLessThanOrEqual(bare.valleys.z[a]!);
				// Enough ice for a floor half as wide again: a trough, its bed lowered.
				if (iced.valleys.glacial[a]! >= 0.625 && bare.valleys.z[a]! > ICE_FLOOR) {
					full++;
					if (iced.valleys.z[a]! < bare.valleys.z[a]!) troughs++;
				}
				if (aboveSnowline(iced.valleys.x[a]!, iced.valleys.y[a]!, bare.valleys.z[a]!)) {
					expect(iced.valleys.glacial[a]!).toBeGreaterThan(0);
				}
			}
			expect(full).toBeGreaterThan(20);
			expect(troughs / full).toBeGreaterThanOrEqual(0.99);
			expect(bare.valleys.glacial.every((g) => g === 0)).toBe(true);
		});

		it('leaves basins where glaciers ended, and none without ice', () => {
			const basins = (output: SkeletonOutput): number => {
				let count = 0;
				for (let a = 0; a < output.valleys.count; a++) {
					const d = output.valleys.down[a]!;
					if (d >= 0 && output.valleys.z[a]! < output.valleys.z[d]!) count++;
				}
				return count;
			};
			expect(basins(generateSkeleton(north(1)))).toBeGreaterThan(0);
			expect(basins(generateSkeleton(north(0)))).toBe(0);
		});

		it('changes nothing where no valley reaches the snowline', () => {
			const low = (glaciation: number): SkeletonInput =>
				beltInput({
					params: { glaciation, snowline },
					climate: {},
					height: { maxElevation: 2500, baseRelief: 800 }
				});
			const iced = generateSkeleton(low(1));
			const bare = generateSkeleton(low(0));
			expect(Array.from(iced.valleys.z)).toEqual(Array.from(bare.valleys.z));
			expect(Array.from(iced.valleys.glacial)).toEqual(Array.from(bare.valleys.glacial));
		});
	}
);
