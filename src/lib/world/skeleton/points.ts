import { hashFrom, hashPrefix } from './hash.js';
import { INSIDE, OUTSIDE, RING, sampleGrid } from './domain.js';
import type { SkeletonDomain } from './domain.js';
import { KM_PER_DEGREE } from '../fields/lonLatGrid.js';
import type { LonLatGrid } from '../fields/lonLatGrid.js';
import { CubeSphereGrid, FACE_FRAMES } from '../fields/cubeSphere.js';
import { asLonLat, newLocated, readBetween } from '../fields/grid.js';
import { lonLatOf } from '../geometry/sphericalVoronoi.js';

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
 *
 * On a cube-sphere each face has a lattice of its own at every level, laid as
 * its cells are, whose cells hold `(spacing · 2^l)²` of ground on average.
 * The faces are stacked: `j` runs on from one to the next.
 */
export interface LatticePoints {
	count: number;
	x: Float64Array;
	y: Float64Array;
	/** Level, i, j per point. */
	cell: Int32Array;
	/** On a cube-sphere, the unit vector of each point, three numbers each. */
	directions?: Float64Array;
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
	const { grid } = domain;
	const cellKm =
		(grid instanceof CubeSphereGrid ? grid.cellSize : asLonLat(grid).cellHeight) * KM_PER_DEGREE;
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
	const { grid, cls, weight } = domain;
	// The expected count is a sum over cells of area / (spacing · 2^level)²,
	// and the levels depend on the spacing only through the coarsest one:
	// one sum per coarsest level serves every spacing that has it.
	const sums = new Map<number, number>();
	const sumFor = (maxLevel: number): number => {
		const known = sums.get(maxLevel);
		if (known !== undefined) return known;
		let sum = 0;
		for (let i = 0; i < grid.cellCount; i++) {
			const c = cls[i]!;
			if (c === OUTSIDE) continue;
			const level = c === RING ? maxLevel : levelFor(weight[i]!, maxLevel);
			sum += grid.areaKm2(i) / (1 << (2 * level));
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

/**
 * Per cell of the height grid, the finest and the coarsest level a lattice
 * cell centred in it can ask for: its weight is read between the cell and its
 * neighbours, so it lies between theirs.
 */
function levelBounds(domain: SkeletonDomain, maxLevel: number): [Uint8Array, Uint8Array] {
	const { grid, cls, weight } = domain;
	const { offsets } = grid;
	const finest = new Uint8Array(cls.length);
	const coarsest = new Uint8Array(cls.length).fill(maxLevel);
	for (let i = 0; i < cls.length; i++) {
		const c = cls[i]!;
		if (c === OUTSIDE) continue;
		if (c === RING) {
			finest[i] = maxLevel;
			continue;
		}
		let least = weight[i]!;
		let most = least;
		const edge = grid.onEdge(i);
		for (let d = 1; d <= 8; d++) {
			const j = edge ? grid.edgeNeighbour(i, d) : i + offsets[d]!;
			if (j < 0) continue;
			const value = weight[j]!;
			if (value < least) least = value;
			if (value > most) most = value;
		}
		// With room for rounding in the reading.
		finest[i] = levelFor(most + 1e-6, maxLevel);
		coarsest[i] = levelFor(least - 1e-6, maxLevel);
	}
	return [finest, coarsest];
}

/** Points being gathered: columns that grow together. */
class Gathered {
	count = 0;
	#capacity: number;
	#x: Float64Array;
	#y: Float64Array;
	#cell: Int32Array;
	#areaKm2: Float64Array;
	#spacingKm: Float64Array;
	#ring: Uint8Array;
	#weight: Float32Array;

	/** With room for about the points expected. */
	constructor(estimate: number) {
		const capacity = (this.#capacity = Math.ceil(estimate * 1.2) + 1024);
		this.#x = new Float64Array(capacity);
		this.#y = new Float64Array(capacity);
		this.#cell = new Int32Array(3 * capacity);
		this.#areaKm2 = new Float64Array(capacity);
		this.#spacingKm = new Float64Array(capacity);
		this.#ring = new Uint8Array(capacity);
		this.#weight = new Float32Array(capacity);
	}

	add(
		x: number,
		y: number,
		level: number,
		i: number,
		j: number,
		areaKm2: number,
		spacingKm: number,
		ring: boolean,
		weight: number
	): void {
		if (this.count === this.#capacity) this.#grow();
		const at = this.count++;
		this.#x[at] = x;
		this.#y[at] = y;
		this.#cell[3 * at] = level;
		this.#cell[3 * at + 1] = i;
		this.#cell[3 * at + 2] = j;
		this.#areaKm2[at] = areaKm2;
		this.#spacingKm[at] = spacingKm;
		this.#ring[at] = ring ? 1 : 0;
		this.#weight[at] = weight;
	}

	#grow(): void {
		const wider = <T extends Float64Array | Float32Array | Int32Array | Uint8Array>(from: T): T => {
			const to = new (from.constructor as new (length: number) => T)(from.length * 2);
			to.set(from);
			return to;
		};
		this.#capacity *= 2;
		this.#x = wider(this.#x);
		this.#y = wider(this.#y);
		this.#cell = wider(this.#cell);
		this.#areaKm2 = wider(this.#areaKm2);
		this.#spacingKm = wider(this.#spacingKm);
		this.#ring = wider(this.#ring);
		this.#weight = wider(this.#weight);
	}

	points(): LatticePoints {
		const { count } = this;
		return {
			count,
			x: this.#x.slice(0, count),
			y: this.#y.slice(0, count),
			cell: this.#cell.slice(0, 3 * count),
			areaKm2: this.#areaKm2.slice(0, count),
			spacingKm: this.#spacingKm.slice(0, count),
			ring: this.#ring.slice(0, count),
			weight: this.#weight.slice(0, count)
		};
	}
}

/** The points of the lattice the domain asks for. */
export function latticePoints(
	domain: SkeletonDomain,
	seedWord: number,
	spacing: LatticeSpacing
): LatticePoints {
	const { grid } = domain;
	return grid instanceof CubeSphereGrid
		? pointsOnFaces(domain, grid, seedWord, spacing)
		: pointsInBands(domain, asLonLat(grid), seedWord, spacing);
}

/** A cube-sphere's: the lattice cells centred in each cell of the grid, face by face. */
function pointsOnFaces(
	domain: SkeletonDomain,
	grid: CubeSphereGrid,
	seedWord: number,
	spacing: LatticeSpacing
): LatticePoints {
	const { size } = grid;
	const { cls, weight: weights } = domain;
	const gathered = new Gathered(spacing.estimate);
	const directions: number[] = [];
	const [finest, coarsest] = levelBounds(domain, spacing.maxLevel);
	const located = newLocated();
	const quarter = Math.PI / 4;
	const radiusKm = KM_PER_DEGREE * (180 / Math.PI);
	/** The side of a face in km, were it flat. */
	const sideKm = Math.sqrt((4 * Math.PI) / 6) * radiusKm;
	for (let level = 0; level <= spacing.maxLevel; level++) {
		const across = Math.max(1, Math.round(sideKm / (spacing.spacingKm * 2 ** level)));
		const tangentAt = (cells: number): number => Math.tan((cells / across) * 2 * quarter - quarter);
		const centres = Float64Array.from({ length: across }, (_, k) => tangentAt(k + 0.5));
		/** The first lattice line whose middle lies in each line of the grid, or past it. */
		const firsts = Int32Array.from({ length: size + 1 }, (_, line) =>
			Math.ceil((line * across) / size - 0.5)
		);
		/** What a cell in the middle of a face holds, km². */
		const middleArea = ((2 * quarter * radiusKm) / across) ** 2;
		for (let index = 0; index < grid.cellCount; index++) {
			const c = cls[index]!;
			if (c === OUTSIDE || level < finest[index]! || level > coarsest[index]!) continue;
			const line = (index / size) | 0;
			const face = (line / size) | 0;
			const row = line - face * size;
			const col = index - line * size;
			const [nx, ny, nz, ux, uy, uz, vx, vy, vz] = FACE_FRAMES[face]!;
			for (let r = firsts[row]!; r < firsts[row + 1]!; r++) {
				const b = centres[r]!;
				for (let i = firsts[col]!; i < firsts[col + 1]!; i++) {
					const a = centres[i]!;
					let weight = 0;
					if (c !== RING) {
						grid.locateDirection(
							nx + a * ux + b * vx,
							ny + a * uy + b * vy,
							nz + a * uz + b * vz,
							located
						);
						weight = readBetween(weights, located);
						if (levelFor(weight, spacing.maxLevel) !== level) continue;
					}
					const j = face * across + r;
					const prefix = hashPrefix(seedWord, level, i, j);
					const u = tangentAt(i + 0.5 + JITTER * (hashFrom(prefix, 1) - 0.5));
					const v = tangentAt(r + 0.5 + JITTER * (hashFrom(prefix, 2) - 0.5));
					const length = Math.sqrt(1 + u * u + v * v);
					const x = (nx + u * ux + v * vx) / length;
					const y = (ny + u * uy + v * vy) / length;
					const z = (nz + u * uz + v * vz) / length;
					directions.push(x, y, z);
					const [longitude, latitude] = lonLatOf([x, y, z]);
					const steep = 1 + a * a + b * b;
					const areaKm2 = (middleArea * (1 + a * a) * (1 + b * b)) / (steep * Math.sqrt(steep));
					gathered.add(
						longitude >= 180 ? longitude - 360 : longitude,
						latitude,
						level,
						i,
						j,
						areaKm2,
						Math.sqrt(areaKm2),
						c !== INSIDE,
						weight
					);
				}
			}
		}
	}
	return { ...gathered.points(), directions: Float64Array.from(directions) };
}

/** A raster's: bands of latitude. */
function pointsInBands(
	domain: SkeletonDomain,
	grid: LonLatGrid,
	seedWord: number,
	spacing: LatticeSpacing
): LatticePoints {
	const { extent, columns, rows } = grid;
	const spacingDeg = spacing.spacingKm / KM_PER_DEGREE;
	const gathered = new Gathered(spacing.estimate);

	// Where each row of the height grid is in or round the domain: runs of
	// longitude, as pairs of their west and east edges.
	const spanX = extent.maxX - extent.minX;
	const spanY = extent.maxY - extent.minY;
	const rowRuns: number[][] = [];
	for (let row = 0; row < rows; row++) {
		const runs: number[] = [];
		let start = -1;
		for (let col = 0; col <= columns; col++) {
			const inside = col < columns && domain.cls[row * columns + col] !== OUTSIDE;
			if (inside && start < 0) start = col;
			if (!inside && start >= 0) {
				runs.push(extent.minX + (start / columns) * spanX, extent.minX + (col / columns) * spanX);
				start = -1;
			}
		}
		rowRuns.push(runs);
	}

	const [finest, coarsest] = levelBounds(domain, spacing.maxLevel);
	for (let level = 0; level <= spacing.maxLevel; level++) {
		const size = spacingDeg * Math.pow(2, level);
		const sizeKm = spacing.spacingKm * Math.pow(2, level);
		const bands = Math.max(1, Math.round(180 / size));
		const bandHeight = 180 / bands;
		const firstBand = Math.max(0, Math.floor((extent.minY + 90) / bandHeight));
		const lastBand = Math.min(bands - 1, Math.floor((extent.maxY + 90) / bandHeight));
		for (let j = firstBand; j <= lastBand; j++) {
			const latitude = -90 + (j + 0.5) * bandHeight;
			const row = Math.floor(((latitude - extent.minY) / spanY) * rows);
			if (row < 0 || row >= rows) continue;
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
					const index = grid.cellAt(cx, latitude);
					// Most cells ask for another level, whatever their exact weight.
					if (index < 0 || level < finest[index]! || level > coarsest[index]!) continue;
					const c = domain.cls[index]!;
					if (c === OUTSIDE) continue;
					const weight = c === RING ? 0 : sampleGrid(domain.weight, grid, cx, latitude);
					const asked = c === RING ? spacing.maxLevel : levelFor(weight, spacing.maxLevel);
					if (asked !== level) continue;
					const prefix = hashPrefix(seedWord, level, i, j);
					const u = hashFrom(prefix, 1);
					const v = hashFrom(prefix, 2);
					let x = -180 + (i + 0.5 + JITTER * (u - 0.5)) * cellWidth;
					const y = -90 + (j + 0.5 + JITTER * (v - 0.5)) * bandHeight;
					if (grid.wrapX) {
						x = ((((x - extent.minX) % 360) + 360) % 360) + extent.minX;
					} else if (x < extent.minX || x > extent.maxX || y < extent.minY || y > extent.maxY) {
						continue;
					}
					gathered.add(x, y, level, i, j, sizeKm * sizeKm, sizeKm, c !== INSIDE, weight);
				}
			}
		}
	}
	return gathered.points();
}
