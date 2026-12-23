import type { WorldExtent } from '../model/types.js';
import { spansGlobe } from '../model/types.js';
import { createSurfaceNoise } from '../generation/surfaceNoise.js';
import { rngFromString } from '../generation/rng.js';
import { sampleBicubic } from './bicubic.js';
import type { DetailLake, DetailLakes } from './snapshot.js';

/**
 * The shore's own detail: octaves from a base wavelength of so many stored
 * cells, each half as long and half as strong as the one before. All of them
 * together stay under the lake indicator's 1, so no stored cell's centre ever
 * changes sides.
 */
const SHORE_WAVELENGTH_CELLS = 1.5;
const SHORE_AMPLITUDE = 0.3;
/** Share of its weight an octave has at the first level that adds it. */
const NEW_OCTAVE_SHARE = 0.5;
/**
 * The steepest the lake potential can rise, per stored cell: the interpolated
 * indicator, and each octave of the shore. A potential of p is then at least
 * `p` over this many cells from the shore, whatever its slope there.
 */
const INDICATOR_SLOPE = 4;
const OCTAVE_SLOPE = 1;
/** How far the ground beside a lake is held above its water, metres, and how fast it may then fall. */
const BANK_METRES = 200;
const BANK_GRADE = 0.05;
/** The shore lies within this many cells of the stored lake cells' edges. */
const SHORE_OVERHANG = 0.5;
/** Cells from a lake within which its banks are held up. */
const REACH = 2;
const METRES_PER_DEGREE = 111_195;

export interface Lakes {
	/**
	 * The lakes' potential: positive in a lake, negative outside, 0 along the
	 * shore. The stored lake cells smoothly interpolated, plus the shore's own
	 * detail up to a level.
	 */
	potential(x: number, y: number, level: number): number;
	/** The lake of the nearest stored lake cell, when one lies next to the place. */
	nearest(x: number, y: number): DetailLake | undefined;
	/** The lake a place on land is in at a level. */
	at(x: number, y: number, level: number): DetailLake | undefined;
	/**
	 * Ground on land made to agree with the lakes at a level: at least 1 m
	 * under water inside one, at least 1 m above it for 200 m around, and no
	 * lower beyond than a gentle fall from there.
	 */
	hold(x: number, y: number, level: number, elevation: number): number;
	/** Whether a place is within a couple of cells of a lake: everywhere else, none of the above applies. */
	close(x: number, y: number): boolean;
}

