/**
 * Continental islands: groups of one to three land regions at the end of a
 * landmass, cut off from it by a strait.
 *
 * Everything here is measured on the bent region raster - the region each
 * mask cell reads, after the border warp - so a neck is as short as the mask
 * draws it, not as the region polygons have it. The land mask stage chooses
 * the candidates, draws which are cut, opens their straits in its region land
 * field before the blur, and runs the separation pass on the thresholded mask.
 */
import { chamferDistance } from './distanceField.js';

/** The most regions a continental island is made of. */
export const MAX_GROUP_REGIONS = 3;
/** The longest neck a group can have, as a share of its outline. */
export const NECK_SHARE = 1 / 3;
/** How far below the sea a forced strait cell's potential is set. */
const FORCED_SEA = 1e-3;
/** Path cuts the last separation step makes at most, per group. */
const MAX_PATH_CUTS = 2000;

/** The region each mask cell reads, by index into the region order; -1 outside every region. */
export interface RegionRaster {
	cells: ArrayLike<number>;
	width: number;
	height: number;
	wrapX: boolean;
}

/** Cell edges shared between regions on the raster. */
export interface EdgeCounts {
	regionCount: number;
	/** Edges each region shares with each other region it touches, both ways. */
	shared: Map<number, number>[];
	/** Edges each region has with a cell outside it, in any region or none. */
	boundary: Int32Array;
	/** Edges each region has with sea: a sea region, or a cell outside every region. */
	sea: Int32Array;
}

/** A group of land regions that could be cut off. */
export interface IslandCandidate {
	/** Region indices, ascending. */
	regions: number[];
	/** Edges with other land regions. */
	neck: number;
	/** Edges with cells outside the group. */
	outline: number;
}

/** Counts every edge between two 4-neighbour cells of different regions. */
export function countEdges(raster: RegionRaster, land: ArrayLike<boolean>): EdgeCounts {
	const regionCount = land.length;
	const shared = Array.from({ length: regionCount }, () => new Map<number, number>());
	const boundary = new Int32Array(regionCount);
	const sea = new Int32Array(regionCount);
	const { cells, width, height, wrapX } = raster;
	const pair = (a: number, b: number) => {
		if (a === b) return;
		if (a >= 0) {
			boundary[a]! += 1;
			if (b < 0 || !land[b]) sea[a]! += 1;
			else shared[a]!.set(b, (shared[a]!.get(b) ?? 0) + 1);
		}
		if (b >= 0) {
			boundary[b]! += 1;
			if (a < 0 || !land[a]) sea[b]! += 1;
			else shared[b]!.set(a, (shared[b]!.get(a) ?? 0) + 1);
		}
	};
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const here = cells[i]!;
			if (col + 1 < width) pair(here, cells[i + 1]!);
			else if (wrapX && width > 1) pair(here, cells[row * width]!);
			if (row + 1 < height) pair(here, cells[i + width]!);
		}
	}
	// Edges with sea regions are counted in `shared` only between land
	// regions; a sea region's own counts are never read.
	return { regionCount, shared, boundary, sea };
}

/** The neck and outline of a group of regions. */
export function measureGroup(
	counts: EdgeCounts,
	land: ArrayLike<boolean>,
	regions: readonly number[]
): { neck: number; outline: number } {
	const inside = new Set(regions);
	let neck = 0;
	let outline = 0;
	for (const r of regions) {
		outline += counts.boundary[r]!;
		for (const [n, edges] of counts.shared[r]!) {
			if (!land[n]) continue;
			if (inside.has(n)) outline -= edges;
			else neck += edges;
		}
	}
	return { neck, outline };
}

/**
 * Every candidate group, before any is chosen: from each land region that
 * touches the sea, the group grown one region at a time by the land neighbour
 * sharing the most edges with it, up to `MAX_GROUP_REGIONS`, keeping the
 * smallest whose neck is at most `NECK_SHARE` of its outline. A group already
 * apart from all other land (no neck) is no candidate: it is an island.
 */
