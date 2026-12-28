import { OUTSIDE } from './domain.js';
import type { SkeletonDomain } from './domain.js';
import type { LatticePoints } from './points.js';
import type { TerrainGrid, LandSample } from '../generation/height/landTerrain.js';
import { CubeSphereGrid, FACE_FRAMES } from '../fields/cubeSphere.js';
import { asLonLat, newLocated, readBetween } from '../fields/grid.js';
import type { Located } from '../fields/grid.js';
import { KM_PER_DEGREE } from '../fields/lonLatGrid.js';
import type { Position } from '../geometry/geometry.js';
import { boxBlur } from './blur.js';
import { boxBlurOn } from '../generation/gridKernels.js';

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
	const { grid, terrain, mask, coast } = prepared;
	/** A bounded world: water leaves it over its edges. */
	const bounded =
		grid instanceof CubeSphereGrid || asLonLat(grid).wrapX ? undefined : asLonLat(grid);
	const maxElevation = terrain.params.maxElevation;
	const target = new Float64Array(n);
	const base = new Float64Array(n);
	const outlet = new Uint8Array(n);
	const sample: LandSample = { value: 0, mountain: 0 };
	const place = newLocated();
	const at = (data: Float32Array | undefined): number => (data ? readBetween(data, place) : 0);

	// The terrain's noise has no detail finer than two height cells, so where
	// there are fewer cells round the domain than points, it is worked out
	// per cell and read between them; otherwise per point.
	const known = targetGrid(prepared, domain, n);
	const { directions } = points;
	/** Finds the cells about a point: from its direction where it has one, with no angles to turn back. */
	const locate = (i: number): void => {
		if (directions && grid instanceof CubeSphereGrid)
			grid.locateDirection(
				directions[3 * i]!,
				directions[3 * i + 1]!,
				directions[3 * i + 2]!,
				place
			);
		else grid.locate(points.x[i]!, points.y[i]!, 'wrap', place);
	};
	for (let i = 0; i < n; i++) {
		const x = points.x[i]!;
		const y = points.y[i]!;
		const cell =
			directions && grid instanceof CubeSphereGrid
				? grid.cellOf(directions[3 * i]!, directions[3 * i + 1]!, directions[3 * i + 2]!)
				: grid.cellAt(x, y);
		const land = cell >= 0 && mask[cell]! >= 0.5;
		if (!land) {
			outlet[i] = 1;
			continue;
		}
		let value: number;
		let uplands: number;
		locate(i);
		if (known) {
			value = readBetween(known.target, place);
			uplands = readBetween(known.base, place);
		} else {
			const distance = Math.max(0, at(coast));
			terrain.land(
				x,
				y,
				distance,
				at(prepared.tectonics),
				at(prepared.hotspot),
				at(prepared.suture),
				sample
			);
			value = Math.min(sample.value, maxElevation);
			uplands = sample.value - sample.mountain;
		}
		target[i] = value;
		base[i] = Math.max(0, Math.min(value, uplands));
		if (points.ring[i]) outlet[i] = 1;
		if (bounded) {
			const { extent } = bounded;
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
		locate(i);
		const bound = readBetween(strike.smooth, place);
		fold[i] = Math.cos((2 * Math.PI * bound) / FOLD_STEP);
		const [jxx, jxy, jyy] = strike.tensorAt(place, points.x[i]!, points.y[i]!);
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
	const { grid, mask, coast, terrain } = prepared;
	const { cls } = domain;
	const cells = grid.cellCount;
	// Every cell next to one with points, so reading between cells finds values.
	const wanted = new Uint8Array(cells);
	let count = 0;
	const want = (i: number): void => {
		if (i < 0 || wanted[i] || mask[i]! < 0.5) return;
		wanted[i] = 1;
		count++;
	};
	for (let i = 0; i < cells; i++) {
		if (cls[i] === OUTSIDE) continue;
		want(i);
		for (let d = 1; d <= 8; d++) want(grid.neighbour(i, d));
	}
	if (count >= points) return undefined;
	const target = new Float32Array(cells);
	const base = new Float32Array(cells);
	const sample: LandSample = { value: 0, mountain: 0 };
	const maxElevation = terrain.params.maxElevation;
	const place: Position = [0, 0];
	for (let i = 0; i < cells; i++) {
		if (!wanted[i]) continue;
		grid.lonLatOf(i, place);
		terrain.land(
			place[0],
			place[1],
			Math.max(0, coast[i]!),
			prepared.tectonics ? prepared.tectonics[i]! : 0,
			prepared.hotspot ? prepared.hotspot[i]! : 0,
			prepared.suture ? prepared.suture[i]! : 0,
			sample
		);
		target[i] = Math.min(sample.value, maxElevation);
		base[i] = sample.value - sample.mountain;
	}
	return { target, base };
}

interface StrikeField {
	/** The mountain bound the slope is that of. */
	smooth: Float32Array;
	/** The tensor at a place, to the east and north there: east-east, east-north and north-north. */
	tensorAt(at: Located, x: number, y: number): readonly [number, number, number];
}

/**
 * The orientation of the mountain bound's slope, as a smoothed structure
 * tensor: its gradient flips across a belt's crest, but the tensor does not,
 * so the belt's direction holds along its whole width.
 */
function strikeField(domain: SkeletonDomain): StrikeField {
	if (domain.grid instanceof CubeSphereGrid) return strikeOnSphere(domain, domain.grid);
	const [panel] = asLonLat(domain.grid).panels();
	const { width, height, wrapX, extent } = panel;
	const smooth = boxBlur(domain.bound, panel, STRIKE_SMOOTH);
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
	const smoothed = [jxx, jxy, jyy].map((j) => boxBlur(j, panel, TENSOR_SMOOTH));
	return {
		smooth,
		tensorAt: (at) => [
			readBetween(smoothed[0]!, at),
			readBetween(smoothed[1]!, at),
			readBetween(smoothed[2]!, at)
		]
	};
}

/**
 * The same on a cube-sphere. East and north turn about at the poles, so slopes
 * are taken along the columns and the rows of each face, its margin included,
 * and turned to the east and north of each place asked for.
 */
function strikeOnSphere(domain: SkeletonDomain, grid: CubeSphereGrid): StrikeField {
	const smooth = boxBlurOn(grid, domain.bound, STRIKE_SMOOTH);
	const { size } = grid;
	const smoothed = [0, 1, 2].map(() => new Float32Array(grid.cellCount));
	for (const panel of grid.panels(TENSOR_SMOOTH + 1)) {
		const { width } = panel;
		const padded = grid.pad(smooth, panel);
		const products = smoothed.map(() => new Float32Array(padded.length));
		const [cc, cr, rr] = products as [Float32Array, Float32Array, Float32Array];
		for (let row = 1; row < width - 1; row++) {
			for (let i = row * width + 1; i < (row + 1) * width - 1; i++) {
				const along = (padded[i + 1]! - padded[i - 1]!) / 2;
				const up = (padded[i + width]! - padded[i - width]!) / 2;
				cc[i] = along * along;
				cr[i] = along * up;
				rr[i] = up * up;
			}
		}
		products.forEach((product, k) =>
			grid.unpad(boxBlur(product, panel, TENSOR_SMOOTH), panel, smoothed[k]!)
		);
	}
	const [cc, cr, rr] = smoothed as [Float32Array, Float32Array, Float32Array];
	const tangents = Float64Array.from({ length: size }, (_, line) => grid.tangent(line));
	const cellKm = grid.cellSize * KM_PER_DEGREE;
	const tensor: [number, number, number] = [0, 0, 0];
	return {
		smooth,
		tensorAt({ a, b, c, d, tx, ty }, x, y) {
			const lambda = (x * Math.PI) / 180;
			const phi = (y * Math.PI) / 180;
			const [ex, ey] = [-Math.sin(lambda), Math.cos(lambda)];
			const [nx, ny, nz] = [-Math.sin(phi) * ey, Math.sin(phi) * ex, Math.cos(phi)];
			tensor.fill(0);
			const add = (cell: number, share: number): void => {
				const col = cell % size;
				const line = (cell / size) | 0;
				const across = tangents[col]!;
				const over = tangents[line % size]!;
				const [, , , ux, uy, uz, vx, vy, vz] = FACE_FRAMES[(line / size) | 0]!;
				// How far one column and one row on lie to the east and north, km.
				const shrink = cellKm / Math.sqrt(1 + across * across + over * over);
				const column = (1 + across * across) * shrink;
				const row = (1 + over * over) * shrink;
				const ce = column * (ux * ex + uy * ey);
				const cn = column * (ux * nx + uy * ny + uz * nz);
				const re = row * (vx * ex + vy * ey);
				const rn = row * (vx * nx + vy * ny + vz * nz);
				const weight = share / (ce * rn - cn * re) ** 2;
				const [p, q, r] = [cc[cell]!, cr[cell]!, rr[cell]!];
				tensor[0] += weight * (rn * rn * p - 2 * rn * cn * q + cn * cn * r);
				tensor[1] += weight * ((rn * ce + cn * re) * q - rn * re * p - cn * ce * r);
				tensor[2] += weight * (re * re * p - 2 * re * ce * q + ce * ce * r);
			};
			add(a, (1 - tx) * (1 - ty));
			add(b, tx * (1 - ty));
			add(c, (1 - tx) * ty);
			add(d, tx * ty);
			return tensor;
		}
	};
}
