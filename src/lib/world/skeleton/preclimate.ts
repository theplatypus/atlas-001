import type { RowSteps } from '../parallel/rows.js';
import { climateSteps } from '../generation/climate/computeClimate.js';
import { localLapseRate } from '../generation/climate/circulation.js';
import type { ClimateParams } from '../generation/climate/types.js';
import { CubeSphereGrid } from '../fields/cubeSphere.js';
import { asLonLat, cubeSphereGrid, lonLatGrid, newLocated, readBetween } from '../fields/grid.js';
import type { FieldGrid, Located } from '../fields/grid.js';
import { LonLatGrid } from '../fields/lonLatGrid.js';
import type { LandSample, TerrainGrid } from '../generation/height/landTerrain.js';
import { runoff } from '../generation/water/computeWater.js';
import type { Position } from '../geometry/geometry.js';
import { INSIDE } from './domain.js';
import type { SkeletonDomain } from './domain.js';

/** Height cells along each side of a preliminary climate cell. */
const COARSENING = 4;
/**
 * How far up from the uplands to the uncut high ground the mountains' mean
 * height stands once their valleys are cut: what the wind has to climb.
 */
export const MEAN_SHARE = 0.7;

/**
 * The climate as it is before any valley is cut: the climate stage's own
 * model on a grid four times coarser than the height grid's. Mountains are
 * shaped by it, since the climate stage only runs once they stand.
 */
export interface Preclimate {
	grid: FieldGrid;
	/** Annual mean at sea level, and how far the warmest and coldest months stand from it. */
	seaLevel: Float32Array;
	warmest: Float32Array;
	coldest: Float32Array;
	/** Cooling with height, Celsius a kilometre. */
	lapse: Float32Array;
	/** Annual rainfall and runoff, mm. */
	rainfall: Float32Array;
	runoff: Float32Array;
}

/** The preliminary climate at a point, temperatures at sea level. */
export interface PreclimateSample {
	mean: number;
	warmest: number;
	coldest: number;
	lapse: number;
	rainfall: number;
}

/** The ground the preliminary climate blows over: 0 at sea. */
function preliminaryGround(
	prepared: TerrainGrid,
	domain: SkeletonDomain,
	grid: FieldGrid
): { ground: Float32Array; land: Float32Array } {
	const { columns: width, rows: height } = grid;
	const { terrain } = prepared;
	const place: Position = [0, 0];
	const ground = new Float32Array(grid.cellCount);
	const land = new Float32Array(grid.cellCount);
	const sample: LandSample = { value: 0, mountain: 0 };
	for (let row = 0; row < height; row++) {
		const r0 = Math.floor((row * prepared.height) / height);
		const r1 = Math.max(r0 + 1, Math.floor(((row + 1) * prepared.height) / height));
		for (let col = 0; col < width; col++) {
			const c0 = Math.floor((col * prepared.width) / width);
			const c1 = Math.max(c0 + 1, Math.floor(((col + 1) * prepared.width) / width));
			let count = 0;
			let inside = 0;
			let coast = 0;
			let tectonic = 0;
			let hot = 0;
			let suture = 0;
			for (let r = r0; r < r1; r++) {
				for (let c = c0; c < c1; c++) {
					const j = r * prepared.width + c;
					if (prepared.mask[j]! < 0.5) continue;
					count++;
					if (domain.cls[j] === INSIDE) inside++;
					coast += prepared.coast[j]!;
					tectonic += prepared.tectonics?.[j] ?? 0;
					hot += prepared.hotspot?.[j] ?? 0;
					suture += prepared.suture?.[j] ?? 0;
				}
			}
			if (2 * count < (r1 - r0) * (c1 - c0)) continue;
			const i = row * width + col;
			grid.lonLatOf(i, place);
			terrain.land(
				place[0],
				place[1],
				Math.max(0, coast / count),
				tectonic / count,
				hot / count,
				suture / count,
				sample
			);
			const target = Math.min(sample.value, terrain.params.maxElevation);
			const base = Math.max(0, Math.min(target, sample.value - sample.mountain));
			// Valleys take their share only where the skeleton cuts them.
			ground[i] = target - (inside / count) * (1 - MEAN_SHARE) * (target - base);
			land[i] = 1;
		}
	}
	return { ground, land };
}

/**
 * A grid of cells `COARSENING` to a side. On a cube-sphere they are whole
 * blocks of the faces' cells, or about that where a face has no whole number.
 */
function coarser(grid: FieldGrid): FieldGrid {
	if (grid instanceof CubeSphereGrid) {
		return cubeSphereGrid(Math.max(2, Math.round(grid.size / COARSENING)));
	}
	return lonLatGrid(
		asLonLat(grid).extent,
		Math.max(1, Math.round(grid.columns / COARSENING)),
		Math.max(1, Math.round(grid.rows / COARSENING))
	);
}

/** Works the preliminary climate out from the ground as it stands before its valleys. */
export function* preclimateSteps(
	prepared: TerrainGrid,
	domain: SkeletonDomain,
	seed: string,
	params: ClimateParams
): RowSteps<Preclimate> {
	const grid = coarser(domain.grid);
	const cells = grid.cellCount;
	const { ground, land } = preliminaryGround(prepared, domain, grid);
	const climate = yield* climateSteps({
		seed,
		grid: grid.spec,
		height: ground,
		landMask: land,
		params,
		sites: new Float64Array(0),
		keepAir: true
	});
	const air = climate.air!;
	const warmest = new Float32Array(cells);
	const coldest = new Float32Array(cells);
	const lapse = new Float32Array(cells);
	const water = new Float32Array(cells);
	for (let i = 0; i < cells; i++) {
		// The seasons swing about the mean by as much at every height.
		warmest[i] = climate.summerTemperature[i]! - climate.temperature[i]!;
		coldest[i] = climate.winterTemperature[i]! - climate.temperature[i]!;
		lapse[i] = localLapseRate(params.lapseRate, air.moisture[i]!);
		water[i] = runoff(climate.moisture[i]!, climate.evaporation[i]!);
	}
	return {
		grid,
		seaLevel: air.temperature,
		warmest,
		coldest,
		lapse,
		rainfall: climate.moisture,
		runoff: water
	};
}

/** Reads the preliminary climate at any point, between its cells. */
export function preclimateSampler(climate: Preclimate): {
	at(x: number, y: number, out: PreclimateSample): PreclimateSample;
	runoff(x: number, y: number): number;
} {
	const { grid, seaLevel, warmest, coldest, lapse, rainfall } = climate;
	const place = newLocated();
	const locate = (x: number, y: number): Located =>
		grid instanceof LonLatGrid ? grid.locateScaled(x, y, place) : grid.locate(x, y, 'wrap', place);
	return {
		at(x, y, out) {
			// The four cells are worked out once for every field.
			const { a, b, c, d, tx, ty } = locate(x, y);
			const wa = (1 - tx) * (1 - ty);
			const wb = tx * (1 - ty);
			const wc = (1 - tx) * ty;
			const wd = tx * ty;
			const read = (data: Float32Array): number =>
				data[a]! * wa + data[b]! * wb + data[c]! * wc + data[d]! * wd;
			out.mean = read(seaLevel);
			out.warmest = out.mean + read(warmest);
			out.coldest = out.mean + read(coldest);
			out.lapse = read(lapse);
			out.rainfall = read(rainfall);
			return out;
		},
		runoff: (x, y) => readBetween(climate.runoff, grid.locate(x, y, 'wrap', place))
	};
}
