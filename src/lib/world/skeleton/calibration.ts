import type { CalibrationWorld } from './calibrationWorld.js';
import {
	bifurcationRatios,
	floorWidths,
	hackFit,
	hortonCounts,
	hypsometry,
	median,
	sampleWindow,
	slopeStats,
	valleyCrossSections,
	valleyDensity,
	windowRelief
} from './geomorphometry.js';

/**
 * The calibration of the relief skeleton against real ranges: every
 * measure the specs gate, with its band and the published source of the
 * band. See `docs/relief-skeleton/calibration.md`.
 */

export interface Measure {
	id: string;
	/** The spec scenario it checks. */
	scenario: string;
	label: string;
	unit: string;
	band: readonly [number, number];
	source: string;
	/** Gated measures fail the calibration when their median leaves the band. */
	gated: boolean;
}

/** Zooms valley density is measured at, and the zoom slopes are measured at. */
export const DENSITY_ZOOMS = [9, 10, 11, 12, 13, 14] as const;
export const SLOPE_ZOOM = 13;
/** Slopes: squares this wide round each window, sampled this finely, km. */
export const SLOPE_SQUARE_KM = 10;
export const SLOPE_STEP_KM = 0.09;
/** Relief: sampled this finely in each window, km. */
export const RELIEF_STEP_KM = 0.1;

export const MEASURES: readonly Measure[] = [
	{
		id: 'hack',
		scenario: "Hack's law",
		label: 'Hack exponent',
		unit: '',
		band: [0.5, 0.62],
		source: 'Hack 1957; Rigon et al. 1996',
		gated: true
	},
	{
		id: 'bifurcation',
		scenario: 'Bifurcation ratio',
		label: 'Bifurcation ratio, median',
		unit: '',
		band: [3, 5],
		source: 'Horton 1945; Strahler 1957',
		gated: true
	},
	{
		id: 'bifurcationMin',
		scenario: 'Bifurcation ratio',
		label: 'Bifurcation ratio, lowest',
		unit: '',
		band: [2, Infinity],
		source: 'Horton 1945; Strahler 1957',
		gated: true
	},
	{
		id: 'bifurcationMax',
		scenario: 'Bifurcation ratio',
		label: 'Bifurcation ratio, highest',
		unit: '',
		band: [0, 7],
		source: 'Horton 1945; Strahler 1957',
		gated: true
	},
	{
		id: 'relief',
		scenario: 'Relief within a window',
		label: 'Relief within 5 km',
		unit: 'm',
		band: [1000, 2000],
		source: 'Montgomery & Brandon 2002',
		gated: true
	},
	{
		id: 'hypsometry',
		scenario: 'Hypsometry',
		label: '(mean - min) / (max - min)',
		unit: '',
		band: [0.35, 0.6],
		source: 'Strahler 1952; Pike & Wilson 1971',
		gated: true
	},
	{
		id: 'floorExponent',
		scenario: 'Floors widen with the area drained',
		label: 'Floor width exponent',
		unit: '',
		band: [0.25, 0.45],
		source: 'Clubb et al. 2022; Brocard & van der Beek 2006',
		gated: true
	},
	{
		id: 'floorAt1000',
		scenario: 'Floors widen with the area drained',
		label: 'Floor width at 1,000 km²',
		unit: 'km',
		band: [0.2, 2.5],
		source: 'Brocard & van der Beek 2006, via Clubb et al. 2022',
		gated: true
	},
	{
		id: 'slope',
		scenario: 'Mountain slopes like real ranges',
		label: `Mean slope at 90 m, zoom ${SLOPE_ZOOM}`,
		unit: '°',
		band: [22, 35],
		source: 'Montgomery & Brandon 2002; Burbank et al. 1996',
		gated: true
	},
	{
		id: 'steep',
		scenario: 'Mountain slopes like real ranges',
		label: 'Share steeper than 45°',
		unit: '',
		band: [0, 0.1],
		source: 'heuristic, no direct source',
		gated: true
	},
	{
		id: 'flat',
		scenario: 'Mountain slopes like real ranges',
		label: 'Share flatter than 5°',
		unit: '',
		band: [0, 0.12],
		source: 'heuristic, no direct source',
		gated: true
	},
	{
		id: 'density14',
		scenario: 'Valley density grows with zoom',
		label: 'Valley density at zoom 14',
		unit: 'km⁻¹',
		band: [1.2, 5],
		source: 'Perron et al. 2009; Roering et al. 2007 (upper edge: resolution)',
		gated: true
	},
	{
		id: 'densityGrowth',
		scenario: 'Valley density grows with zoom',
		label: 'Valley density, zoom 14 over zoom 9',
		unit: '',
		band: [3, Infinity],
		source: 'follows from the density band',
		gated: true
	},
	{
		id: 'densityFalls',
		scenario: 'Valley density grows with zoom',
		label: 'Zooms where density falls',
		unit: '',
		band: [0, 0],
		source: 'follows from the density band',
		gated: true
	}
];

