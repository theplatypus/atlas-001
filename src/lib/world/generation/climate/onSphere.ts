import { convert, rasterOver, readAlike } from '../../fields/adapters.js';
import { CubeSphereGrid } from '../../fields/cubeSphere.js';
import { gridOf } from '../../fields/grid.js';
import { nearestSite, siteFinder, siteNetOf } from '../../geometry/sphericalVoronoi.js';
import type { RegionSites } from '../../geometry/sphericalVoronoi.js';
import type { RowKernel, RowOutput, RowSteps } from '../../parallel/rows.js';
import { climateSteps } from './computeClimate.js';
import type { ClimateInput, ClimateOutput } from './types.js';

/**
 * The climate of a planet on a cube-sphere. The wind walks along parallels,
 * so the ground is read onto a raster from pole to pole, the climate worked
 * out there, and its results read back. Region means are taken on the
 * cube-sphere, by area.
 */
export function* climateOnSphere(
	grid: CubeSphereGrid,
	input: ClimateInput
): RowSteps<ClimateOutput> {
	const started = Date.now();
	const raster = rasterOver(grid);
	const { height, landMask, drainage } = input;
	const land = convert(landMask, grid, raster, 'nearest');
	const climate = yield* climateSteps({
		...input,
		grid: raster.spec,
		height: convert(height, grid, raster, 'smooth'),
		landMask: land,
		sites: new Float64Array(0),
		...(drainage
			? { drainage: { ...drainage, ground: { grid: grid.spec, height, landMask } } }
			: {})
	});

	// Land reads land and sea reads sea, so a coast keeps its two climates.
	const [
		temperature,
		summerTemperature,
		winterTemperature,
		moisture,
		growingSeason,
		continentality,
		evaporation,
		airMoisture
	] = readAlike(land, raster, landMask, grid, [
		climate.temperature,
		climate.summerTemperature,
		climate.winterTemperature,
		climate.moisture,
		climate.growingSeason,
		climate.continentality,
		climate.evaporation,
		...(climate.air ? [climate.air.moisture] : [])
	]) as [
		Float32Array,
		Float32Array,
		Float32Array,
		Float32Array,
		Float32Array,
		Float32Array,
		Float32Array,
		Float32Array?
	];

	const siteCount = input.sites.length / 2;
	let siteOf: ArrayLike<number> | undefined;
	if (siteCount > 0) {
		const siteNet = input.regionsOnSphere ? siteNetOf(input.sites) : undefined;
		({ siteOf } = yield {
			name: 'climateSites',
			kernel: climateSites as RowKernel<never>,
			shared: {
				size: grid.size,
				sites: input.sites,
				...(siteNet ? { siteNet } : {})
			} satisfies ClimateSitesShared,
			rows: grid.rows,
			width: grid.columns
		});
	}
	const [regionTemperature, regionSummerTemperature, regionWinterTemperature, regionMoisture] =
		meansOf(grid, siteCount, siteOf, [temperature, summerTemperature, winterTemperature, moisture]);

	return {
		...climate,
		temperature,
		summerTemperature,
		winterTemperature,
		growingSeason,
		continentality,
		moisture,
		evaporation,
		...(climate.air && airMoisture
			? {
					air: {
						temperature: convert(climate.air.temperature, raster, grid, 'smooth'),
						moisture: airMoisture
					}
				}
			: {}),
		...(climate.lakes
			? { lakes: Uint8Array.from(convert(climate.lakes, raster, grid, 'nearest')) }
			: {}),
		regionTemperature,
		regionSummerTemperature,
		regionWinterTemperature,
		regionMoisture,
		width: grid.columns,
		height: grid.rows,
		temperatureRange: rangeOf(temperature),
		moistureRange: rangeOf(moisture),
		computeMs: Date.now() - started
	};
}

/** The mean of each of four fields over the cells of each region, by area. */
function meansOf(
	grid: CubeSphereGrid,
	regions: number,
	regionOf: ArrayLike<number> | undefined,
	fields: readonly [Float32Array, Float32Array, Float32Array, Float32Array]
): [Float32Array, Float32Array, Float32Array, Float32Array] {
	const [first, second, third, fourth] = fields;
	// Each region's area, then its sum of each value by area.
	const sums = new Float64Array(5 * regions);
	for (let i = 0; regionOf && i < grid.cellCount; i++) {
		const at = 5 * regionOf[i]!;
		const area = grid.areaKm2(i);
		sums[at] = sums[at]! + area;
		sums[at + 1] = sums[at + 1]! + first[i]! * area;
		sums[at + 2] = sums[at + 2]! + second[i]! * area;
		sums[at + 3] = sums[at + 3]! + third[i]! * area;
		sums[at + 4] = sums[at + 4]! + fourth[i]! * area;
	}
	const mean = (n: number): Float32Array =>
		Float32Array.from({ length: regions }, (_, r) =>
			sums[5 * r]! > 0 ? sums[5 * r + n]! / sums[5 * r]! : 0
		);
	return [mean(1), mean(2), mean(3), mean(4)];
}

function rangeOf(values: Float32Array): [number, number] {
	let low = Infinity;
	let high = -Infinity;
	for (let i = 0; i < values.length; i++) {
		const value = values[i]!;
		if (value < low) low = value;
		if (value > high) high = value;
	}
	return [low, high];
}

interface ClimateSitesShared extends RegionSites {
	/** Cells along a face's side. */
	size: number;
}

/** The region of each cell in rows `from` to `to - 1` of a cube-sphere, by its nearest site. */
export function climateSites(
	shared: ClimateSitesShared,
	from: number,
	to: number,
	memo: Map<string, unknown>
): RowOutput {
	const grid = gridOf({ kind: 'cube', size: shared.size }) as CubeSphereGrid;
	const { siteNet } = shared;
	if (siteNet) {
		const cells = (to - from) * grid.columns;
		const out = new Int32Array(cells);
		const towards: [number, number, number] = [0, 0, 0];
		let site = 0;
		for (let k = 0; k < cells; k++) {
			grid.directionOf(from * grid.columns + k, towards);
			out[k] = site = nearestSite(siteNet, towards[0], towards[1], towards[2], site);
		}
		return { siteOf: out };
	}
	let finder = memo.get('sites') as ReturnType<typeof siteFinder> | undefined;
	if (!finder) memo.set('sites', (finder = siteFinder(shared)));
	const nearest = finder();
	const { columns } = grid;
	const siteOf = new Int32Array((to - from) * columns);
	const at: [number, number] = [0, 0];
	for (let k = 0; k < siteOf.length; k++) {
		grid.lonLatOf(from * columns + k, at);
		siteOf[k] = nearest(at[0], at[1]);
	}
	return { siteOf };
}