export function growCandidates(counts: EdgeCounts, land: ArrayLike<boolean>): IslandCandidate[] {
	const found = new Map<string, IslandCandidate>();
	for (let start = 0; start < counts.regionCount; start++) {
		if (!land[start] || counts.sea[start]! === 0) continue;
		const group = [start];
		for (;;) {
			const { neck, outline } = measureGroup(counts, land, group);
			if (neck > 0 && neck <= outline * NECK_SHARE) {
				const regions = group.slice().sort((a, b) => a - b);
				const key = regions.join(',');
				if (!found.has(key)) found.set(key, { regions, neck, outline });
				break;
			}
			if (neck === 0 || group.length >= MAX_GROUP_REGIONS) break;
			// The land neighbour sharing the most edges with the group, the
			// smallest index on a tie.
			const edgesTo = new Map<number, number>();
			for (const r of group) {
				for (const [n, edges] of counts.shared[r]!) {
					if (land[n] && !group.includes(n)) edgesTo.set(n, (edgesTo.get(n) ?? 0) + edges);
				}
			}
			let next = -1;
			let most = 0;
			for (const [n, edges] of edgesTo) {
				if (edges > most || (edges === most && n < next)) {
					next = n;
					most = edges;
				}
			}
			if (next < 0) break;
			group.push(next);
		}
	}
	return [...found.values()];
}

/** The landmass of each region: connected land regions on the raster, numbered from 0; -1 at sea. */
export function landmasses(counts: EdgeCounts, land: ArrayLike<boolean>): Int32Array {
	const of = new Int32Array(counts.regionCount).fill(-1);
	let next = 0;
	for (let start = 0; start < counts.regionCount; start++) {
		if (!land[start] || of[start]! >= 0) continue;
		const stack = [start];
		of[start] = next;
		while (stack.length > 0) {
			const r = stack.pop()!;
			for (const n of counts.shared[r]!.keys()) {
				if (land[n] && of[n]! < 0) {
					of[n] = next;
					stack.push(n);
				}
			}
		}
		next += 1;
	}
	return of;
}

/**
 * The candidates to keep, none sharing a region: sorted by neck share, then by
 * their smallest region, each accepted when it overlaps no accepted one, its
 * landmass holds more than `MAX_GROUP_REGIONS` regions, and what remains of
 * the landmass, without it and every group accepted before, is still in one
 * piece and holds more regions than it does. Since every accepted group is
 * assumed cut, that holds whichever of them are cut: a cut only ever takes
 * the end off a landmass, never splits it, and never leaves less behind than
 * it takes.
 */
export function chooseCandidates(
	candidates: readonly IslandCandidate[],
	counts: EdgeCounts,
	land: ArrayLike<boolean>,
	landmassOf: Int32Array
): IslandCandidate[] {
	const sorted = candidates
		.slice()
		.sort((a, b) => a.neck / a.outline - b.neck / b.outline || a.regions[0]! - b.regions[0]!);
	const taken = new Uint8Array(counts.regionCount);
	const size = new Map<number, number>();
	for (let r = 0; r < counts.regionCount; r++) {
		if (landmassOf[r]! >= 0) size.set(landmassOf[r]!, (size.get(landmassOf[r]!) ?? 0) + 1);
	}
	const initial = new Map(size);
	const accepted: IslandCandidate[] = [];
	for (const candidate of sorted) {
		if (candidate.regions.some((r) => taken[r])) continue;
		const mass = landmassOf[candidate.regions[0]!]!;
		if (initial.get(mass)! <= MAX_GROUP_REGIONS) continue;
		const remaining = size.get(mass)! - candidate.regions.length;
		if (remaining <= candidate.regions.length) continue;
		for (const r of candidate.regions) taken[r] = 1;
		if (!connectedRest(counts, land, landmassOf, mass, taken, remaining)) {
			for (const r of candidate.regions) taken[r] = 0;
			continue;
		}
		size.set(mass, remaining);
		accepted.push(candidate);
	}
	return accepted;
}

/** Whether the regions of a landmass not taken are one piece of `remaining` regions. */
function connectedRest(
	counts: EdgeCounts,
	land: ArrayLike<boolean>,
	landmassOf: Int32Array,
	mass: number,
	taken: Uint8Array,
	remaining: number
): boolean {
	let start = -1;
	for (let r = 0; r < counts.regionCount && start < 0; r++) {
		if (landmassOf[r] === mass && !taken[r]) start = r;
	}
	if (start < 0) return false;
	const seen = new Set([start]);
	const stack = [start];
	while (stack.length > 0) {
		const r = stack.pop()!;
		for (const n of counts.shared[r]!.keys()) {
			if (land[n] && !taken[n] && !seen.has(n)) {
				seen.add(n);
				stack.push(n);
			}
		}
	}
	return seen.size === remaining;
}