/** The lakes at every level of detail, from the stored lake cells. */
export function createLakes(
	lakes: DetailLakes | undefined,
	seed: string,
	extent: WorldExtent
): Lakes | undefined {
	if (!lakes || lakes.list.length === 0) return undefined;
	const { field, list } = lakes;
	const { width, height, data } = field;
	const planet = spansGlobe(extent);
	const cellX = (extent.maxX - extent.minX) / width;
	const cellY = (extent.maxY - extent.minY) / height;
	const byIndex = new Map(list.map((lake) => [lake.index, lake]));
	// 1 in a lake, -1 outside; and the cells within reach of one.
	const inside = { ...field, data: new Float32Array(width * height).fill(-1) };
	const reached = new Uint8Array(width * height);
	const column = (c: number) => (planet ? ((c % width) + width) % width : c);
	for (let r = 0; r < height; r++) {
		for (let c = 0; c < width; c++) {
			if (!(data[r * width + c]! > 0)) continue;
			inside.data[r * width + c] = 1;
			for (let j = Math.max(0, r - REACH); j <= Math.min(height - 1, r + REACH); j++) {
				for (let i = c - REACH; i <= c + REACH; i++) {
					const at = column(i);
					if (at >= 0 && at < width) reached[j * width + at] = 1;
				}
			}
		}
	}
	const noise = createSurfaceNoise(rngFromString(`${seed}::lakes::shore`), extent);
	const base = 1 / (SHORE_WAVELENGTH_CELLS * Math.max(cellX, cellY));
	const octaves: [Float64Array, Float64Array][] = [];
	const octavesAt = (level: number) => {
		let made = octaves[level];
		if (!made) {
			const frequencies = new Float64Array(level);
			const weights = new Float64Array(level);
			for (let k = 0; k < level; k++) {
				frequencies[k] = base * 2 ** k;
				weights[k] = (SHORE_AMPLITUDE / 2 ** k) * (k === level - 1 ? NEW_OCTAVE_SHARE : 1);
			}
			made = octaves[level] = [frequencies, weights];
		}
		return made;
	};

	const cellAt = (x: number, y: number): number => {
		const c = column(Math.floor((x - extent.minX) / cellX));
		const r = Math.floor((y - extent.minY) / cellY);
		return r * width + c;
	};
	const contains = (x: number, y: number) =>
		(planet || (x >= extent.minX && x <= extent.maxX)) && y >= extent.minY && y <= extent.maxY;
	const close = (x: number, y: number): boolean => contains(x, y) && reached[cellAt(x, y)] === 1;

	const potential = (x: number, y: number, level: number): number => {
		if (!close(x, y)) return -1;
		const value = sampleBicubic(inside, x, y);
		if (level <= 0) return value;
		const [frequencies, weights] = octavesAt(level);
		return value + noise.rawSum(x, y, frequencies, weights);
	};

	/** The lake cell nearest a place, within `reach` cells: its lake, and the metres to its edge. */
	const found = { lake: undefined as DetailLake | undefined, metres: Infinity };
	const search = (x: number, y: number, reach: number): typeof found => {
		found.lake = undefined;
		found.metres = Infinity;
		const u = (x - extent.minX) / cellX;
		const v = (y - extent.minY) / cellY;
		const metresX = cellX * METRES_PER_DEGREE * Math.cos((y * Math.PI) / 180);
		const metresY = cellY * METRES_PER_DEGREE;
		const c0 = Math.floor(u);
		const r0 = Math.floor(v);
		let nearest = Infinity;
		for (let r = Math.max(0, r0 - reach); r <= Math.min(height - 1, r0 + reach); r++) {
			for (let c = c0 - reach; c <= c0 + reach; c++) {
				const i = column(c);
				if (i < 0 || i >= width) continue;
				const id = data[r * width + i]!;
				if (!(id > 0)) continue;
				const toCentre = Math.hypot(u - c - 0.5, v - r - 0.5);
				if (toCentre < nearest) {
					nearest = toCentre;
					found.lake = byIndex.get(Math.round(id) - 1);
				}
				const dx = Math.max(0, c - u, u - c - 1) * metresX;
				const dy = Math.max(0, r - v, v - r - 1) * metresY;
				found.metres = Math.min(found.metres, Math.hypot(dx, dy));
			}
		}
		return found;
	};

	const cellMetres = (y: number) =>
		Math.min(cellX * Math.cos((y * Math.PI) / 180), cellY) * METRES_PER_DEGREE;

	return {
		potential,
		close,
		nearest: (x, y) => (close(x, y) ? search(x, y, 1).lake : undefined),
		at: (x, y, level) => (potential(x, y, level) > 0 ? search(x, y, 1).lake : undefined),
		hold(x, y, level, elevation) {
			if (!close(x, y)) return elevation;
			const p = potential(x, y, level);
			if (p > 0) {
				const { lake } = search(x, y, 1);
				return lake ? Math.min(elevation, lake.level - 1) : elevation;
			}
			const { lake, metres } = search(x, y, REACH);
			if (!lake) return elevation;
			const size = cellMetres(y);
			// The least the shore can be away: by the potential, close to it, and
			// by the stored cells, further out where the potential levels off.
			const away = Math.max(
				(-p / (INDICATOR_SLOPE + OCTAVE_SLOPE * level)) * size,
				metres - SHORE_OVERHANG * size
			);
			const bank = lake.level + 1 - BANK_GRADE * Math.max(0, away - BANK_METRES);
			return Math.max(elevation, bank);
		}
	};
}
