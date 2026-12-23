import type { RowSteps } from '../parallel/rows.js';
import { climateSteps } from '../generation/climate/computeClimate.js';
import { localLapseRate } from '../generation/climate/circulation.js';
import type { ClimateParams } from '../generation/climate/types.js';
import { gridGeometry } from '../generation/gridGeometry.js';
import type { LandSample, TerrainGrid } from '../generation/height/landTerrain.js';
import { runoff } from '../generation/water/computeWater.js';
import type { WorldExtent } from '../model/types.js';
import { INSIDE, sampleGrid } from './domain.js';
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
	width: number;
	height: number;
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
	width: number,
	height: number
): { ground: Float32Array; land: Float32Array } {
	const { extent } = domain;
	const { terrain } = prepared;
	const ground = new Float32Array(width * height);
	const land = new Float32Array(width * height);
	const sample: LandSample = { value: 0, mountain: 0 };
	for (let row = 0; row < height; row++) {
		const r0 = Math.floor((row * prepared.height) / height);
		const r1 = Math.max(r0 + 1, Math.floor(((row + 1) * prepared.height) / height));
		const y = extent.minY + ((row + 0.5) / height) * (extent.maxY - extent.minY);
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
			const x = extent.minX + ((col + 0.5) / width) * (extent.maxX - extent.minX);
			terrain.land(
				x,
				y,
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

/** Works the preliminary climate out from the ground as it stands before its valleys. */
export function* preclimateSteps(
	prepared: TerrainGrid,
	domain: SkeletonDomain,
	seed: string,
	params: ClimateParams
): RowSteps<Preclimate> {
	const { extent } = domain;
	const width = Math.max(1, Math.round(prepared.width / COARSENING));
	const height = Math.max(1, Math.round(prepared.height / COARSENING));
	const cells = width * height;
	const { ground, land } = preliminaryGround(prepared, domain, width, height);
	const climate = yield* climateSteps({
		seed,
		extent,
		height: ground,
		landMask: land,
		width,
		gridHeight: height,
		geometry: gridGeometry(extent, width, height),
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
		width,
		height,
		seaLevel: air.temperature,
		warmest,
		coldest,
		lapse,
		rainfall: climate.moisture,
		runoff: water
	};
}

/** Reads the preliminary climate at any point, between its cells. */
export function preclimateSampler(
	climate: Preclimate,
	extent: WorldExtent,
	wrapX: boolean
): {
	at(x: number, y: number, out: PreclimateSample): PreclimateSample;
	runoff(x: number, y: number): number;
} {
	const { width, height, seaLevel, warmest, coldest, lapse, rainfall } = climate;
	const perX = width / (extent.maxX - extent.minX);
	const perY = height / (extent.maxY - extent.minY);
	return {
		at(x, y, out) {
			// As `sampleGrid`, with the four cells worked out once for every field.
			const fy = Math.min(Math.max((y - extent.minY) * perY - 0.5, 0), height - 1);
			const r0 = Math.floor(fy);
			const r1 = Math.min(r0 + 1, height - 1);
			const ty = fy - r0;
			let fx = (x - extent.minX) * perX - 0.5;
			if (!wrapX) fx = Math.min(Math.max(fx, 0), width - 1);
			let c0 = Math.floor(fx);
			const tx = fx - c0;
			let c1 = c0 + 1;
			if (wrapX) {
				c0 = ((c0 % width) + width) % width;
				c1 = ((c1 % width) + width) % width;
			} else c1 = Math.min(c1, width - 1);
			const i00 = r0 * width + c0;
			const i01 = r0 * width + c1;
			const i10 = r1 * width + c0;
			const i11 = r1 * width + c1;
			const w00 = (1 - tx) * (1 - ty);
			const w01 = tx * (1 - ty);
			const w10 = (1 - tx) * ty;
			const w11 = tx * ty;
			const read = (data: Float32Array): number =>
				data[i00]! * w00 + data[i01]! * w01 + data[i10]! * w10 + data[i11]! * w11;
			out.mean = read(seaLevel);
			out.warmest = out.mean + read(warmest);
			out.coldest = out.mean + read(coldest);
			out.lapse = read(lapse);
			out.rainfall = read(rainfall);
			return out;
		},
		runoff: (x, y) => sampleGrid(climate.runoff, width, height, extent, wrapX, x, y)
	};
}
