import { siteFinder, siteNetOf } from '../../geometry/sphericalVoronoi.js';
import type { SiteNet } from '../../geometry/sphericalVoronoi.js';
import { createSurfaceNoise } from '../surfaceNoise.js';
import { rngFromString } from '../rng.js';
import { CubeSphereGrid } from '../../fields/cubeSphere.js';
import { asLonLat, gridOf } from '../../fields/grid.js';
import type { FieldGrid } from '../../fields/grid.js';
import type { LonLatGrid } from '../../fields/lonLatGrid.js';
import { runoff } from '../water/computeWater.js';
import { circulationFactor, localLapseRate, moistureSupply } from './circulation.js';
import { latitudeTemperature } from './insolation.js';
import {
	createSeasonalForcing,
	equilibriumHarmonics,
	responseTime,
	seasonalAnomaly
} from './seasons.js';
import { potentialEvaporation, seasonalEvaporation } from './evaporation.js';
import { estimateLakes } from './lakes.js';
import { climateOnSphere } from './onSphere.js';
import type { ClimateBudget, ClimateInput, ClimateOutput } from './types.js';
import { runInline } from '../../parallel/rows.js';
import type { RowKernel, RowOutput, RowSteps } from '../../parallel/rows.js';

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
 * With "Conserve moisture" on, the wind then walks the rows a second time to
 * settle the rainfall: rain is exactly what the air loses, and the sea, lakes
 * and land put back what they evaporate. The temperatures keep to the first
 * walk's rainfall, so they do not depend on the switch.
 *
 * Not an atmospheric simulation: one zonal pass, no feedback, and in
 * particular no snow albedo - which is why the deep continental interiors come
 * out milder than the real Siberia.
 */
/** Temperature above which the ground is counted as growing, in Celsius. */
const GROWING_THRESHOLD = 5;
/** Width of the microclimate pattern, in cells. */
const MICROCLIMATE_CELLS = 3;
/**
 * How much faster than "Drying per degree" air dries over land while moisture
 * is conserved, and how many degrees of travel wring as much water from it as
 * a climb of one kilometre, at an "Orographic drying" of 1.
 *
 * The two parameters are quoted for rain and drying as separate rates, where
 * a climb takes twenty times the water it rains and so does most of the
 * drying. Here all the water a climb takes falls on the slope: it has to take
 * far less, and the plains more, for coasts, interiors and rain shadows to
 * keep the rainfall they had.
 */
const CONSERVED_DRYING = 4.5;
const CLIMB_DEGREES = 5;
/**
 * How the moist layer over open water deepens with the overturning. Sinking
 * air holds it shallow, so the air loads less water under the subtropical
 * ridge than under the belts either side; without this the ridge's air would
 * carry as much inland, rain it all out in the end, and leave no dry belt.
 */
const MOIST_LAYER_EXPONENT = 0.5;
export function computeClimate(input: ClimateInput): ClimateOutput {
	return runInline(climateSteps(input));
}

/**
 * The computation as passes of rows, to run inline or by bands on a pool of
 * threads (`runRows`): the same climate to the bit either way. The wind
 * walks each row on its own; only the eddies' mixing of rainfall across
 * latitudes, between the two passes, needs every row at once.
 */
