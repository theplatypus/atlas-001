import { hashInts } from './hash.js';
import { INSIDE, KM_PER_DEGREE, OUTSIDE, RING, cellAt, sampleGrid } from './domain.js';
import type { SkeletonDomain } from './domain.js';
import { spansGlobe } from '../model/types.js';

/** No skeleton is finer than this many km between points. */
export const MIN_SPACING_KM = 4.5;
/** Spacings come from a ladder, so small changes elsewhere do not move every point. */
const SPACING_STEPS = 2;
/** Most halvings of density between the finest points and the domain's edge. */
const MAX_LEVELS = 4;
/** How far a point may stray from its lattice cell's centre, as a share of the cell. */
const JITTER = 0.8;

/**
 * The skeleton's points: one per lattice cell that the density chooses.
 *
 * Level `l` of the lattice has cells `spacing · 2^l` degrees tall, in bands
 * of latitude, each band cut into whole cells round the globe at that size
 * scaled by the cosine of its latitude. A cell `(l, i, j)` holds a point when
 * the density at its centre asks for level `l` there; the point's place in
 * the cell is hashed from the seed and the cell alone. So a point's id and
 * position depend on nothing but the density where it is.
 */
export interface LatticePoints {
	count: number;
	x: Float64Array;
	y: Float64Array;
	/** Level, i, j per point. */
	cell: Int32Array;
	/** The point's share of the ground, km²: its lattice cell's area. */
	areaKm2: Float64Array;
	/** The local spacing, km. */
	spacingKm: Float64Array;
	/** In the ring around the domain: an outlet. */
	ring: Uint8Array;
	/** How mountainous the ground is, 0 to 1. */
	weight: Float32Array;
}

export interface LatticeSpacing {
	/** Finest spacing, km. */
	spacingKm: number;
	/** Coarsest level, at the domain's edge. */
	maxLevel: number;
	/** Points expected. */
	estimate: number;
}

/** The coarsest level at a finest spacing: about two height cells at the domain's edge. */
function maxLevelFor(domain: SkeletonDomain, spacingKm: number): number {
	const cellKm = ((domain.extent.maxY - domain.extent.minY) / domain.height) * KM_PER_DEGREE;
	return Math.max(0, Math.min(MAX_LEVELS, Math.round(Math.log2((2 * cellKm) / spacingKm))));
}

/** The level a cell of the height grid asks for, from its weight. */
function levelFor(weight: number, maxLevel: number): number {
	return Math.max(0, Math.min(maxLevel, Math.round(maxLevel * (1 - weight))));
}

/**
 * The finest spacing whose points fit the budget: the first step of the
 * ladder `MIN_SPACING_KM · 2^(k / SPACING_STEPS)` whose expected count is
 * within it.
 */
export function chooseSpacing(domain: SkeletonDomain, budget: number): LatticeSpacing {
	const { width, height, cls, weight, rowAreaKm2 } = domain;
	// The expected count is a sum over cells of area / (spacing · 2^level)²,
	// and the levels depend on the spacing only through the coarsest one:
	// one sum per coarsest level serves every spacing that has it.
	const sums = new Map<number, number>();
	const sumFor = (maxLevel: number): number => {
		const known = sums.get(maxLevel);
		if (known !== undefined) return known;
		let sum = 0;
		for (let row = 0; row < height; row++) {
			const area = rowAreaKm2[row]!;
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				const c = cls[i]!;
				if (c === OUTSIDE) continue;
				const level = c === RING ? maxLevel : levelFor(weight[i]!, maxLevel);
				sum += area / (1 << (2 * level));
			}
		}
		sums.set(maxLevel, sum);
		return sum;
	};
	for (let k = 0; ; k++) {
		const spacingKm = MIN_SPACING_KM * Math.pow(2, k / SPACING_STEPS);
		const maxLevel = maxLevelFor(domain, spacingKm);
		const estimate = sumFor(maxLevel) / (spacingKm * spacingKm);
		if (estimate <= Math.max(1, budget) || k > 40) return { spacingKm, maxLevel, estimate };
	}
}