/** The candidates of a raster, chosen, with the landmass of each region. */
export function islandCandidates(
	raster: RegionRaster,
	land: ArrayLike<boolean>
): { candidates: IslandCandidate[]; landmassOf: Int32Array } {
	const counts = countEdges(raster, land);
	const landmassOf = landmasses(counts, land);
	return {
		candidates: chooseCandidates(growCandidates(counts, land), counts, land, landmassOf),
		landmassOf
	};
}

/**
 * How far from the cells on either side of a cut border its strait reaches,
 * in world units, for a strait `straitWidth` wide on a mask of `cellSize`
 * cells: those cells' centres lie half a cell from the border, so half a cell
 * less than half the width. The strait is never narrower than those two cells.
 */
export function straitReach(straitWidth: number, cellSize: number): number {
	return Math.max(straitWidth, 2 * cellSize) / 2 - cellSize / 2;
}

/** The seed namespace each candidate's number is drawn from. */
export const ISLANDS_NAMESPACE = 'landMask::islands';

/**
 * The candidates cut off at `amount`: each draws its own number from the seed,
 * keyed by its smallest region's id, and is cut when the number is below
 * `amount`. The candidates do not depend on the amount, so raising it only
 * adds cuts.
 */
export function drawCuts(
	candidates: readonly IslandCandidate[],
	order: readonly string[],
	amount: number,
	rng: { forEntity(step: string, entityId: string): { next(): number } }
): IslandCandidate[] {
	if (amount <= 0) return [];
	return candidates.filter(
		(candidate) => rng.forEntity(ISLANDS_NAMESPACE, order[candidate.regions[0]!]!).next() < amount
	);
}

/** The groups cut off, and what they are cut from. */
export interface IslandCuts {
	/** The cut group of each region, by index into the cut groups; -1 for none. */
	groupOf: Int32Array;
	/** The landmass of each region; -1 at sea. */
	landmassOf: Int32Array;
	/** The landmass of each cut group. */
	groupLandmass: number[];
}

/** Cuts for the chosen groups, as `IslandCuts`. */
export function cutsFor(cut: readonly IslandCandidate[], landmassOf: Int32Array): IslandCuts {
	const groupOf = new Int32Array(landmassOf.length).fill(-1);
	cut.forEach((candidate, g) => {
		for (const r of candidate.regions) groupOf[r] = g;
	});
	return {
		groupOf,
		landmassOf,
		groupLandmass: cut.map((candidate) => landmassOf[candidate.regions[0]!]!)
	};
}

/** Whether a cell lies on the other side of a cut group's border: land of its landmass, outside it. */
function restOf(cuts: IslandCuts, region: number, group: number): boolean {
	return (
		region >= 0 &&
		cuts.landmassOf[region] === cuts.groupLandmass[group] &&
		cuts.groupOf[region] !== group
	);
}

/** 4-neighbours of a cell, wrapped across the seam when the grid wraps. */
function forNeighbours4(
	i: number,
	width: number,
	height: number,
	wrapX: boolean,
	visit: (j: number) => void
): void {
	const row = Math.floor(i / width);
	const col = i - row * width;
	if (col > 0) visit(i - 1);
	else if (wrapX) visit(i + width - 1);
	if (col < width - 1) visit(i + 1);
	else if (wrapX) visit(i - width + 1);
	if (row > 0) visit(i - width);
	if (row < height - 1) visit(i + width);
}

/**
 * Distance, in world units, from the border between each cut group and the
 * rest of its landmass: the cells on either side of it, as 4-neighbours.
 */
export function straitDistance(
	raster: RegionRaster,
	cuts: IslandCuts,
	cellWidth: number,
	cellHeight: number
): Float32Array {
	const { cells, width, height, wrapX } = raster;
	const seed = new Uint8Array(width * height);
	for (let i = 0; i < seed.length; i++) {
		const region = cells[i]!;
		if (region < 0) continue;
		const group = cuts.groupOf[region]!;
		const mass = cuts.landmassOf[region]!;
		if (mass < 0) continue;
		forNeighbours4(i, width, height, wrapX, (j) => {
			const other = cells[j]!;
			if (other < 0 || seed[i]) return;
			const otherGroup = cuts.groupOf[other]!;
			if (cuts.landmassOf[other] !== mass || otherGroup === group) return;
			// One side or the other is a cut group.
			if (group >= 0 || otherGroup >= 0) seed[i] = 1;
		});
	}
	return chamferDistance((i) => seed[i] === 1, {
		width,
		height,
		cellWidth,
		cellHeight,
		wrapX
	});
}

