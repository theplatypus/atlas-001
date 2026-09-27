import { Delaunay } from 'd3-delaunay';
import { createSurfaceNoise } from '../surfaceNoise.js';
import { rngFromString } from '../rng.js';
import { wrapColumn } from '../flow/computeFlow.js';
import { circulationFactor, moistureSupply } from './circulation.js';
import { latitudeTemperature } from './insolation.js';
import {
	createSeasonalForcing,
	equilibriumHarmonics,
	responseTime,
	seasonalAnomaly
} from './seasons.js';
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
 * Two things it cannot produce on its own, both supplied by `circulation.ts`:
 * how much water the air could hold in the first place, which rises steeply
 * with temperature, and whether the air over this latitude is rising or
 * sinking. Without the second there is no subtropical desert belt and no
 * temperate storm track, and rainfall can only fall off away from the equator,
 * which is not the pattern Earth has.
 *
 * Seasons come last, because they need the other two. The annual mean sets the
 * level, the wind pass says how far from the sea each place is, and the
 * seasonal pass swings the temperature about that mean by however much a
 * surface with that much heat capacity can follow the sunlight.
 *
 * Not an atmospheric simulation: one zonal pass, no feedback, and in
 * particular no snow albedo - which is why the deep continental interiors come
 * out milder than the real Siberia.
 */