/** Measures of the straight-belt fixture rather than of the calibration worlds. */
export const BELT_MEASURES: readonly Measure[] = [
	{
		id: 'outletRatio',
		scenario: 'Outlets spaced by the range’s width',
		label: 'Half-width over outlet spacing',
		unit: '',
		band: [1.6, 2.6],
		source: 'Hovius 1996, via Talling et al. 1997',
		gated: true
	}
];

/** What a world is measured as: a value per measure id, and what is only reported. */
export interface WorldMeasures {
	values: Record<string, number>;
	reported: Record<string, number | string>;
}

export interface MeasureOptions {
	/** Skip the close-zoom measures, the slowest: slopes and valley density. */
	quick?: boolean;
	/** Slopes over this many windows only, the first. */
	slopeWindows?: number;
}

/** Every measure of one calibration world. */
export function measureWorld(cw: CalibrationWorld, options: MeasureOptions = {}): WorldMeasures {
	const values: Record<string, number> = {};
	const reported: Record<string, number | string> = {};
	const hack = hackFit(cw.curves, cw.prepared);
	values.hack = hack.exponent;
	reported.hackCoefficient = hack.coefficient;
	reported.hackAnchors = hack.count;
	const counts = hortonCounts(cw.curves.valleys.order);
	const ratios = bifurcationRatios(counts);
	values.bifurcation = median(ratios);
	values.bifurcationMin = ratios.length ? Math.min(...ratios) : NaN;
	values.bifurcationMax = ratios.length ? Math.max(...ratios) : NaN;
	reported.streams = counts.join('/');
	reported.valleyAnchors = cw.valleys.count;
	reported.ridgeAnchors = cw.ridges.count;
	reported.windows = cw.windows.length;

	const relief: number[] = [];
	const hyps: number[] = [];
	for (const w of cw.windows) {
		const sample = sampleWindow(cw.elevation, w, RELIEF_STEP_KM);
		relief.push(windowRelief(sample));
		hyps.push(hypsometry(sample));
	}
	values.relief = median(relief);
	values.hypsometry = median(hyps);
	const floors = floorWidths(cw.elevation, valleyCrossSections(cw.curves, cw.prepared));
	values.floorExponent = floors.exponent;
	values.floorAt1000 = floors.at1000;
	reported.floors = floors.count;

	if (!options.quick) {
		const level = (zoom: number) => cw.detail.levelForZoom(zoom);
		const elevationAt = (zoom: number) => {
			const l = level(zoom);
			return (x: number, y: number) => cw.detail.elevation(x, y, l);
		};
		const slopes = cw.windows
			.slice(0, options.slopeWindows ?? cw.windows.length)
			.map((w) => slopeStats(elevationAt(SLOPE_ZOOM), w.x, w.y, SLOPE_SQUARE_KM, SLOPE_STEP_KM));
		values.slope = median(slopes.map((s) => s.mean));
		values.steep = median(slopes.map((s) => s.steep));
		values.flat = median(slopes.map((s) => s.flat));
		const densities = DENSITY_ZOOMS.map((zoom) =>
			median(cw.windows.map((w) => valleyDensity(elevationAt(zoom), w, zoom)))
		);
		values.density14 = densities[densities.length - 1]!;
		values.densityGrowth = densities[densities.length - 1]! / densities[0]!;
		let falls = 0;
		for (let k = 1; k < densities.length; k++) if (densities[k]! < densities[k - 1]!) falls++;
		values.densityFalls = falls;
		reported.densities = densities.map((d) => d.toFixed(2)).join(' / ');
		reported.levels = DENSITY_ZOOMS.map(level).join(' / ');
	}
	return { values, reported };
}

/** Whether a value lies in its band. */
export function inBand(measure: Measure, value: number): boolean {
	return value >= measure.band[0] && value <= measure.band[1];
}
