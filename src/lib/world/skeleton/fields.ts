import { KM_PER_DEGREE, OUTSIDE, cellAt, sampleGrid } from './domain.js';
import type { SkeletonDomain } from './domain.js';
import type { LatticePoints } from './points.js';
import type { TerrainGrid, LandSample } from '../generation/height/landTerrain.js';
import { spansGlobe } from '../model/types.js';
import { boxBlur } from './blur.js';

/** Height cells the mountain bound is smoothed over before its slope gives the belt's direction. */
const STRIKE_SMOOTH = 2;
/** Metres of the smoothed mountain bound between two folds. */
const FOLD_STEP = 1200;
/** Height cells the orientation is averaged over. */
const TENSOR_SMOOTH = 3;

/**
 * What the skeleton needs at each point:
 *
 * - `target`, T: the ground the height stage would give it with no valley
 *   cut, mountains included;
 * - `base`: the same without mountains, the uplands they stand on;
 * - `strikeX`, `strikeY`: the belt's direction, a unit vector (east, north),
 *   and `coherence`, 0 to 1, how clearly there is one;
 * - `outlet`: where water leaves the skeleton - the sea, the ring round the
 *   domain, a world edge that does not wrap.
 */
export interface PointFields {
	target: Float64Array;
	base: Float64Array;
	strikeX: Float32Array;
	strikeY: Float32Array;
	coherence: Float32Array;
	/**
	 * Folds: -1 to 1 across the belt, constant along it - a wave over the
	 * contours of the smoothed mountain bound, which run with the strike.
	 */
	fold: Float32Array;
	outlet: Uint8Array;
}

export function pointFields(
	points: LatticePoints,
	prepared: TerrainGrid,
	domain: SkeletonDomain
): PointFields {
	const n = points.count;
	const { width, height, terrain, mask, coast } = prepared;
	const extent = domain.extent;
	const wrapX = domain.wrapX;
	const maxElevation = terrain.params.maxElevation;
	const target = new Float64Array(n);
	const base = new Float64Array(n);
	const outlet = new Uint8Array(n);
	const sample: LandSample = { value: 0, mountain: 0 };
	const globe = spansGlobe(extent);
	const at = (data: Float32Array | undefined, x: number, y: number): number =>
		data ? sampleGrid(data, width, height, extent, wrapX, x, y) : 0;

	// The terrain's noise has no detail finer than two height cells, so where
	// there are fewer cells round the domain than points, it is worked out
	// per cell and read between them; otherwise per point.
	const grid = targetGrid(prepared, domain, n);
	for (let i = 0; i < n; i++) {
		const x = points.x[i]!;
		const y = points.y[i]!;
		const cell = cellAt(domain, x, y);
		const land = cell >= 0 && mask[cell]! >= 0.5;
		if (!land) {
			outlet[i] = 1;
			continue;
		}
		let value: number;
		let uplands: number;
		if (grid) {
			value = sampleGrid(grid.target, width, height, extent, wrapX, x, y);
			uplands = sampleGrid(grid.base, width, height, extent, wrapX, x, y);
		} else {
			const distance = Math.max(0, at(coast, x, y));
			terrain.land(
				x,
				y,
				distance,
				at(prepared.tectonics, x, y),
				at(prepared.hotspot, x, y),
				at(prepared.suture, x, y),
				sample
			);
			value = Math.min(sample.value, maxElevation);
			uplands = sample.value - sample.mountain;
		}
		target[i] = value;
		base[i] = Math.max(0, Math.min(value, uplands));
		if (points.ring[i]) outlet[i] = 1;
		if (!globe) {
			// Within a cell of a world edge that does not wrap, water leaves the world.
			const edge = points.spacingKm[i]! / KM_PER_DEGREE;
			if (
				x - extent.minX < edge ||
				extent.maxX - x < edge ||
				y - extent.minY < edge ||
				extent.maxY - y < edge
			) {
				outlet[i] = 1;
			}
		}
	}

	const strike = strikeField(domain);
	const strikeX = new Float32Array(n);
	const strikeY = new Float32Array(n);
	const coherence = new Float32Array(n);
	const fold = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		const x = points.x[i]!;
		const y = points.y[i]!;
		const bound = sampleGrid(strike.smooth, width, height, extent, wrapX, x, y);
		fold[i] = Math.cos((2 * Math.PI * bound) / FOLD_STEP);
		const jxx = sampleGrid(strike.jxx, width, height, extent, wrapX, x, y);
		const jxy = sampleGrid(strike.jxy, width, height, extent, wrapX, x, y);
		const jyy = sampleGrid(strike.jyy, width, height, extent, wrapX, x, y);
		const trace = jxx + jyy;
		if (!(trace > 1e-12)) continue;
		// The dominant gradient direction; the strike is square to it.
		const angle = 0.5 * Math.atan2(2 * jxy, jxx - jyy);
		strikeX[i] = -Math.sin(angle);
		strikeY[i] = Math.cos(angle);
		coherence[i] = Math.min(1, Math.sqrt((jxx - jyy) ** 2 + 4 * jxy * jxy) / trace);
	}
	return { target, base, strikeX, strikeY, coherence, fold, outlet };
}