/** Temperature above which the ground is counted as growing, in Celsius. */
const GROWING_THRESHOLD = 5;
export function computeClimate(input: ClimateInput): ClimateOutput {
	const started = Date.now();
	const { extent, params, geometry } = input;
	const width = input.width;
	const height = input.gridHeight;
	const cells = width * height;
	const spanY = extent.maxY - extent.minY;
	const spanX = extent.maxX - extent.minX;

	const temperature = new Float32Array(cells);
	const summerTemperature = new Float32Array(cells);
	const winterTemperature = new Float32Array(cells);
	const growingSeason = new Float32Array(cells);
	const continentality = new Float32Array(cells);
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
		// Rising air rains harder and so dries the air mass faster; sinking air
		// does neither, which is why a desert's air is not actually dry - it
		// carries its water on to rain somewhere else.
		const overturning = circulationFactor(latitude, params.circulationStrength);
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
			// Degrees of arc since the air was last over water. The same walk that
			// dries the air also measures how far it is from the sea, which is
			// what decides how hard the seasons bite here.
			let landRun = 0;
			for (let step = 0; step < width; step++) {
				const col = wrapColumn(start + direction * step, width, geometry.wrapX);
				if (col < 0) break;
				const i = row * width + col;
				const elevation = Math.max(0, input.height[i]!);

				if (input.landMask[i]! < 0.5) {
					// Over water the air takes moisture back up towards what it could
					// hold at this temperature, and forgets the ranges it crossed
					// before. Warm seas load it far more heavily than cold ones.
					const capacity = moistureSupply(temperature[i]!);
					const uptake = 1 - Math.exp(-params.evaporationPerDegree * stepDegrees);
					carried = Math.max(0, carried + (capacity - carried) * uptake);
					crest = 0;
					landRun = 0;
					continentality[i] = 0;
					moisture[i] = carried * overturning * params.baseRainfall;
				} else {
					landRun += stepDegrees;
					continentality[i] = 1 - Math.exp(-landRun / Math.max(params.maritimeReach, 1e-6));
					const liftKm = Math.max(0, elevation - crest) / 1000;
					crest = Math.max(crest, elevation);
					// Rain rate, not rain per cell: an intensity at a place, which
					// must not change when the grid does. The lift is therefore
					// expressed per degree of arc travelled.
					const liftRate = liftKm / Math.max(stepDegrees, 1e-6);
					moisture[i] =
						carried * overturning * (params.baseRainfall + params.orographicRainfall * liftRate);
					// Decay with distance travelled and with height gained, both in
					// units that do not depend on the resolution. The distance term
					// carries the same overturning factor as the rainfall, because
					// what leaves the air mass is exactly what fell out of it.
					carried *= Math.exp(
						-params.dryingPerDegree * overturning * stepDegrees - params.orographicDrying * liftKm
					);
					carried = Math.max(0, carried);
				}
			}
		}
	}
	for (let i = 0; i < cells; i++) {
		const value = moisture[i]!;
		if (value < minMoisture) minMoisture = value;
		if (value > maxMoisture) maxMoisture = value;
	}

	// --- seasons ---
	// The forcing is the same for every cell in a row, so its harmonics are
	// computed once per latitude; what differs from cell to cell is only how
	// much of that swing the surface can follow.
	const forcing = createSeasonalForcing(params, 48, 3);
	const samples = forcing.samples;
	const scratch = new Float64Array(samples);
	const harmonicCos = new Float64Array(forcing.harmonics);
	const harmonicSin = new Float64Array(forcing.harmonics);
	const anomaly = new Float64Array(samples);
	const oceanTau = responseTime(params.oceanHeatDepth, params.seasonalDamping);
	let maxSeasonalRange = 0;
	for (let row = 0; row < height; row++) {
		const latitude = extent.minY + ((row + 0.5) / height) * spanY;
		equilibriumHarmonics(
			latitude,
			params.axialTilt,
			params.seasonalDamping,
			forcing,
			scratch,
			harmonicCos,
			harmonicSin
		);
		// Ocean cells all share one response, so it is reconstructed once a row.
		seasonalAnomaly(harmonicCos, harmonicSin, oceanTau, forcing, anomaly);
		let oceanHigh = -Infinity;
		let oceanLow = Infinity;
		for (let k = 0; k < samples; k++) {
			if (anomaly[k]! > oceanHigh) oceanHigh = anomaly[k]!;
			if (anomaly[k]! < oceanLow) oceanLow = anomaly[k]!;
		}

		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const mean = temperature[i]!;
			if (input.landMask[i]! < 0.5) {
				summerTemperature[i] = mean + oceanHigh;
				winterTemperature[i] = mean + oceanLow;
				growingSeason[i] = 0;
				if (oceanHigh - oceanLow > maxSeasonalRange) maxSeasonalRange = oceanHigh - oceanLow;
				continue;
			}

			// Heat capacity is what the air has been sitting over: all ocean at the
			// coast, all land deep inland, mixed in between.
			const inland = continentality[i]!;
			const depth = params.oceanHeatDepth + (params.landHeatDepth - params.oceanHeatDepth) * inland;
			seasonalAnomaly(
				harmonicCos,
				harmonicSin,
				responseTime(depth, params.seasonalDamping),
				forcing,
				anomaly
			);
			let high = -Infinity;
			let low = Infinity;
			let growing = 0;
			for (let k = 0; k < samples; k++) {
				const value = mean + anomaly[k]!;
				if (value > high) high = value;
				if (value < low) low = value;
				if (value >= GROWING_THRESHOLD) growing += 1;
			}
			summerTemperature[i] = high;
			winterTemperature[i] = low;
			growingSeason[i] = growing / samples;
			if (high - low > maxSeasonalRange) maxSeasonalRange = high - low;
		}
	}

	// --- per-region means ---
	const siteCount = input.sites.length / 2;
	const regionTemperature = new Float32Array(siteCount);
	const regionSummerTemperature = new Float32Array(siteCount);
	const regionWinterTemperature = new Float32Array(siteCount);
	const regionMoisture = new Float32Array(siteCount);
	if (siteCount > 0) {
		const delaunay = new Delaunay(input.sites);
		const sumTemperature = new Float64Array(siteCount);
		const sumSummer = new Float64Array(siteCount);
		const sumWinter = new Float64Array(siteCount);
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
				sumSummer[hint] = sumSummer[hint]! + summerTemperature[i]!;
				sumWinter[hint] = sumWinter[hint]! + winterTemperature[i]!;
				sumMoisture[hint] = sumMoisture[hint]! + moisture[i]!;
				counts[hint] = counts[hint]! + 1;
			}
		}
		for (let i = 0; i < siteCount; i++) {
			const cellCount = counts[i]!;
			regionTemperature[i] = cellCount > 0 ? sumTemperature[i]! / cellCount : 0;
			regionSummerTemperature[i] = cellCount > 0 ? sumSummer[i]! / cellCount : 0;
			regionWinterTemperature[i] = cellCount > 0 ? sumWinter[i]! / cellCount : 0;
			regionMoisture[i] = cellCount > 0 ? sumMoisture[i]! / cellCount : 0;
		}
	}

	return {
		temperature,
		summerTemperature,
		winterTemperature,
		growingSeason,
		continentality,
		moisture,
		width,
		height,
		temperatureRange: [finite(minTemperature), finite(maxTemperature)],
		equatorTemperature: seaLevelTemperature(0),
		poleTemperature: seaLevelTemperature(90),
		moistureRange: [finite(minMoisture), finite(maxMoisture)],
		maxSeasonalRange,
		regionTemperature,
		regionSummerTemperature,
		regionWinterTemperature,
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
