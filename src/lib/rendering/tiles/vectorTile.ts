import { geoJSONToTile } from '@maplibre/geojson-vt';
import type { GeoJSONVTTile } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import type { Position } from '$world/geometry/geometry.js';
import { spansGlobe } from '$world/model/types.js';
import type { WorldDetail } from '$world/detail/index.js';
import { traceAreas, traceLines } from '$world/generation/vector/contour.js';
import { simplifyPolyline } from '$world/geometry/simplify.js';
import {
	clipLine,
	clipRing,
	latticePosition,
	tileBounds,
	tilePointToLonLat,
	tileTouchesWorld,
	wound
} from './tileGrid.js';
import type { TileLattice } from './tileGrid.js';
import { capSlope } from '../poles/capPlane.js';
import type { Pole } from '../poles/capPlane.js';
import { splitByAspect } from '../aspect.js';
import { biomeColor, LAKE_COLORS } from '../geojson.js';
import {
	flattenAtLakes,
	onExactCell,
	outOfLakes,
	sampleLakes,
	sampleSeaIce,
	tileRivers
} from './tileWater.js';

/** Lattice steps across a vector tile: four screen pixels each on a 512-pixel tile. */
export const VECTOR_TILE_SAMPLES = 128;
/** Vector tile coordinates across a tile, as MVT encodes them. */
const EXTENT = 4096;
/** How far a traced line may move to drop a vertex, in lattice steps. */
const SIMPLIFY = 0.2;
/** Levels of detail contours lag behind the relief, to keep them clean. */
export const CONTOUR_GENERALISATION = 2;
/** More contour levels than this in one tile would be a mat of lines; the interval widens instead. */
const MAX_LEVELS = 200;

export interface VectorTileOptions {
	/** Height between contour lines, on land and at sea; 0 for none. */
	contourInterval: number;
	/** Every this many contours is an index line. */
	indexEvery: number;
	/** Properties of each region's feature, keyed by region id; regions are left out without it. */
	regionProps?: Record<string, Record<string, unknown>>;
}

type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>;

export interface VectorTile {
	/** The tile's layers as GeoJSON in longitude/latitude, before encoding. */
	layers: Record<string, Feature[]>;
	/** The tile encoded as a Mapbox Vector Tile. */
	pbf: Uint8Array;
}

/**
 * One vector tile of close-zoom detail: coast, rivers, lakes, sea ice, contour
 * lines and regions.
 *
 * Land and sea are sampled from the detail model on the zoom level's lattice,
 * a step beyond the tile on every side, and traced by marching squares, so a
 * shore crossing into the next tile is traced there from the very same
 * samples. Lakes, sea ice and contours are traced from the detail in the same
 * way. Rivers and regions are their detailed lines and outlines, detailed only
 * near the tile.
 */
export function buildVectorTile(
	detail: WorldDetail,
	z: number,
	x: number,
	y: number,
	options: VectorTileOptions
): VectorTile {
	const lattice: TileLattice = { z, x, y, size: VECTOR_TILE_SAMPLES };
	const layers = traceLattice(detail, lattice, detail.levelForZoom(z), options);

	const encoded: Record<string, GeoJSONVTTile> = {};
	for (const [name, features] of Object.entries(layers)) {
		encoded[name] = geoJSONToTile({ type: 'FeatureCollection', features }, z, x, y, {
			extent: EXTENT,
			buffer: 64,
			tolerance: 0.5,
			wrap: true,
			clip: true
		});
	}
	return { layers, pbf: fromGeojsonVt(encoded, { version: 2, extent: EXTENT }) };
}

/**
 * A pole's cap as a tile of its own, `size` lattice steps across the cap's
 * plane: the same layers, in lattice steps from its corner.
 */
export function buildCapShapes(
	detail: WorldDetail,
	pole: Pole,
	size: number,
	level: number,
	options: VectorTileOptions
): Record<string, Feature[]> {
	return traceLattice(detail, { z: 0, x: 0, y: 0, size, pole }, level, options);
}

/**
 * The shapes on a lattice, as GeoJSON: in longitude and latitude, or in steps
 * of the lattice when it lies over a pole.
 */