/**
 * The target and uplands on the height grid, in and round the domain: undefined
 * when that takes more cells than there are points.
 */
function targetGrid(
	prepared: TerrainGrid,
	domain: SkeletonDomain,
	points: number
): { target: Float32Array; base: Float32Array } | undefined {
	const { width, height, mask, coast, terrain } = prepared;
	const { extent, cls } = domain;
	const cells = width * height;
	// Every cell next to one with points, so reading between cells finds values.
	const wanted = new Uint8Array(cells);
	let count = 0;
	for (let row = 0; row < height; row++) {
		for (let col = 0; col < width; col++) {
			if (cls[row * width + col] === OUTSIDE) continue;
			for (let dr = -1; dr <= 1; dr++) {
				const r = row + dr;
				if (r < 0 || r >= height) continue;
				for (let dc = -1; dc <= 1; dc++) {
					let c = col + dc;
					if (c < 0 || c >= width) {
						if (!domain.wrapX) continue;
						c = (c + width) % width;
					}
					const j = r * width + c;
					if (!wanted[j] && mask[j]! >= 0.5) {
						wanted[j] = 1;
						count++;
					}
				}
			}
		}
	}
	if (count >= points) return undefined;
	const target = new Float32Array(cells);
	const base = new Float32Array(cells);
	const sample: LandSample = { value: 0, mountain: 0 };
	const maxElevation = terrain.params.maxElevation;
	for (let row = 0; row < height; row++) {
		const y = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			if (!wanted[i]) continue;
			const x = extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX);
			terrain.land(
				x,
				y,
				Math.max(0, coast[i]!),
				prepared.tectonics ? prepared.tectonics[i]! : 0,
				prepared.hotspot ? prepared.hotspot[i]! : 0,
				prepared.suture ? prepared.suture[i]! : 0,
				sample
			);
			target[i] = Math.min(sample.value, maxElevation);
			base[i] = sample.value - sample.mountain;
		}
	}
	return { target, base };
}

/**
 * The orientation of the mountain bound's slope, as a smoothed structure
 * tensor: its gradient flips across a belt's crest, but the tensor does not,
 * so the belt's direction holds along its whole width.
 */
function strikeField(domain: SkeletonDomain): {
	smooth: Float32Array;
	jxx: Float32Array;
	jxy: Float32Array;
	jyy: Float32Array;
} {
	const { width, height, wrapX, extent } = domain;
	const smooth = boxBlur(domain.bound, width, height, wrapX, STRIKE_SMOOTH);
	const cells = width * height;
	const jxx = new Float32Array(cells);
	const jxy = new Float32Array(cells);
	const jyy = new Float32Array(cells);
	const cellHeightKm = ((extent.maxY - extent.minY) / height) * KM_PER_DEGREE;
	for (let row = 0; row < height; row++) {
		const latitude = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
		const cellWidthKm =
			((extent.maxX - extent.minX) / width) *
			Math.max(Math.cos((latitude * Math.PI) / 180), 1e-3) *
			KM_PER_DEGREE;
		const up = Math.min(row + 1, height - 1);
		const down = Math.max(row - 1, 0);
		for (let col = 0; col < width; col++) {
			let left = col - 1;
			let right = col + 1;
			if (wrapX) {
				left = (left + width) % width;
				right = right % width;
			} else {
				left = Math.max(left, 0);
				right = Math.min(right, width - 1);
			}
			const gx =
				(smooth[row * width + right]! - smooth[row * width + left]!) /
				(Math.max(right - left, 1) * cellWidthKm);
			const gy =
				(smooth[up * width + col]! - smooth[down * width + col]!) /
				(Math.max(up - down, 1) * cellHeightKm);
			const i = row * width + col;
			jxx[i] = gx * gx;
			jxy[i] = gx * gy;
			jyy[i] = gy * gy;
		}
	}
	return {
		smooth,
		jxx: boxBlur(jxx, width, height, wrapX, TENSOR_SMOOTH),
		jxy: boxBlur(jxy, width, height, wrapX, TENSOR_SMOOTH),
		jyy: boxBlur(jyy, width, height, wrapX, TENSOR_SMOOTH)
	};
}