/**
 * Opens the straits in the region land field: sets it to sea within
 * `halfWidth` (see `straitReach`) of the cells on either side of a cut
 * border, on the land of the landmasses that lose a group. Sea and every
 * other landmass are left alone.
 */
export function openStraits(
	regionLand: Float32Array,
	raster: RegionRaster,
	cuts: IslandCuts,
	distance: Float32Array,
	halfWidth: number
): void {
	const cutMasses = new Set(cuts.groupLandmass);
	for (let i = 0; i < regionLand.length; i++) {
		const region = raster.cells[i]!;
		if (region < 0 || distance[i]! >= halfWidth) continue;
		if (cutMasses.has(cuts.landmassOf[region]!)) regionLand[i] = 0;
	}
}

/**
 * Makes sure no land cell of a cut group is joined to the rest of its
 * landmass through land cells, diagonals included. Where one is, the strait
 * is forced to sea, in mask and potential: first its core (within one cell of
 * the border's cells), then the whole band (within `halfWidth` of them), and last, should a
 * bridge still run round the band, the cell of each remaining land path
 * nearest the border, until none is left. Land of other landmasses is never
 * touched. Returns the number of cells forced.
 */
export function separateIslands(
	mask: Float32Array,
	potential: Float32Array,
	raster: RegionRaster,
	cuts: IslandCuts,
	distance: Float32Array,
	halfWidth: number,
	cellSize: number
): number {
	const { cells, width, height, wrapX } = raster;
	const total = width * height;
	const seen = new Uint8Array(total);
	const parent = new Int32Array(total);
	const stack = new Int32Array(total);
	let forced = 0;

	/** Whether forcing a cell to sea could touch land the cut is not about. */
	const otherLand = (i: number, group: number): boolean => {
		const region = cells[i]!;
		return (
			region >= 0 &&
			cuts.landmassOf[region]! >= 0 &&
			cuts.landmassOf[region] !== cuts.groupLandmass[group]
		);
	};
	const force = (i: number) => {
		if (mask[i]! > 0) forced += 1;
		mask[i] = 0;
		potential[i] = Math.min(potential[i]!, -FORCED_SEA);
	};
	/** A land cell of the rest reached from the group over land, or -1. */
	const bridge = (group: number): number => {
		seen.fill(0);
		let top = 0;
		for (let i = 0; i < total; i++) {
			const region = cells[i]!;
			if (region >= 0 && cuts.groupOf[region] === group && mask[i]! > 0) {
				seen[i] = 1;
				parent[i] = -1;
				stack[top++] = i;
			}
		}
		while (top > 0) {
			const i = stack[--top]!;
			if (restOf(cuts, cells[i]!, group)) return i;
			const row = Math.floor(i / width);
			const col = i - row * width;
			for (let dr = -1; dr <= 1; dr++) {
				const r = row + dr;
				if (r < 0 || r >= height) continue;
				for (let dc = -1; dc <= 1; dc++) {
					if (dr === 0 && dc === 0) continue;
					let c = col + dc;
					if (c < 0 || c >= width) {
						if (!wrapX) continue;
						c = (c + width) % width;
					}
					const j = r * width + c;
					if (seen[j] || mask[j]! <= 0) continue;
					seen[j] = 1;
					parent[j] = i;
					stack[top++] = j;
				}
			}
		}
		return -1;
	};

	for (let group = 0; group < cuts.groupLandmass.length; group++) {
		if (bridge(group) < 0) continue;
		for (const reach of [Math.min(cellSize * 1.01, halfWidth), halfWidth]) {
			for (let i = 0; i < total; i++) {
				if (distance[i]! <= reach && mask[i]! > 0 && !otherLand(i, group)) force(i);
			}
			if (bridge(group) < 0) break;
		}
		for (let cut = 0; cut < MAX_PATH_CUTS; cut++) {
			const end = bridge(group);
			if (end < 0) break;
			// The cell of the path nearest the border that is not other land.
			let best = -1;
			for (let i = end; i >= 0; i = parent[i]!) {
				if (otherLand(i, group)) continue;
				if (best < 0 || distance[i]! < distance[best]!) best = i;
			}
			if (best < 0) break;
			force(best);
		}
	}
	return forced;
}
