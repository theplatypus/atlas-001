import { Delaunay } from 'd3-delaunay';
import { clamp } from '../noise.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import { rngFromString } from '../rng.js';
import { wrapColumn } from '../flow/computeFlow.js';
import { latitudeTemperature } from './insolation.js';
import type { ClimateInput, ClimateOutput } from './types.js';

/**
 * Phase 8 climate, as a pure function.
 *
 * Temperature is a latitude gradient, cooled by altitude and roughened by a
 * little noise so the bands are not perfectly straight.
 *
 * Moisture is advected rather than measured. Air enters from upwind carrying
 * whatever it picked up over water, and drops a share of it on every land cell
 * it crosses - more where the ground climbs. That single rule produces the
 * three things a distance-to-ocean model cannot: wet windward coasts, dry
 * interiors, and rain shadows behind mountains.
 *
 * Not an atmospheric simulation: one zonal pass, no seasons, no feedback.
 */
export function computeClimate(input: ClimateInput): ClimateOutput {
	const started = Date.now();
	const { extent, params, geometry } = input;
	const width = input.width;
	const height = input.gridHeight;
	const cells = width * height;
	const spanY = extent.maxY - extent.minY;
	const spanX = extent.maxX - extent.minX;

	const temperature = new Float32Array(cells);
	const moisture = new Float32Array(cells);
	const noise = createSurfaceNoise(rngFromString(`${input.seed}::temperature`), extent);
	const noiseParams = {
		octaves: 3,
		frequency: 1 / Math.max(params.temperatureNoiseScale, 1e-6),
		persistence: 0.5,
		lacunarity: 2
	};

	// --- temperature ---
	// The latitude profile comes from the annual sunlight the axial tilt
	// produces, flattened by however much heat the planet moves poleward. Built
	// once, because normalising it means integrating over the sphere.
	const seaLevelTemperature = latitudeTemperature(params);
	let minTemperature = Infinity;
	let maxTemperature = -Infinity;
	for (let row = 0; row < height; row++) {
		const latitude = extent.minY + ((row + 0.5) / height) * spanY;
		const base = seaLevelTemperature(latitude);
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const longitude = extent.minX + ((col + 0.5) / width) * spanX;
			const altitudeKm = Math.max(0, input.height[i]!) / 1000;
			const value =
				base -
				params.lapseRate * altitudeKm +
				params.temperatureNoise * noise.fbm(longitude, latitude, noiseParams);
			temperature[i] = value;
			if (value < minTemperature) minTemperature = value;
			if (value > maxTemperature) maxTemperature = value;
		}
	}

	// --- moisture ---
	let minMoisture = Infinity;
	let maxMoisture = -Infinity;
	// Two passes on a wrapped world so an air mass that circles the globe
	// arrives with the moisture it actually had, not a cold start.
	const passes = geometry.wrapX ? 2 : 1;
	for (let row = 0; row < height; row++) {
		const latitude = extent.minY + ((row + 0.5) / height) * spanY;
		const direction = prevailingWind(latitude);
		// Start from the upwind edge and walk with the wind.
		const start = direction > 0 ? 0 : width - 1;
		let carried = 0.5;

		// Distance covered by one step along this row, in degrees of arc.
		const stepDegrees = geometry.cellWidth[row] ?? 1;

		for (let pass = 0; pass < passes; pass++) {
			// Highest ground the air has crossed since it was last over water.
			// Only climbing *above* that wrings out more moisture: once an air
			// mass has been lifted over a range and dried, the next peak of the
			// same height takes nothing more from it. Without this, every bump in
			// the terrain dries the air a little and a continent's interior ends
			// up at zero rainfall however gentle the coefficients are.
			let crest = 0;
			for (let step = 0; step < width; step++) {
				const col = wrapColumn(start + direction * step, width, geometry.wrapX);
				if (col < 0) break;
				const i = row * width + col;
				const elevation = Math.max(0, input.height[i]!);

				if (input.landMask[i]! < 0.5) {
					// Over water the air takes moisture back up, faster when warm,
					// and forgets the ranges it crossed before.
					const capacity = clamp((temperature[i]! + 10) / 40, 0.05, 1);
					const uptake = 1 - Math.exp(-params.evaporationPerDegree * stepDegrees);
					carried = clamp(carried + (capacity - carried) * uptake, 0, 1);
					crest = 0;
					moisture[i] = carried * params.baseRainfall;
				} else {
					const liftKm = Math.max(0, elevation - crest) / 1000;
					crest = Math.max(crest, elevation);
					// Rain rate, not rain per cell: an intensity at a place, which
					// must not change when the grid does. The lift is therefore
					// expressed per degree of arc travelled.
					const liftRate = liftKm / Math.max(stepDegrees, 1e-6);
					moisture[i] = carried * (params.baseRainfall + params.orographicRainfall * liftRate);
					// Decay with distance travelled and with height gained, both in
					// units that do not depend on the resolution.
					carried *= Math.exp(
						-params.dryingPerDegree * stepDegrees - params.orographicDrying * liftKm
					);
					carried = clamp(carried, 0, 1);
				}
			}
		}
	}
	for (let i = 0; i < cells; i++) {
		const value = moisture[i]!;
		if (value < minMoisture) minMoisture = value;
		if (value > maxMoisture) maxMoisture = value;
	}

	// --- per-region means ---
	const siteCount = input.sites.length / 2;
	const regionTemperature = new Float32Array(siteCount);
	const regionMoisture = new Float32Array(siteCount);
	if (siteCount > 0) {
		const delaunay = new Delaunay(input.sites);
		const sumTemperature = new Float64Array(siteCount);
		const sumMoisture = new Float64Array(siteCount);
		const counts = new Float64Array(siteCount);
		let hint = 0;
		for (let row = 0; row < height; row++) {
			const y = extent.minY + ((row + 0.5) / height) * spanY;
			for (let col = 0; col < width; col++) {
				const x = extent.minX + ((col + 0.5) / width) * spanX;
				hint = delaunay.find(x, y, hint);
				const i = row * width + col;
				sumTemperature[hint] = sumTemperature[hint]! + temperature[i]!;
				sumMoisture[hint] = sumMoisture[hint]! + moisture[i]!;
				counts[hint] = counts[hint]! + 1;
			}
		}
		for (let i = 0; i < siteCount; i++) {
			const samples = counts[i]!;
			regionTemperature[i] = samples > 0 ? sumTemperature[i]! / samples : 0;
			regionMoisture[i] = samples > 0 ? sumMoisture[i]! / samples : 0;
		}
	}

	return {
		temperature,
		moisture,
		width,
		height,
		temperatureRange: [finite(minTemperature), finite(maxTemperature)],
		equatorTemperature: seaLevelTemperature(0),
		poleTemperature: seaLevelTemperature(90),
		moistureRange: [finite(minMoisture), finite(maxMoisture)],
		regionTemperature,
		regionMoisture,
		computeMs: Date.now() - started
	};
}

/**
 * Prevailing zonal wind: +1 blows towards the east, -1 towards the west.
 *
 * The real banding - trades near the equator, westerlies in the mid latitudes,
 * polar easterlies above - because it is what puts wet and dry sides on
 * opposite coasts depending on how far north you are.
 */
export function prevailingWind(latitude: number): 1 | -1 {
	const absolute = Math.abs(latitude);
	if (absolute < 30) return -1;
	if (absolute < 60) return 1;
	return -1;
}

function finite(value: number): number {
	return Number.isFinite(value) ? value : 0;
}
