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
import { extractSkeleton } from './extract.js';
import type { Extracted } from './extract.js';
import type { SkeletonInput, SkeletonOutput, SkeletonRidges, SkeletonValleys } from './types.js';

/** Most anchors, valleys and ridges together, a world stores. */
export const MAX_ANCHORS = 60_000;
/** A crest clears every valley bed within this many of the finest point spacings: about a wall's width. */
const RIDGE_REACH = 2;
/** A stored valley gathers at least this many of the finest points' areas. */
export const STORE_POINTS = 1;

/** Every step of a skeleton's making, for the tests that look inside. */
export interface SkeletonBuild {
	prepared: TerrainGrid;
	domain: SkeletonDomain;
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
	const prepared = skeletonTerrain(input);
	const domain = computeDomain(prepared, input.extent);
	if (domain.coreCells === 0) {
		return {
			prepared,
			domain,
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
		seedWord
	});
	const z = bedElevations(graph, fields, drainage, input.params.erosion);
	const finest = spacing.spacingKm * spacing.spacingKm;
	const { glacial } = glaciate(
		z,
		fields.target,
		points.y,
		drainage,
		points.areaKm2,
		finest,
		input.params.glaciation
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
 * Generates the relief skeleton: a pure function of its input, the same on
 * every thread. See the relief-skeleton spec.
 */
export function generateSkeleton(input: SkeletonInput): SkeletonOutput {
	const started = Date.now();
	const build = buildSkeleton(input);
	return {
		...build.extracted,
		spacingKm: build.spacing?.spacingKm ?? 0,
		pointCount: build.points?.count ?? 0,
		storeArea: build.storeArea,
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
