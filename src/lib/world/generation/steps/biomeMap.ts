import Graph from 'graphology';
import type { GenerationStep } from '../../pipeline/step.js';
import type { GeometryPatch, WorldPatch } from '../../pipeline/patch.js';
import type { ReadonlyWorld, WorldExtent } from '../../model/types.js';
import {
	ARTIFACT_BIOMES,
	ARTIFACT_BIOME_MAP,
	ARTIFACT_HEIGHT,
	ARTIFACT_LAND_MASK,
	FIELD_BIOME,
	FIELD_LAND_MASK,
	GRAPH_BIOME_MAP
} from '../../model/types.js';
import { BIOMES, BIOME_INDEX } from '../../biome/biomes.js';
import type { BiomeId } from '../../biome/biomes.js';
import { quantize } from '../../geometry/simplify.js';
import { gridGeometry } from '../gridGeometry.js';
import { resampleNearest } from '../resample.js';
import { traceAreas } from '../vector/contour.js';
import { gaussianBlur } from '../vector/smooth.js';
import { signedLand } from '../land.js';

const STEP_ID = 'biomeMap';
export const BIOME_MAP_GEOMETRY_PREFIX = 'biomeMap/';

/** Below this share of land within reach, a cell is too far out to sea to score. */
const MIN_SUPPORT = 0.02;
/**
 * How much of the coast field the sea-ice outline is cut by. Small, so that at
 * the coast the cut wins and the ice meets the shore exactly; elsewhere it
 * only nudges the ice edge, which lies on open water and shows nothing.
 */
const COAST_CUT = 0.25;

export interface BiomeMapParams extends Record<string, unknown> {
	/** Width of the smoothing, in grid cells: how far a biome's outline is rounded. */
	smoothing: number;
	/** How far an outline may move to drop a vertex, in grid cells. */
	simplify: number;
}

export interface BiomeShapeAttributes {
	biome: BiomeId;
	/** Land biomes tile the land; sea ice sits on the water. */
	kind: 'land' | 'ice';
	geometryId: string;
	polygons: number;
	vertices: number;
}

/**
 * Biomes as vector shapes.
 *
 * A biome is a category, so unlike the coast there is nothing between two
 * cells to interpolate: any smoothness has to be made. Each biome becomes a
 * smoothed score - its share of the cells nearby - and its outline is traced
 * where it ties with the strongest other biome. Two neighbours trace the same
 * tie line from the same numbers, so they meet with no gap and no overlap, and
 * the corners that marching squares would cut at forty-five degrees round off
 * into curves. Patches smaller than about two cells across are smoothed away;
 * the biome field itself keeps them.
 *
 * Land biomes are traced among land cells only and run a little way out to
 * sea, where the water polygon from the coastline stage is drawn over them -
 * so every biome stops exactly at the coast without anything having to clip
 * it. Sea ice is the one water biome, cut along the same field as the coast so
 * it meets the shore exactly too.
 */
