import type { SkeletonRidges, SkeletonValleys } from './types.js';

/**
 * Identifiers of the skeleton's anchors and curves.
 *
 * A valley anchor is named by its point's lattice cell, `sk_v<level>_<i>_<j>`;
 * a ridge anchor by the cells of the two points whose divide it marks,
 * `sk_r<level>_<i>_<j>_<level>_<i>_<j>`, sorted. A valley is named by its
 * first anchor above the mouth, `vl_…`, and a ridge by its first anchor,
 * `rd_…`. Lattice cells depend only on the density where they are, so most
 * names survive a regeneration that changes the skeleton elsewhere.
 */
export function valleyAnchorId(cell: Int32Array, index: number): string {
	return `sk_v${cell[3 * index]}_${cell[3 * index + 1]}_${cell[3 * index + 2]}`;
}

export function ridgeAnchorId(cells: Int32Array, index: number): string {
	const c = (k: number): number => cells[6 * index + k]!;
	return `sk_r${c(0)}_${c(1)}_${c(2)}_${c(3)}_${c(4)}_${c(5)}`;
}

/** `vl_` and the name of the anchor without its `sk_` prefix. */
export function valleyId(anchorId: string): string {
	return `vl_${anchorId.slice(3)}`;
}

export function ridgeId(anchorId: string): string {
	return `rd_${anchorId.slice(3)}`;
}

export function valleyAnchorIds(valleys: SkeletonValleys): string[] {
	const ids: string[] = new Array(valleys.count);
	for (let a = 0; a < valleys.count; a++) ids[a] = valleyAnchorId(valleys.cell, a);
	return ids;
}

export function ridgeAnchorIds(ridges: SkeletonRidges): string[] {
	const ids: string[] = new Array(ridges.count);
	for (let a = 0; a < ridges.count; a++) ids[a] = ridgeAnchorId(ridges.cells, a);
	return ids;
}