function traceLattice(
	detail: WorldDetail,
	lattice: TileLattice,
	level: number,
	options: VectorTileOptions
): Record<string, Feature[]> {
	const { size, pole } = lattice;
	const layers: Record<string, Feature[]> = {
		land: [],
		water: [],
		shore: [],
		contours: [],
		rivers: [],
		lakes: [],
		seaIce: [],
		regions: []
	};
	if (tileTouchesWorld(lattice, detail.extent)) {
		const n = size + 3;
		const potential = new Float32Array(n * n);
		const elevation = options.contourInterval > 0 ? new Float32Array(n * n) : undefined;
		// Contours are generalised, as on any contour map: their relief is
		// taken two levels coarser, on the same detailed coast.
		const contourLevel = Math.max(0, level - CONTOUR_GENERALISATION);
		// The rivers that can reach the samples are gathered once for all of them.
		const [west, north] = tilePointToLonLat(lattice, -1, -1);
		const [east, south] = tilePointToLonLat(lattice, n - 2, n - 2);
		const bounds = pole
			? tileBounds(lattice)
			: { minX: west, maxX: east, minY: south, maxY: north };
		const area = detail.within(bounds);
		for (let j = 0; j < n; j++) {
			for (let i = 0; i < n; i++) {
				const [lon, lat] = tilePointToLonLat(lattice, i - 1, j - 1);
				potential[j * n + i] = detail.potential(lon, lat, level);
				if (elevation) elevation[j * n + i] = area.elevation(lon, lat, level, contourLevel);
			}
		}
		const samples = { lattice, n, level, potential };
		// Cells whose stretch of shore other shapes end on: kept as traced.
		const exact = new Uint8Array(n * n);
		const rivers = tileRivers(detail, samples, bounds, exact);
		const ice = sampleSeaIce(detail, samples, exact);
		const lakes = sampleLakes(detail, samples);
		if (elevation && lakes) flattenAtLakes(elevation, lakes.at);
		// Sample (i, j) sits at lattice offset (i - 1, j - 1) from the tile's
		// corner; this extent makes traced vertices come out in those offsets.
		const grid = (values: Float32Array) => ({
			values,
			width: n,
			height: n,
			extent: { minX: -1.5, maxX: n - 1.5, minY: -1.5, maxY: n - 1.5 },
			wrapX: false
		});
		const planet = spansGlobe(detail.extent);
		// Simplified here rather than while tracing, keeping every vertex on the
		// tile's edge: those are computed from samples the neighbouring tile
		// shares, and dropping one in either tile would open a seam.
		const edge = size;
		// Rings are simplified as open lines from their repeated first point,
		// which stays put.
		const simplify = (points: Position[]) =>
			simplifyPolyline(points, false, SIMPLIFY, (i) => {
				const [px, py] = points[i]!;
				return (
					px === 0 || px === edge || py === 0 || py === edge || onExactCell(exact, n, points[i]!)
				);
			});
		const toLonLat = (points: Position[], simplified = false) =>
			(simplified ? points : simplify(points)).map(([px, py]): Position =>
				pole ? [px, py] : tilePointToLonLat(lattice, px, py)
			);
		/** A line of places, as the layers give places. */
		const placed = (line: Position[]) =>
			pole ? line.map((p) => latticePosition(lattice, p)) : line;
		const clipPolygon = (rings: Position[][]): Position[][] | undefined => {
			const out: Position[][] = [];
			for (const [k, ring] of rings.entries()) {
				const lonLat = toLonLat(ring);
				const clipped = planet ? lonLat : clipRing(lonLat, detail.extent);
				if (!clipped) {
					if (k === 0) return undefined;
					continue;
				}
				out.push(wound(clipped, k === 0));
			}
			return out;
		};
		const lines = (points: Position[], simplified = false) => {
			const lonLat = toLonLat(points, simplified);
			return planet ? [lonLat] : clipLine(lonLat, detail.extent);
		};

		for (const [part, sign] of [
			['land', 1],
			['water', -1]
		] as const) {
			const values = sign > 0 ? potential : potential.map((v) => -v);
			for (const polygon of traceAreas(grid(values), 0, 0)) {
				const rings = clipPolygon(polygon.rings);
				if (rings) {
					layers[part]!.push({
						type: 'Feature',
						properties: { part },
						geometry: { type: 'Polygon', coordinates: rings }
					});
				}
				if (part === 'land') {
					for (const shore of polygon.shores) {
						for (const line of lines(shore)) {
							layers.shore!.push({
								type: 'Feature',
								properties: { part: 'shore' },
								geometry: { type: 'LineString', coordinates: line }
							});
						}
					}
				}
			}
		}

		const areas = (values: Float32Array, layer: string, properties: Record<string, unknown>) => {
			for (const polygon of traceAreas(grid(values), 0, 0)) {
				const rings = clipPolygon(polygon.rings);
				if (!rings) continue;
				layers[layer]!.push({
					type: 'Feature',
					properties,
					geometry: { type: 'Polygon', coordinates: rings }
				});
			}
		};
		for (const { lake, values } of lakes?.lakes ?? []) {
			areas(values, 'lakes', { lakeId: lake.id, kind: lake.kind, color: LAKE_COLORS[lake.kind] });
		}
		if (ice) areas(ice, 'seaIce', { kind: 'ice', color: biomeColor('seaIce') });
		for (const { river, line } of rivers) {
			const { id, order, intermittent } = detail.rivers[river]!;
			for (const part of planet ? [placed(line)] : clipLine(line, detail.extent)) {
				layers.rivers!.push({
					type: 'Feature',
					properties: { edgeId: id, order, intermittent },
					geometry: { type: 'LineString', coordinates: part }
				});
			}
		}

		if (elevation) {
			const { levels, step } = contourLevels(elevation, options.contourInterval);
			const traced = traceLines(grid(elevation), levels, 0);
			const every = Math.max(1, Math.round(options.indexEvery));
			// The slope under a point of the tile, rising east and north, for
			// illuminated contours: the lattice is conformal, so its steps are
			// alike both ways.
			const values = elevation;
			const at = (u: number, v: number) => {
				const i = Math.min(n - 2, Math.max(0, Math.floor(u)));
				const j = Math.min(n - 2, Math.max(0, Math.floor(v)));
				const tx = Math.min(1, Math.max(0, u - i));
				const ty = Math.min(1, Math.max(0, v - j));
				const top = values[j * n + i]! * (1 - tx) + values[j * n + i + 1]! * tx;
				const bottom = values[(j + 1) * n + i]! * (1 - tx) + values[(j + 1) * n + i + 1]! * tx;
				return top * (1 - ty) + bottom * ty;
			};
			const slope = (px: number, py: number): [number, number] => {
				const u = px + 1;
				const v = py + 1;
				const along = at(u + 0.5, v) - at(u - 0.5, v);
				const up = at(u, v - 0.5) - at(u, v + 0.5);
				// Rows run south, so north is up the grid, but over a pole.
				return pole ? capSlope(pole, px / size, py / size, along, -up) : [along, up];
			};
			for (const level of levels) {
				const properties = {
					level,
					kind: level > 0 ? 'elevation' : 'depth',
					index: Math.round(Math.abs(level) / step) % every === 0
				};
				for (const chain of traced.get(level) ?? []) {
					const simplified = simplify(lakes ? outOfLakes(detail, samples, chain) : chain);
					// Index chains also come whole, for their height labels.
					if (properties.index) {
						for (const line of lines(simplified, true)) {
							layers.contours!.push({
								type: 'Feature',
								properties: {
									label: true,
									level,
									kind: properties.kind,
									height: Math.abs(level)
								},
								geometry: { type: 'LineString', coordinates: line }
							});
						}
					}
					for (const run of splitByAspect(simplified, slope)) {
						for (const line of lines(run.points, true)) {
							layers.contours!.push({
								type: 'Feature',
								properties: {
									...properties,
									...(run.aspect === undefined ? {} : { aspect: run.aspect })
								},
								geometry: { type: 'LineString', coordinates: line }
							});
						}
					}
				}
			}
		}

		if (options.regionProps) {
			const box = tileBounds(lattice);
			for (const id of detail.regionsIn(box)) {
				const ring = detail.regionRing(id, level, box);
				if (!ring) continue;
				layers.regions!.push({
					type: 'Feature',
					properties: { ...(options.regionProps[id] ?? {}), regionId: id },
					geometry: { type: 'Polygon', coordinates: [wound(placed(ring), true)] }
				});
			}
		}
	}
	return layers;
}

/**
 * Multiples of the interval within the sampled range, but not sea level;
 * widened past 200. The step comes with them: across the coast the levels
 * skip sea level, so it cannot be read from the first two.
 */
function contourLevels(values: Float32Array, interval: number): { levels: number[]; step: number } {
	if (!(interval > 0)) return { levels: [], step: interval };
	let min = Infinity;
	let max = -Infinity;
	for (const v of values) {
		if (v < min) min = v;
		if (v > max) max = v;
	}
	const step = interval * Math.max(1, Math.ceil((max - min) / interval / MAX_LEVELS));
	const out: number[] = [];
	for (let level = Math.ceil(min / step) * step; level <= max; level += step) {
		if (level !== 0) out.push(level);
	}
	return { levels: out, step };
}