/** The points of the lattice the domain asks for. */
export function latticePoints(
	domain: SkeletonDomain,
	seedWord: number,
	spacing: LatticeSpacing
): LatticePoints {
	const { extent } = domain;
	const globe = spansGlobe(extent);
	const spacingDeg = spacing.spacingKm / KM_PER_DEGREE;
	const xs: number[] = [];
	const ys: number[] = [];
	const cells: number[] = [];
	const areas: number[] = [];
	const spacings: number[] = [];
	const rings: number[] = [];
	const weights: number[] = [];

	// Where each row of the height grid is in or round the domain: runs of
	// longitude, as pairs of their west and east edges.
	const spanX = extent.maxX - extent.minX;
	const spanY = extent.maxY - extent.minY;
	const rowRuns: number[][] = [];
	for (let row = 0; row < domain.height; row++) {
		const runs: number[] = [];
		let start = -1;
		for (let col = 0; col <= domain.width; col++) {
			const inside = col < domain.width && domain.cls[row * domain.width + col] !== OUTSIDE;
			if (inside && start < 0) start = col;
			if (!inside && start >= 0) {
				runs.push(
					extent.minX + (start / domain.width) * spanX,
					extent.minX + (col / domain.width) * spanX
				);
				start = -1;
			}
		}
		rowRuns.push(runs);
	}

	for (let level = 0; level <= spacing.maxLevel; level++) {
		const size = spacingDeg * Math.pow(2, level);
		const sizeKm = spacing.spacingKm * Math.pow(2, level);
		const bands = Math.max(1, Math.round(180 / size));
		const bandHeight = 180 / bands;
		const firstBand = Math.max(0, Math.floor((extent.minY + 90) / bandHeight));
		const lastBand = Math.min(bands - 1, Math.floor((extent.maxY + 90) / bandHeight));
		for (let j = firstBand; j <= lastBand; j++) {
			const latitude = -90 + (j + 0.5) * bandHeight;
			const row = Math.floor(((latitude - extent.minY) / spanY) * domain.height);
			if (row < 0 || row >= domain.height) continue;
			const across = Math.max(
				1,
				Math.round((360 * Math.cos((latitude * Math.PI) / 180)) / bandHeight)
			);
			const cellWidth = 360 / across;
			// Only the lattice cells over the runs of the domain in this row,
			// each once: a wide cell can span several runs, and the band
			// holds `across` cells in all.
			const runs = rowRuns[row]!;
			let next = -Infinity;
			let bandFirst = 0;
			for (let r = 0; r < runs.length; r += 2) {
				const start = Math.floor((runs[r]! + 180) / cellWidth);
				if (r === 0) bandFirst = start;
				const first = Math.max(start, next);
				const last = Math.min(bandFirst + across - 1, Math.floor((runs[r + 1]! + 180) / cellWidth));
				next = Math.max(next, last + 1);
				for (let k = first; k <= last; k++) {
					const i = ((k % across) + across) % across;
					const cx = -180 + (i + 0.5) * cellWidth;
					const index = cellAt(domain, cx, latitude);
					if (index < 0) continue;
					const c = domain.cls[index]!;
					if (c === OUTSIDE) continue;
					const weight =
						c === RING
							? 0
							: sampleGrid(
									domain.weight,
									domain.width,
									domain.height,
									extent,
									domain.wrapX,
									cx,
									latitude
								);
					const asked = c === RING ? spacing.maxLevel : levelFor(weight, spacing.maxLevel);
					if (asked !== level) continue;
					const u = hashInts(seedWord, level, i, j, 1);
					const v = hashInts(seedWord, level, i, j, 2);
					let x = -180 + (i + 0.5 + JITTER * (u - 0.5)) * cellWidth;
					const y = -90 + (j + 0.5 + JITTER * (v - 0.5)) * bandHeight;
					if (globe) {
						x = ((((x - extent.minX) % 360) + 360) % 360) + extent.minX;
					} else if (x < extent.minX || x > extent.maxX || y < extent.minY || y > extent.maxY) {
						continue;
					}
					xs.push(x);
					ys.push(y);
					cells.push(level, i, j);
					areas.push(sizeKm * sizeKm);
					spacings.push(sizeKm);
					rings.push(c === RING || c !== INSIDE ? 1 : 0);
					weights.push(weight);
				}
			}
		}
	}
	return {
		count: xs.length,
		x: Float64Array.from(xs),
		y: Float64Array.from(ys),
		cell: Int32Array.from(cells),
		areaKm2: Float64Array.from(areas),
		spacingKm: Float64Array.from(spacings),
		ring: Uint8Array.from(rings),
		weight: Float32Array.from(weights)
	};
}
