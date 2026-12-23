import { runInline } from '../parallel/rows.js';
import type { RowSteps } from '../parallel/rows.js';
import { hashString } from '../generation/rng.js';
import { prepareTerrainGrid } from '../generation/height/landTerrain.js';
import type { TerrainGrid } from '../generation/height/landTerrain.js';
import { computeDomain } from './domain.js';
import type { SkeletonDomain } from './domain.js';
import { chooseSpacing, latticePoints } from './points.js';
import type { LatticePoints, LatticeSpacing } from './points.js';
import { buildGraph } from './graph.js';
import type { PointGraph } from './graph.js';
import { pointFields } from './fields.js';
import type { PointFields } from './fields.js';
import { solveStreamPower } from './solver.js';
import type { Drainage } from './solver.js';
import { bedElevations, glaciate } from './relief.js';
import { preclimateSteps, preclimateSampler } from './preclimate.js';
import type { Preclimate, PreclimateSample } from './preclimate.js';
import { iceBalance } from './massBalance.js';
import { extractSkeleton } from './extract.js';
import type { Extracted } from './extract.js';
import type { SkeletonInput, SkeletonOutput, SkeletonRidges, SkeletonValleys } from './types.js';

/** Most anchors, valleys and ridges together, a world stores. */
export const MAX_ANCHORS = 60_000;
/** A crest clears every valley bed within this many of the finest point spacings: about a wall's width. */
const RIDGE_REACH = 2;
/** A stored valley gathers at least this many of the finest points' areas. */
export const STORE_POINTS = 1;
/** Ice gained in a year that counts as a full gain, mm of water. */
const FULL_BALANCE = 1000;
/** The least and most a point's runoff counts for in the power to erode, against the mean. */
const DRIEST = 0.1;
const WETTEST = 3;

/** Every step of a skeleton's making, for the tests that look inside. */
export interface SkeletonBuild {
	prepared: TerrainGrid;
	domain: SkeletonDomain;
	/** The climate before any valley is cut, where the relief reads it. */
	preclimate?: Preclimate;
	spacing?: LatticeSpacing;
	points?: LatticePoints;
	graph?: PointGraph;
	fields?: PointFields;
	drainage?: Drainage;
	/** Bed elevation per point, after the ice. */
	z?: Float64Array;
	glacial?: Float32Array;
	extracted: Extracted;
	storeArea: number;
}

/** The terrain grid the skeleton and the height stage both build on. */
export function skeletonTerrain(input: SkeletonInput): TerrainGrid {
	return prepareTerrainGrid({
		seed: input.heightSeed,
		extent: input.extent,
		landMask: input.landMask,
		landMaskWidth: input.landMaskWidth,
		landMaskHeight: input.landMaskHeight,
		params: input.heightParams,
		...(input.tectonics
			? {
					tectonics: input.tectonics,
					tectonicsWidth: input.tectonicsWidth!,
					tectonicsHeight: input.tectonicsHeight!
				}
			: {}),
		...(input.hotspotRelief && input.sutureRelief
			? {
					hotspotRelief: input.hotspotRelief,
					sutureRelief: input.sutureRelief,
					intraplateWidth: input.intraplateWidth!,
					intraplateHeight: input.intraplateHeight!
				}
			: {})
	});
}

export function buildSkeleton(input: SkeletonInput): SkeletonBuild {
	return runInline(buildSkeletonSteps(input));
}