export const biomeMapStep: GenerationStep<BiomeMapParams> = {
	id: STEP_ID,
	label: 'Biome map',
	description: 'Traces each biome as smooth vector shapes that meet without gaps.',
	inputs: [ARTIFACT_BIOMES, ARTIFACT_LAND_MASK, ARTIFACT_HEIGHT],
	outputs: [ARTIFACT_BIOME_MAP],
	contents: {
		[ARTIFACT_BIOME_MAP]: {
			graphs: [GRAPH_BIOME_MAP],
			geometryPrefixes: [BIOME_MAP_GEOMETRY_PREFIX]
		}
	},

	defaultParams: { smoothing: 0.7, simplify: 0.25 },

	paramSpecs: [
		{
			key: 'smoothing',
			label: 'Biome shape smoothing',
			summary: 'How far biome outlines are rounded; smaller patches drop off the map.',
			unit: 'cells',
			kind: 'number',
			min: 0,
			max: 3,
			step: 0.1
		},
		{
			key: 'simplify',
			label: 'Biome shape simplification',
			summary: 'How far a biome outline may move to drop a vertex.',
			unit: 'cells',
			kind: 'number',
			min: 0,
			max: 2,
			step: 0.05
		}
	],

	run(world, params): WorldPatch {
		const biomes = world.fields.get(FIELD_BIOME);
		const landMask = world.fields.get(FIELD_LAND_MASK);
		const removeAll: GeometryPatch = {
			kind: 'removeGeometryPrefix',
			prefix: BIOME_MAP_GEOMETRY_PREFIX
		};
		if (!biomes || !landMask) {
			return {
				graphChanges: [{ kind: 'removeGraph', graphId: GRAPH_BIOME_MAP }],
				geometryChanges: [removeAll],
				counts: { biomes: 0 }
			};
		}

		const extent = world.metadata.extent;
		const { width, height } = biomes;
		const cells = width * height;
		const wrapX = gridGeometry(extent, width, height).wrapX;
		const coastOnMask = signedLand(world);
		const coast =
			landMask.width === width && landMask.height === height
				? coastOnMask
				: resampleNearest(coastOnMask, landMask.width, landMask.height, width, height);
		const sigma = Math.max(0, params.smoothing);
		const blur = (values: Float32Array) => gaussianBlur(values, width, height, sigma, wrapX);
		const cellSize = Math.max(
			(extent.maxX - extent.minX) / width,
			(extent.maxY - extent.minY) / height
		);
		const tolerance = Math.max(0, params.simplify) * cellSize;
		/**
		 * Traces where a field is positive, over just the rows and columns that
		 * hold any of it plus a cell either side. Most biomes cover a fraction
		 * of a planet, and tracing the whole grid for each was most of this
		 * stage's time. A cell beyond the crop is not positive by construction,
		 * so no shape can reach the crop's edge; columns are only cropped when
		 * the shape does not run round the world, so the seam is never cut.
		 */
		const traceCropped = (field: Float32Array) => {
			let top = height;
			let bottom = -1;
			const columns = new Uint8Array(width);
			for (let r = 0; r < height; r++) {
				for (let c = 0; c < width; c++) {
					if (field[r * width + c]! > 0) {
						if (r < top) top = r;
						if (r > bottom) bottom = r;
						columns[c] = 1;
					}
				}
			}
			if (bottom < 0) return [];
			let left = 0;
			let right = width - 1;
			if (!wrapX || columns.includes(0)) {
				// The narrowest window holding every occupied column, going round
				// the world if that is shorter on a planet.
				left = columns.indexOf(1);
				right = columns.lastIndexOf(1);
			}
			const r0 = Math.max(0, top - 1);
			const r1 = Math.min(height - 1, bottom + 1);
			const c0 = Math.max(0, left - 1);
			const c1 = Math.min(width - 1, right + 1);
			const cropped = c0 > 0 || c1 < width - 1;
			const w = c1 - c0 + 1;
			const h = r1 - r0 + 1;
			if (!cropped && h === height) {
				return traceAreas({ values: field, width, height, extent, wrapX }, 0, tolerance);
			}
			const values = new Float32Array(w * h);
			for (let r = 0; r < h; r++)
				values.set(field.subarray((r0 + r) * width + c0, (r0 + r) * width + c1 + 1), r * w);
			const cellX = (extent.maxX - extent.minX) / width;
			const cellY = (extent.maxY - extent.minY) / height;
			return traceAreas(
				{
					values,
					width: w,
					height: h,
					extent: {
						minX: extent.minX + c0 * cellX,
						maxX: extent.minX + (c1 + 1) * cellX,
						minY: extent.minY + r0 * cellY,
						maxY: extent.minY + (r1 + 1) * cellY
					},
					wrapX: wrapX && !cropped
				},
				0,
				tolerance
			);
		};

		const land = new Float32Array(cells);
		for (let i = 0; i < cells; i++) land[i] = coast[i]! > 0 ? 1 : 0;
		const landSupport = blur(land);

		// Each land biome's share of the land within reach of a cell.
		const landBiomes = BIOMES.filter((b) => b.id !== 'ocean' && b.id !== 'seaIce')
			.map((b) => b.id)
			.filter((id) => {
				const index = BIOME_INDEX[id];
				for (let i = 0; i < cells; i++) if (land[i] && biomes.data[i] === index) return true;
				return false;
			});
		// Each land biome's share of the land within reach of a cell - computed
		// only over the rows within reach of that biome's own cells, since
		// beyond them it is zero. On a planet most biomes are a few bands of
		// latitude, and blurring every biome over the whole grid was most of
		// this stage's time.
		const reachRows = Math.max(1, Math.ceil(sigma * 2.5)) + 1;
		const scores = landBiomes.map((id) => {
			const index = BIOME_INDEX[id];
			let top = height;
			let bottom = -1;
			for (let i = 0; i < cells; i++) {
				if (land[i] && biomes.data[i] === index) {
					const r = (i / width) | 0;
					if (r < top) top = r;
					if (r > bottom) bottom = r;
				}
			}
			const r0 = Math.max(0, top - reachRows);
			const r1 = Math.min(height - 1, bottom + reachRows);
			const rows = r1 - r0 + 1;
			const member = new Float32Array(rows * width);
			for (let r = 0; r < rows; r++) {
				for (let c = 0; c < width; c++) {
					const i = (r0 + r) * width + c;
					member[r * width + c] = land[i] && biomes.data[i] === index ? 1 : 0;
				}
			}
			const spread = gaussianBlur(member, width, rows, sigma, wrapX);
			for (let r = 0; r < rows; r++) {
				for (let c = 0; c < width; c++) {
					const support = landSupport[(r0 + r) * width + c]!;
					const k = r * width + c;
					spread[k] = support > MIN_SUPPORT ? spread[k]! / support : 0;
				}
			}
			return { r0, r1, spread };
		});

		// The two best scores everywhere, then each biome's lead over the best
		// of the others: positive exactly where it is the strongest.
		const best = new Float32Array(cells);
		const second = new Float32Array(cells);
		const leader = new Int16Array(cells).fill(-1);
		scores.forEach(({ r0, r1, spread }, n) => {
			for (let i = r0 * width, k = 0; i < (r1 + 1) * width; i++, k++) {
				const v = spread[k]!;
				if (v > best[i]!) {
					second[i] = best[i]!;
					best[i] = v;
					leader[i] = n;
				} else if (v > second[i]!) {
					second[i] = v;
				}
			}
		});

		const graph = new Graph({ type: 'undirected' });
		const geometryChanges: GeometryPatch[] = [removeAll];
		let vertices = 0;
		const add = (biome: BiomeId, kind: 'land' | 'ice', field: Float32Array) => {
			const polygons = traceCropped(field);
			if (polygons.length === 0) return;
			const geometryId = `${BIOME_MAP_GEOMETRY_PREFIX}${biome}`;
			const coordinates = polygons.map((polygon) => polygon.rings.map(quantize));
			const count = coordinates.reduce(
				(n, rings) => n + rings.reduce((m, r) => m + r.length, 0),
				0
			);
			const attributes: BiomeShapeAttributes = {
				biome,
				kind,
				geometryId,
				polygons: polygons.length,
				vertices: count
			};
			graph.addNode(`bm_${biome}`, attributes);
			geometryChanges.push({
				kind: 'setGeometry',
				geometryId,
				geometry: { type: 'MultiPolygon', coordinates }
			});
			vertices += count;
		};

		const lead = new Float32Array(cells);
		landBiomes.forEach((id, n) => {
			// Outside the biome's rows its score is zero, so its lead is at most
			// zero there; any non-positive value will do, since those rows were
			// chosen to reach a cell past the last one that could be positive.
			lead.fill(-1);
			const { r0, r1, spread } = scores[n]!;
			for (let i = r0 * width, k = 0; i < (r1 + 1) * width; i++, k++) {
				lead[i] = spread[k]! - (leader[i] === n ? second[i]! : best[i]!);
			}
			add(id, 'land', lead);
		});

		// Sea ice against open water, among water cells, cut along the coast.
		const cover = coverOf(biomes.data, land, blur);
		if (cover) {
			let reach = 0;
			for (let i = 0; i < cells; i++) reach = Math.max(reach, Math.abs(coast[i]!));
			const cut = new Float32Array(cells);
			for (let i = 0; i < cells; i++) {
				cut[i] = Math.min(cover.values[i]!, (COAST_CUT * -coast[i]!) / Math.max(reach, 1e-9));
			}
			add('seaIce', 'ice', cut);
		}

		return {
			graphChanges: [{ kind: 'replaceGraph', graphId: GRAPH_BIOME_MAP, graph: graph.export() }],
			geometryChanges,
			counts: { biomes: graph.order, vertices },
			notes: [`${graph.order} biomes, ${vertices} vertices`]
		};
	}
};

