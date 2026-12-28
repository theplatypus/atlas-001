import { describe, expect, it } from 'vitest';
import { rasterOver } from '../../src/lib/world/fields/adapters.js';
import { cubeSphereGrid } from '../../src/lib/world/fields/grid.js';
import { computeClimate } from '../../src/lib/world/generation/climate/computeClimate.js';
import type {
	ClimateInput,
	ClimateOutput,
	ClimateParams
} from '../../src/lib/world/generation/climate/types.js';
import { computeFlow } from '../../src/lib/world/generation/flow/computeFlow.js';
import { climateStep } from '../../src/lib/world/generation/steps/climate.js';
import { flowStep } from '../../src/lib/world/generation/steps/flow.js';
import { waterStep } from '../../src/lib/world/generation/steps/water.js';
import type { FlowParams } from '../../src/lib/world/generation/flow/types.js';
import { siteFinder, siteNetOf } from '../../src/lib/world/geometry/sphericalVoronoi.js';

const grid = cubeSphereGrid(96);
const at = grid.directions();
const lonLat = Array.from({ length: grid.cellCount }, (_, i) => grid.lonLatOf(i, [0, 0]));
const faceOf = (i: number) => Math.floor(i / (grid.size * grid.size));

/** Seas and hills all over a planet, with land over both poles. */
const rough = (x: number, y: number, z: number) =>
	900 * Math.sin(3 * x + 1) * Math.cos(4 * y - 2) +
	500 * Math.sin(5 * z + 2 * x) +
	2500 * Math.max(0, Math.abs(z) - 0.9) * 10 -
	100;

function planet(
	ground: (x: number, y: number, z: number) => number = rough,
	params: Partial<ClimateParams> = {}
): ClimateInput {
	const height = Float32Array.from({ length: grid.cellCount }, (_, i) =>
		ground(at[3 * i]!, at[3 * i + 1]!, at[3 * i + 2]!)
	);
	return {
		seed: 'synthetic',
		grid: grid.spec,
		height,
		landMask: height.map((h) => (h > 0 ? 1 : 0)),
		params: { ...climateStep.defaultParams, conserveMoisture: true, ...params },
		sites: new Float64Array(0),
		keepAir: true
	};
}

/** The mean over some cells, by area. */
function meanWhere(values: ArrayLike<number>, wanted: (i: number) => boolean): number {
	let sum = 0;
	let area = 0;
	for (let i = 0; i < grid.cellCount; i++) {
		if (!wanted(i)) continue;
		sum += values[i]! * grid.areaKm2(i);
		area += grid.areaKm2(i);
	}
	return sum / area;
}

describe("a planet's climate", () => {
	it.each([1, -1])('reaches the pole (%i)', (side) => {
		for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
			const { air, poleTemperature } = computeClimate({
				...planet(rough, { axialTilt: 23.5 }),
				seed
			});
			const cap = meanWhere(air!.temperature, (i) => lonLat[i]![1] * side > 88);
			expect(Math.abs(cap - poleTemperature), seed).toBeLessThan(1);
		}
	});

	it('shows no seam between faces', () => {
		const input = planet();
		const { temperature, moisture } = computeClimate(input);
		for (const values of [temperature, moisture]) {
			const within = new Float64Array(18);
			const across = new Float64Array(18);
			for (let i = 0; i < grid.cellCount; i++) {
				const band = Math.min(17, Math.floor((lonLat[i]![1] + 90) / 10));
				for (const d of [2, 4, 5, 7]) {
					const j = grid.neighbour(i, d);
					const difference = Math.abs(values[i]! - values[j]!);
					const kind = faceOf(i) === faceOf(j) ? within : across;
					kind[band] = Math.max(kind[band]!, difference);
				}
			}
			for (let band = 0; band < 18; band++)
				expect(across[band]!, `band ${band}`).toBeLessThanOrEqual(1.01 * within[band]!);
		}
	});

	it('shows no seam where the wind starts its walk', () => {
		// A high continent across the antimeridian, open sea on the other side.
		const input = planet((x, y, z) => 2500 * (-x - 0.3) + 600 * Math.sin(6 * y) * Math.cos(5 * z));
		const climate = computeClimate(input);
		const names = ['summerTemperature', 'winterTemperature', 'moisture', 'continentality'] as const;
		for (const name of names) {
			const values = climate[name];
			const within = new Float64Array(18);
			const across = new Float64Array(18);
			for (let i = 0; i < grid.cellCount; i++) {
				if (input.landMask[i] === 0) continue;
				const [lon, lat] = lonLat[i]!;
				const band = Math.min(17, Math.floor((lat + 90) / 10));
				for (const d of [2, 4, 5, 7]) {
					const j = grid.neighbour(i, d);
					if (input.landMask[j] === 0) continue;
					const difference = Math.abs(values[i]! - values[j]!);
					const kind = Math.abs(lon - lonLat[j]![0]) > 180 ? across : within;
					kind[band] = Math.max(kind[band]!, difference);
				}
			}
			for (let band = 0; band < 18; band++)
				expect(across[band]!, `${name}, band ${band}`).toBeLessThanOrEqual(1.01 * within[band]!);
		}
	});

	it('takes region means by area over the sphere', () => {
		const sites = Float64Array.from([0, 0, 90, 40, -120, -30, 30, 88, 170, 5, -60, -80, -40, 50]);
		const input = { ...planet(), sites, regionsOnSphere: true };
		const climate = computeClimate(input);
		const nearest = siteFinder({ sites, siteNet: siteNetOf(sites) })();
		const siteOf = lonLat.map(([lon, lat]) => nearest(lon, lat));
		for (let r = 0; r < sites.length / 2; r++) {
			const inside = (i: number) => siteOf[i] === r;
			expect(climate.regionMoisture[r]).toBeCloseTo(meanWhere(climate.moisture, inside), 1);
			expect(climate.regionTemperature[r]).toBeCloseTo(meanWhere(climate.temperature, inside), 3);
		}
	});
});