function* buildSkeletonSteps(input: SkeletonInput): RowSteps<SkeletonBuild> {
	const prepared = skeletonTerrain(input);
	const domain = computeDomain(prepared, input.extent);
	const rainErosion = Math.min(1, Math.max(0, input.params.rainErosion ?? 0));
	const climateIce = input.params.snowline === 'climate';
	const preclimate =
		input.climateParams && (climateIce || rainErosion > 0)
			? yield* preclimateSteps(
					prepared,
					domain,
					input.climateSeed ?? input.seed,
					input.climateParams
				)
			: undefined;
	const sampler = preclimate && preclimateSampler(preclimate, input.extent, domain.wrapX);
	if (domain.coreCells === 0) {
		return {
			prepared,
			domain,
			...(preclimate ? { preclimate } : {}),
			extracted: { valleys: emptyValleys(), ridges: emptyRidges() },
			storeArea: 0
		};
	}
	const seedWord = hashString(`${input.seed}::skeleton`)[0];
	const spacing = chooseSpacing(domain, input.params.pointBudget);
	const points = latticePoints(domain, seedWord, spacing);
	const graph = buildGraph(points, input.extent);
	const fields = pointFields(points, prepared, domain);
	const drainage = solveStreamPower(graph, points, fields, {
		strikeAlignment: input.params.strikeAlignment,
		seedWord,
		...(sampler && rainErosion > 0 ? { wetness: wetness(points, sampler.runoff, rainErosion) } : {})
	});
	const z = bedElevations(graph, fields, drainage, input.params.erosion);
	const finest = spacing.spacingKm * spacing.spacingKm;
	const local: PreclimateSample = { mean: 0, warmest: 0, coldest: 0, lapse: 0, rainfall: 0 };
	const { glacial } = glaciate(
		z,
		fields.target,
		points.y,
		drainage,
		points.areaKm2,
		finest,
		input.params.glaciation,
		...(sampler && climateIce
			? [
					(i: number, ground: number) =>
						Math.min(
							1,
							Math.max(
								-1,
								iceBalance(sampler.at(points.x[i]!, points.y[i]!, local), ground) / FULL_BALANCE
							)
						)
				]
			: [])
	);
	const extract = (storeArea: number): Extracted =>
		extractSkeleton({
			graph,
			points,
			drainage,
			z,
			target: fields.target,
			glacial,
			extent: input.extent,
			storeArea,
			reachKm: RIDGE_REACH * spacing.spacingKm
		});
	let storeArea = STORE_POINTS * finest;
	let extracted = extract(storeArea);
	while (extracted.valleys.count + extracted.ridges.count > MAX_ANCHORS) {
		storeArea *= 1.5;
		extracted = extract(storeArea);
	}
	return {
		prepared,
		domain,
		...(preclimate ? { preclimate } : {}),
		spacing,
		points,
		graph,
		fields,
		drainage,
		z,
		glacial,
		extracted,
		storeArea
	};
}

/**
 * How much water each point sheds against the domain's mean, to the power
 * `strength`: 1 everywhere at 0.
 */
function wetness(
	points: LatticePoints,
	runoffAt: (x: number, y: number) => number,
	strength: number
): Float64Array {
	const n = points.count;
	const share = new Float64Array(n);
	let total = 0;
	let area = 0;
	for (let i = 0; i < n; i++) {
		share[i] = runoffAt(points.x[i]!, points.y[i]!);
		total += share[i]! * points.areaKm2[i]!;
		area += points.areaKm2[i]!;
	}
	const mean = total / area;
	for (let i = 0; i < n; i++) {
		share[i] = mean > 0 ? Math.min(WETTEST, Math.max(DRIEST, (share[i]! / mean) ** strength)) : 1;
	}
	return share;
}

/**
 * Generates the relief skeleton: a pure function of its input, the same on
 * every thread. See the relief-skeleton spec.
 */
export function generateSkeleton(input: SkeletonInput): SkeletonOutput {
	return runInline(skeletonSteps(input));
}

/** The same, its climate worked out by bands on a pool of threads where there is one. */
export function* skeletonSteps(input: SkeletonInput): RowSteps<SkeletonOutput> {
	const started = Date.now();
	const build = yield* buildSkeletonSteps(input);
	return {
		...build.extracted,
		spacingKm: build.spacing?.spacingKm ?? 0,
		pointCount: build.points?.count ?? 0,
		storeArea: build.storeArea,
		...(build.preclimate
			? {
					runoff: {
						data: build.preclimate.runoff,
						width: build.preclimate.width,
						height: build.preclimate.height
					}
				}
			: {}),
		computeMs: Date.now() - started
	};
}

function emptyValleys(): SkeletonValleys {
	return {
		count: 0,
		x: new Float64Array(0),
		y: new Float64Array(0),
		z: new Float32Array(0),
		area: new Float32Array(0),
		glacial: new Float32Array(0),
		outlet: new Uint8Array(0),
		down: new Int32Array(0),
		order: new Uint8Array(0),
		stem: new Int32Array(0),
		cell: new Int32Array(0)
	};
}

function emptyRidges(): SkeletonRidges {
	return {
		count: 0,
		x: new Float64Array(0),
		y: new Float64Array(0),
		z: new Float32Array(0),
		cells: new Int32Array(0),
		links: new Int32Array(0),
		linkRidge: new Int32Array(0)
	};
}