/**
 * Sea ice's share of the water within reach of each cell, as -1 for none to 1
 * for all of it, and which cells have water within reach. Undefined without
 * any ice.
 */
function coverOf(
	biomes: ArrayLike<number>,
	land: Float32Array,
	blur: (values: Float32Array) => Float32Array
): { values: Float64Array; known: Uint8Array } | undefined {
	const iceIndex = BIOME_INDEX.seaIce;
	const cells = land.length;
	const water = new Float32Array(cells);
	const ice = new Float32Array(cells);
	let anyIce = false;
	for (let i = 0; i < cells; i++) {
		water[i] = land[i] ? 0 : 1;
		ice[i] = !land[i] && biomes[i] === iceIndex ? 1 : 0;
		if (ice[i]) anyIce = true;
	}
	if (!anyIce) return undefined;
	const waterSupport = blur(water);
	const iceSpread = blur(ice);
	// In doubles, so the stage's cut rounds once, as it always has.
	const values = new Float64Array(cells);
	const known = new Uint8Array(cells);
	for (let i = 0; i < cells; i++) {
		const near = waterSupport[i]! > MIN_SUPPORT;
		values[i] = 2 * (near ? iceSpread[i]! / waterSupport[i]! : 0) - 1;
		known[i] = near ? 1 : 0;
	}
	return { values, known };
}