/** Land rainfall in a band of latitudes and longitudes. */
const rainIn = (
	{ moisture }: ClimateOutput,
	{ landMask }: ClimateInput,
	[west, east]: [number, number],
	[south, north]: [number, number]
) =>
	meanWhere(moisture, (i) => {
		const [lon, lat] = lonLat[i]!;
		return landMask[i]! > 0 && lon > west && lon < east && lat > south && lat < north;
	});

/** Ground given by longitude, on every parallel. */
const byLongitude = (ground: (longitude: number) => number) => (x: number, y: number) =>
	ground((Math.atan2(y, x) * 180) / Math.PI);

describe('air that keeps its water, on a planet', () => {
	it('rains exactly what it takes up, lakes and all', () => {
		// Deep hollows among the hills hold the lakes.
		const input = planet(
			(x, y, z) => rough(x, y, z) + 700 * Math.sin(19 * x + 2) * Math.sin(17 * y) + 300,
			{ moistureMixing: 0 }
		);
		const flow = computeFlow({
			extent: { minX: -180, minY: -90, maxX: 180, maxY: 90 },
			grid: grid.spec,
			height: input.height,
			landMask: input.landMask,
			params: flowStep.defaultParams as unknown as FlowParams,
			seed: 3
		});
		const { budget, lakes, moisture } = computeClimate({
			...input,
			drainage: {
				direction: flow.direction,
				filled: flow.filled,
				params: { ...waterStep.defaultParams, sillErosion: 1 }
			}
		});
		expect(lakes!.some((wet) => wet === 1)).toBe(true);
		const raster = rasterOver(grid);
		let fallen = 0;
		for (let row = 0; row < raster.rows; row++) {
			const { entered, taken, rained, left } = budget!;
			// A row of nothing but land can take up nothing, and rain nothing.
			const error = rained[row]! + left[row]! - taken[row]! - entered[row]!;
			expect(Math.abs(error), `row ${row}`).toBeLessThanOrEqual(0.005 * taken[row]! + 1e-9);
			fallen += rained[row]! * raster.cellHeight;
		}
		// What is on the cube-sphere is what the walks counted, over the whole planet.
		const squareDegree = 111.32 * 111.32;
		let shown = 0;
		for (let i = 0; i < grid.cellCount; i++)
			shown += (moisture[i]! * grid.areaKm2(i)) / squareDegree;
		expect(Math.abs(shown / fallen - 1)).toBeLessThan(0.01);
	});

	it('keeps rainfall in its calibrated range', () => {
		const input = planet(byLongitude((x) => (Math.abs(x) < 45 ? 150 : 0)));
		const climate = computeClimate(input);
		const band = (lat: number) => rainIn(climate, input, [-45, 45], [lat - 3, lat + 3]);
		for (const latitude of [5, 25, 45, 65, 80]) {
			expect(band(latitude), `${latitude} degrees`).toBeGreaterThan(80);
			expect(band(latitude), `${latitude} degrees`).toBeLessThan(4000);
		}
		expect(band(25)).toBeLessThan((0.8 * (band(5) + band(50))) / 2);
	});

	it('leaves a rain shadow behind a ridge', () => {
		const input = planet(
			byLongitude((x) => (x < -30 || x > 60 ? 0 : 150 + 2350 * Math.max(0, 1 - Math.abs(x) / 6)))
		);
		const climate = computeClimate(input);
		const about = (x: number) => rainIn(climate, input, [x - 1, x + 1], [42, 48]);
		expect(about(-28)).toBeGreaterThan(1.5 * about(8));
		expect(about(-4), 'soaks the slope it climbs').toBeGreaterThan(1.2 * about(-10));
	});

	it('gets water back from the land it crosses', () => {
		const downwind = (recycling: number) => {
			const input = planet(
				byLongitude((x) => (x < 0 || x > 60 ? 0 : 150)),
				{ recycling }
			);
			return rainIn(computeClimate(input), input, [40, 58], [42, 48]);
		};
		expect(downwind(0.5)).toBeGreaterThan(1.15 * downwind(0));
	});

	it('leaves the temperatures and seasons to the first walk', () => {
		const on = computeClimate(planet());
		const off = computeClimate(planet(rough, { conserveMoisture: false }));
		for (const key of [
			'temperature',
			'summerTemperature',
			'winterTemperature',
			'evaporation'
		] as const)
			expect(on[key]).toEqual(off[key]);
		expect(on.moisture).not.toEqual(off.moisture);
		expect(off.budget).toBeUndefined();
	});
});