export function* climateSteps(input: ClimateInput): RowSteps<ClimateOutput> {
	const whole = gridOf(input.grid);
	if (whole instanceof CubeSphereGrid) return yield* climateOnSphere(whole, input);
	const started = Date.now();
	const { params } = input;
	const grid = asLonLat(whole);
	const { columns: width, rows: height } = grid;
	const cells = width * height;

	// --- temperature at sea level, and the wind's walk ---
	const air = yield {
		name: 'climateAir',
		kernel: climateAir as RowKernel<never>,
		shared: input,
		rows: height,
		width
	};
	const continentality = air.continentality as Float32Array;
	const airMoisture = air.moisture as Float32Array;
	const mixed = mixedRows(grid, input.landMask);
	evenRows(width, airMoisture, mixed);
	evenRows(width, continentality, mixed, input.landMask);
	let moisture = airMoisture;
	const supply = air.supply as Float64Array;
	const seaLevelTemperature = latitudeTemperature(params);

	// --- moisture ---
	// Eddies mix air across latitudes, and without that this pass leaves each
	// row to carry its own rainfall history from one side of the world to the
	// other. Two neighbouring rows whose land happens to differ - one crossing a
	// ridge a cell earlier than the next - then end up with quite different air,
	// and the map comes out combed into east-west streaks a single cell tall.
	//
	// Only across latitudes, because along the wind the field is already an
	// integration and so already smooth; blurring that direction too would be
	// rubbing out the rain shadows this pass exists to produce.
	// Only the moisture. Continentality comes out of the same walk but is a
	// geometric fact about where a cell sits, not something the air carries, so
	// there is nothing for an eddy to mix - and smearing it would make interiors
	// behave as though the sea were closer than it is.
	const mixing = params.moistureMixing / Math.max(grid.cellHeight, 1e-6);
	blurRows(moisture, width, height, mixing);

	const siteNet = input.regionsOnSphere ? siteNetOf(input.sites) : undefined;
	const surface = yield {
		name: 'climateSurface',
		kernel: climateSurface as RowKernel<never>,
		shared: {
			input,
			temperature: air.temperature as Float32Array,
			moisture,
			continentality,
			...(siteNet ? { siteNet } : {})
		} satisfies ClimateSurfaceShared,
		rows: height,
		width
	};
	const temperature = surface.temperature as Float32Array;
	const summerTemperature = surface.summerTemperature as Float32Array;
	const winterTemperature = surface.winterTemperature as Float32Array;
	const growingSeason = surface.growingSeason as Float32Array;
	const evaporation = surface.evaporation as Float32Array;
	const siteOf = surface.siteOf as Int32Array;

	// --- rain again, the air keeping its water ---
	let lakes: Uint8Array | undefined;
	let budget: ClimateBudget | undefined;
	if (params.conserveMoisture) {
		const walk = (lakes: Uint8Array) => ({
			name: 'climateWater',
			kernel: climateWater as RowKernel<never>,
			shared: { input, temperature, evaporation, supply, lakes } satisfies ClimateWaterShared,
			rows: height,
			width
		});
		lakes = new Uint8Array(cells);
		if (input.drainage) {
			// Lakes are foreseen from the rain there would be without them.
			const rain = (yield walk(lakes)).moisture as Float32Array;
			evenRows(width, rain, mixed);
			blurRows(rain, width, height, mixing);
			lakes = estimateLakes(input, input.drainage, rain, evaporation);
		}
		const water = yield walk(lakes);
		moisture = water.moisture as Float32Array;
		evenRows(width, moisture, mixed);
		blurRows(moisture, width, height, mixing);
		budget = {
			entered: water.entered as Float64Array,
			taken: water.taken as Float64Array,
			rained: water.rained as Float64Array,
			left: water.left as Float64Array
		};
	}
	let minMoisture = Infinity;
	let maxMoisture = -Infinity;
	for (let i = 0; i < cells; i++) {
		const value = moisture[i]!;
		if (value < minMoisture) minMoisture = value;
		if (value > maxMoisture) maxMoisture = value;
	}

	let minTemperature = Infinity;
	let maxTemperature = -Infinity;
	for (let i = 0; i < cells; i++) {
		if (temperature[i]! < minTemperature) minTemperature = temperature[i]!;
		if (temperature[i]! > maxTemperature) maxTemperature = temperature[i]!;
	}
	const widest = surface.widest as Float64Array;
	let maxSeasonalRange = 0;
	for (let row = 0; row < height; row++) {
		if (widest[row]! > maxSeasonalRange) maxSeasonalRange = widest[row]!;
	}

	// --- per-region means ---
	const siteCount = input.sites.length / 2;
	const regionTemperature = new Float32Array(siteCount);
	const regionSummerTemperature = new Float32Array(siteCount);
	const regionWinterTemperature = new Float32Array(siteCount);
	const regionMoisture = new Float32Array(siteCount);
	if (siteCount > 0) {
		const sumTemperature = new Float64Array(siteCount);
		const sumSummer = new Float64Array(siteCount);
		const sumWinter = new Float64Array(siteCount);
		const sumMoisture = new Float64Array(siteCount);
		const counts = new Float64Array(siteCount);
		// Summed in row-major order, as ever, whatever threads found the regions.
		for (let row = 0; row < height; row++) {
			for (let col = 0; col < width; col++) {
				const i = row * width + col;
				const hint = siteOf[i]!;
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
		evaporation,
		...(lakes ? { lakes } : {}),
		...(budget ? { budget } : {}),
		...(input.keepAir
			? { air: { temperature: air.temperature as Float32Array, moisture: airMoisture } }
			: {}),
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

/** How near a pole the wind has no meaningful east, in degrees. */
const POLE_REACH = 2;

/** Whether a grid's rows go round a planet, from pole to pole. */
function goesRound({ wrapX, extent }: LonLatGrid): boolean {
	return wrapX && extent.minY <= -90 && extent.maxY >= 90;
}

/**
 * A planet's rows where what the wind carries is the same all along: those
 * about its poles, under 1,400 km round, and those that never leave land,
 * where the wind has no coast to come from and any start would show.
 */
function mixedRows(grid: LonLatGrid, land: Float32Array): number[] {
	const out: number[] = [];
	if (!goesRound(grid)) return out;
	const { columns, rows } = grid;
	for (let row = 0; row < rows; row++) {
		const isMixed =
			Math.abs(grid.latitude(row)) >= 90 - POLE_REACH ||
			land.subarray(row * columns, (row + 1) * columns).every((value) => value >= 0.5);
		if (isMixed) out.push(row);
	}
	return out;
}

/**
 * Gives every cell of some rows the row's mean, or with `land` every land
 * cell the mean of the row's land.
 */
function evenRows(
	columns: number,
	values: Float32Array,
	rows: readonly number[],
	land?: Float32Array
): void {
	for (const row of rows) {
		let sum = 0;
		let count = 0;
		for (let i = row * columns, end = i + columns; i < end; i++) {
			if (land && land[i]! < 0.5) continue;
			sum += values[i]!;
			count++;
		}
		for (let i = row * columns, end = i + columns; i < end; i++)
			if (!land || land[i]! >= 0.5) values[i] = sum / count;
	}
}

/**
 * Rows `from` to `to - 1` of the sea-level temperature and of the wind's
 * walk along each row: the rainfall before eddies mix it across latitudes,
 * and how far inland each cell is. Each row's walk is its own.
 */
export function climateAir(
	input: ClimateInput,
	from: number,
	to: number,
	memo: Map<string, unknown>
): RowOutput {
	const { params } = input;
	const grid = asLonLat(gridOf(input.grid));
	const width = grid.columns;
	const offset = from * width;
	const cells = (to - from) * width;
	const temperature = new Float32Array(cells);
	const continentality = new Float32Array(cells);
	const moisture = new Float32Array(cells);
	// What the sea would load the air with, kept for the second walk.
	const supply = new Float64Array(cells);
	const noise = remember(memo, 'temperature', () =>
		createSurfaceNoise(rngFromString(`${input.seed}::temperature`), grid.extent)
	);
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
	// Sea level only for now. How fast it cools with height depends on how wet
	// the air is, which the moisture pass below has not worked out yet - and it
	// can wait, because that pass only reads the temperature over water, where
	// there is no height to cool through.
	const seaLevelTemperature = remember(memo, 'latitude', () => latitudeTemperature(params));
	for (let row = from; row < to; row++) {
		const latitude = grid.latitude(row);
		const base = seaLevelTemperature(latitude);
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const longitude = grid.longitude(col);
			temperature[i - offset] =
				base + params.temperatureNoise * noise.fbm(longitude, latitude, noiseParams);
		}
	}

	// --- moisture ---
	// Two passes on a wrapped world so an air mass that circles the globe
	// arrives with the moisture it actually had, not a cold start.
	const passes = grid.wrapX ? 2 : 1;
	const round = goesRound(grid);
	for (let row = from; row < to; row++) {
		const latitude = grid.latitude(row);
		const direction = prevailingWind(latitude);
		// Rising air rains harder and so dries the air mass faster; sinking air
		// does neither, which is why a desert's air is not actually dry - it
		// carries its water on to rain somewhere else.
		const overturning = circulationFactor(latitude, params.circulationStrength);
		// Start from the upwind edge and walk with the wind.
		const start = direction > 0 ? 0 : width - 1;
		let carried = 0.5;

		// Distance covered by one step along this row, in degrees of arc.
		const stepDegrees = grid.cellWidth[row]!;
		// About a pole the wind goes round in a small circle: however far it has
		// blown, it is no further from the sea it left than across the circle.
		const farthest = round ? 2 * (90 - Math.abs(latitude)) : Infinity;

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
		for (let pass = 0; pass < passes; pass++) {
			// Round a planet the air comes back to where it started as it is, on
			// land that lies there too.
			if (!round) crest = landRun = 0;
			for (let step = 0; step < width; step++) {
				const col = grid.column(start + direction * step);
				if (col < 0) break;
				const i = row * width + col;
				const elevation = Math.max(0, input.height[i]!);

				if (input.landMask[i]! < 0.5) {
					// Over water the air takes moisture back up towards what it could
					// hold at this temperature, and forgets the ranges it crossed
					// before. Warm seas load it far more heavily than cold ones.
					const capacity = (supply[i - offset] ||= moistureSupply(temperature[i - offset]!));
					const uptake = 1 - Math.exp(-params.evaporationPerDegree * stepDegrees);
					carried = Math.max(0, carried + (capacity - carried) * uptake);
					crest = 0;
					landRun = 0;
					continentality[i - offset] = 0;
					moisture[i - offset] = carried * overturning * params.baseRainfall;
				} else {
					landRun += stepDegrees;
					continentality[i - offset] =
						1 - Math.exp(-Math.min(landRun, farthest) / Math.max(params.maritimeReach, 1e-6));
					const liftKm = Math.max(0, elevation - crest) / 1000;
					crest = Math.max(crest, elevation);
					// Rain rate, not rain per cell: an intensity at a place, which
					// must not change when the grid does. The lift is therefore
					// expressed per degree of arc travelled.
					const liftRate = liftKm / Math.max(stepDegrees, 1e-6);
					moisture[i - offset] =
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
	return { temperature, continentality, moisture, supply };
}

/** What the cooling and seasonal pass reads besides the input: the first pass's results, rainfall mixed. */
interface ClimateSurfaceShared {
	input: ClimateInput;
	/** Sea-level temperature, rainfall and continentality of every cell. */
	temperature: Float32Array;
	moisture: Float32Array;
	continentality: Float32Array;
	/** The regions' net, where they are cells of the sphere. */
	siteNet?: SiteNet;
}

/** What the second walk reads besides the input: the ground's climate, and the lakes. */
interface ClimateWaterShared {
	input: ClimateInput;
	/** Annual mean at the ground. */
	temperature: Float32Array;
	evaporation: Float32Array;
	/** What each sea cell would load the air with, 0 on land. */
	supply: Float64Array;
	/** 1 in a lake. */
	lakes: Uint8Array;
}

/**
 * Rows `from` to `to - 1` of the rainfall of air that keeps its water, before
 * eddies mix it across latitudes, with each row's account of it.
 *
 * The wind walks each row as in `climateAir`, and carries the same measure of
 * water, 1 being saturated air at 15 C. That much air brings
 * `baseRainfall / drying` mm of rain, times degrees, across the map, which
 * turns a share lost into a rainfall: a flat coast gets the rain it has
 * without the switch, and it falls off with exactly the water the air has left.
 */
export function climateWater(shared: ClimateWaterShared, from: number, to: number): RowOutput {
	const { input, temperature, evaporation, supply, lakes } = shared;
	const { params } = input;
	const grid = asLonLat(gridOf(input.grid));
	const width = grid.columns;
	const offset = from * width;
	const moisture = new Float32Array((to - from) * width);
	const entered = new Float64Array(to - from);
	const taken = new Float64Array(to - from);
	const rained = new Float64Array(to - from);
	const left = new Float64Array(to - from);
	// Air that never dried would hold an endless store of water.
	const drying = Math.max(CONSERVED_DRYING * params.dryingPerDegree, 1e-6);
	const flux = params.baseRainfall / drying;
	const climbDegrees = CLIMB_DEGREES * params.orographicDrying;
	const recycling = Math.min(1, Math.max(0, params.recycling ?? 0));
	const passes = grid.wrapX ? 2 : 1;
	const round = goesRound(grid);
	for (let row = from; row < to; row++) {
		const latitude = grid.latitude(row);
		const direction = prevailingWind(latitude);
		const overturning = circulationFactor(latitude, params.circulationStrength);
		const start = direction > 0 ? 0 : width - 1;
		const stepDegrees = Math.max(grid.cellWidth[row]!, 1e-6);
		const uptake = 1 - Math.exp(-params.evaporationPerDegree * stepDegrees);
		const depth = overturning ** MOIST_LAYER_EXPONENT;
		let carried = 0.5;
		let crest = 0;
		for (let pass = 0; pass < passes; pass++) {
			// Only the last lap counts: a planet's first one finds what the air comes round with.
			const came = carried;
			let gained = 0;
			let fallen = 0;
			if (!round) crest = 0;
			for (let step = 0; step < width; step++) {
				const col = grid.column(start + direction * step);
				if (col < 0) break;
				const i = row * width + col;
				let rain: number;
				if (input.landMask[i]! < 0.5 || lakes[i]) {
					// Open water rains as the air over it would, and evaporates that
					// and whatever else fills the air towards what it can hold. Air
					// too wet for a colder sea sheds the difference as rain.
					const next =
						carried + ((supply[i]! || moistureSupply(temperature[i]!)) * depth - carried) * uptake;
					const usual = next * overturning * drying * stepDegrees;
					const evaporated = Math.max(0, next - carried + usual);
					rain = carried + evaporated - next;
					gained += evaporated;
					carried = next;
					// A lake lies on the ground the air has climbed to; the sea does not.
					crest = input.landMask[i]! < 0.5 ? 0 : Math.max(crest, input.height[i]!);
				} else {
					const elevation = Math.max(0, input.height[i]!);
					const liftKm = Math.max(0, elevation - crest) / 1000;
					crest = Math.max(crest, elevation);
					// Travel and climb both take a share of what the air holds, and
					// that share is the rain.
					rain =
						carried * -Math.expm1(-drying * (overturning * stepDegrees + climbDegrees * liftKm));
					carried -= rain;
					// What the ground does not shed evaporates, and part of it rejoins
					// the air to fall again further on.
					const fall = (rain * flux) / stepDegrees;
					const back = (recycling * (fall - runoff(fall, evaporation[i]!)) * stepDegrees) / flux;
					carried += back;
					gained += back;
				}
				moisture[i - offset] = (rain * flux) / stepDegrees;
				fallen += rain;
			}
			entered[row - from] = came * flux;
			taken[row - from] = gained * flux;
			rained[row - from] = fallen * flux;
			left[row - from] = carried * flux;
		}
	}
	return { moisture, entered, taken, rained, left };
}

/**
 * Rows `from` to `to - 1` of the temperature cooled with height, of the
 * seasons, of the potential evaporation, and of the region each cell is in;
 * with each row's widest seasonal swing.
 */
export function climateSurface(
	shared: ClimateSurfaceShared,
	from: number,
	to: number,
	memo: Map<string, unknown>
): RowOutput {
	const { input, moisture, continentality } = shared;
	const { params } = input;
	const grid = asLonLat(gridOf(input.grid));
	const width = grid.columns;
	const offset = from * width;
	const cells = (to - from) * width;
	// This band's own copy: the shared field is never written.
	const temperature = shared.temperature.slice(offset, offset + cells);
	const summerTemperature = new Float32Array(cells);
	const winterTemperature = new Float32Array(cells);
	const growingSeason = new Float32Array(cells);
	const evaporation = new Float32Array(cells);
	const widest = new Float64Array(to - from);

	// --- cooling with height ---
	// Now that the rainfall is known, each place cools through its own air.
	//
	// The second term is what stops the map coming out as a contour map. A cell
	// is twenty-odd kilometres across, and real ground that size is never one
	// elevation: it spans hillside, valley floor and ridge, each with its own
	// climate, and the single number stored here is only their average. Letting
	// the temperature wander by about what that unresolved relief is worth gives
	// biome boundaries the raggedness they have in life.
	//
	// Keyed to the local relief rather than applied flat, so it roughens
	// mountains - which is where the banding was - and leaves plains and
	// coastlines as smooth as they were measured to be.
	const microclimate = remember(memo, 'microclimate', () =>
		createSurfaceNoise(rngFromString(`${input.seed}::microclimate`), grid.extent)
	);
	const microFrequency = 1 / Math.max(MICROCLIMATE_CELLS * grid.cellSize, 1e-6);
	for (let row = from; row < to; row++) {
		const latitude = grid.latitude(row);
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			const altitudeKm = Math.max(0, input.height[i]!) / 1000;
			if (altitudeKm > 0) {
				const lapse = localLapseRate(params.lapseRate, moisture[i]!);
				const longitude = grid.longitude(col);
				const unresolved = localRelief(input.height, grid, i);
				temperature[i - offset] =
					temperature[i - offset]! -
					lapse * altitudeKm +
					params.microclimate *
						lapse *
						(unresolved / 1000) *
						microclimate.raw(longitude, latitude, microFrequency);
			}
		}
	}

	// --- seasons ---
	// The forcing is the same for every cell in a row, so its harmonics are
	// computed once per latitude; what differs from cell to cell is only how
	// much of that swing the surface can follow.
	const forcing = remember(memo, 'forcing', () => createSeasonalForcing(params, 48, 3));
	const samples = forcing.samples;
	const scratch = new Float64Array(samples);
	const harmonicCos = new Float64Array(forcing.harmonics);
	const harmonicSin = new Float64Array(forcing.harmonics);
	const anomaly = new Float64Array(samples);
	const oceanTau = responseTime(params.oceanHeatDepth, params.seasonalDamping);
	for (let row = from; row < to; row++) {
		const latitude = grid.latitude(row);
		let maxSeasonalRange = 0;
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
			const mean = temperature[i - offset]!;
			if (input.landMask[i]! < 0.5) {
				summerTemperature[i - offset] = mean + oceanHigh;
				winterTemperature[i - offset] = mean + oceanLow;
				growingSeason[i - offset] = 0;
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
			summerTemperature[i - offset] = high;
			winterTemperature[i - offset] = low;
			growingSeason[i - offset] = growing / samples;
			if (high - low > maxSeasonalRange) maxSeasonalRange = high - low;
		}
		widest[row - from] = maxSeasonalRange;

		if (params.evaporationModel !== 'seasonal') {
			for (let i = row * width - offset, end = i + width; i < end; i++) {
				evaporation[i] = potentialEvaporation(temperature[i]!);
			}
			continue;
		}
		const seasonal = seasonalEvaporation(latitude, params.axialTilt);
		// Every sea cell of a row swings alike, so only its mean tells it apart.
		const atSea = tabulate((mean) => seasonal(mean, mean + oceanHigh, mean + oceanLow));
		for (let col = 0; col < width; col++) {
			const i = row * width + col;
			evaporation[i - offset] =
				input.landMask[i]! < 0.5
					? summerTemperature[i - offset]! > 0
						? atSea(temperature[i - offset]!)
						: 0
					: seasonal(
							temperature[i - offset]!,
							summerTemperature[i - offset]!,
							winterTemperature[i - offset]!
						);
		}
	}

	// The region of each cell, by its nearest site.
	const siteCount = input.sites.length / 2;
	const siteOf = new Int32Array(siteCount > 0 ? cells : 0);
	if (siteCount > 0) {
		const nearest = remember(memo, 'sites', () =>
			siteFinder({ sites: input.sites, siteNet: shared.siteNet })
		)();
		for (let row = from; row < to; row++) {
			const y = grid.latitude(row);
			for (let col = 0; col < width; col++) {
				siteOf[(row - from) * width + col] = nearest(grid.longitude(col), y);
			}
		}
	}
	return {
		temperature,
		summerTemperature,
		winterTemperature,
		growingSeason,
		evaporation,
		widest,
		siteOf
	};
}

/** Steps of the table, in Celsius: over a step, evaporation is straight to within a millimetre. */
const TABLE_STEP = 0.25;

/** `f` read off a table of its values, each worked out the first time it is needed. */
function tabulate(f: (x: number) => number): (x: number) => number {
	const values = new Map<number, number>();
	const at = (k: number) => {
		let value = values.get(k);
		if (value === undefined) values.set(k, (value = f(k * TABLE_STEP)));
		return value;
	};
	let last = NaN;
	let low = 0;
	let high = 0;
	return (x) => {
		const k = Math.floor(x / TABLE_STEP);
		if (k !== last) {
			last = k;
			low = at(k);
			high = at(k + 1);
		}
		return low + (high - low) * (x / TABLE_STEP - k);
	};
}

/** What `memo` holds under `key`, made by `make` the first time. */
function remember<T>(memo: Map<string, unknown>, key: string, make: () => T): T {
	let value = memo.get(key) as T | undefined;
	if (value === undefined) {
		value = make();
		memo.set(key, value);
	}
	return value;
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

/**
 * Height a cell's neighbourhood spans, in metres.
 *
 * A stand-in for the relief the grid is too coarse to hold: where neighbouring
 * cells differ by hundreds of metres, the ground inside any one of them does
 * too.
 */
function localRelief(height: Float32Array, grid: FieldGrid, i: number): number {
	let low = height[i]!;
	let high = low;
	for (let d = 1; d <= 8; d++) {
		const j = grid.neighbour(i, d);
		if (j < 0) continue;
		const value = height[j]!;
		if (value < low) low = value;
		if (value > high) high = value;
	}
	return Number.isFinite(high - low) ? high - low : 0;
}

/**
 * Blurs a field along the column direction only, with a Gaussian of `sigma`
 * rows. Separable and one-dimensional, so it costs a handful of multiplies per
 * cell.
 */
function blurRows(field: Float32Array, width: number, height: number, sigma: number): void {
	if (!(sigma > 0.05) || height < 3) return;
	const radius = Math.max(1, Math.min(Math.ceil(sigma * 2.5), height - 1));
	const kernel = new Float64Array(radius * 2 + 1);
	let total = 0;
	for (let k = -radius; k <= radius; k++) {
		const weight = Math.exp(-(k * k) / (2 * sigma * sigma));
		kernel[k + radius] = weight;
		total += weight;
	}
	for (let k = 0; k < kernel.length; k++) kernel[k] = kernel[k]! / total;

	// Row by row, each output row summing the source rows in the same order.
	const source = field.slice();
	const sums = new Float64Array(width);
	for (let row = 0; row < height; row++) {
		sums.fill(0);
		for (let k = -radius; k <= radius; k++) {
			// Clamped at the poles: there is nothing beyond them to mix with.
			const from = Math.min(Math.max(row + k, 0), height - 1) * width;
			const weight = kernel[k + radius]!;
			for (let col = 0; col < width; col++) sums[col] = sums[col]! + source[from + col]! * weight;
		}
		field.set(sums, row * width);
	}
}