/** Cells inland that the cover is carried on over, so ice fills coves close zoom cuts there. */
const COVER_INLAND = 3;

/**
 * The sea-ice cover the biome map traces its ice from, as a field close zoom
 * can cut along its own, finer coast: positive in the ice, negative on open
 * water, and carried on a few cells inland. Undefined without sea ice.
 */
export function seaIceCover(
	world: ReadonlyWorld,
	smoothing: number
): { width: number; height: number; extent: WorldExtent; data: Float32Array } | undefined {
	const biomes = world.fields.get(FIELD_BIOME);
	const landMask = world.fields.get(FIELD_LAND_MASK);
	if (!biomes || !landMask) return undefined;
	const { width, height, extent } = biomes;
	const { wrapX } = gridGeometry(extent, width, height);
	const coast = resampleNearest(signedLand(world), landMask.width, landMask.height, width, height);
	const land = Float32Array.from(coast, (v) => (v > 0 ? 1 : 0));
	const cover = coverOf(biomes.data, land, (values) =>
		gaussianBlur(values, width, height, Math.max(0, smoothing), wrapX)
	);
	if (!cover) return undefined;
	const data = Float32Array.from(cover.values);
	let known = cover.known;
	for (let pass = 0; pass < COVER_INLAND; pass++) {
		const next = known.slice();
		for (let r = 0; r < height; r++) {
			for (let c = 0; c < width; c++) {
				const i = r * width + c;
				if (known[i]) continue;
				let sum = 0;
				let count = 0;
				for (let dr = -1; dr <= 1; dr++) {
					for (let dc = -1; dc <= 1; dc++) {
						const rr = r + dr;
						const cc = wrapX ? (c + dc + width) % width : c + dc;
						if (rr < 0 || rr >= height || cc < 0 || cc >= width) continue;
						const k = rr * width + cc;
						if (!known[k]) continue;
						sum += data[k]!;
						count++;
					}
				}
				if (count > 0) {
					data[i] = sum / count;
					next[i] = 1;
				}
			}
		}
		known = next;
	}
	return { width, height, extent, data };
}
