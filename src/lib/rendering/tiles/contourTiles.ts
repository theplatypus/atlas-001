import * as maplibregl from 'maplibre-gl';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import type { GeoJSONVTTile } from '@maplibre/geojson-vt';
import type { ContourLines } from '../contours.js';
import { ContourStretches } from './contourStretches.js';

const PROTOCOL = 'wb-contours';
/** The layer of the tiles that holds the stretches. */
export const STRETCH_LAYER = 'stretches';
/** The closest zoom the tiles are built for; closer, MapLibre enlarges these. */
export const STRETCH_MAX_ZOOM = 18;
/** Coordinates across a tile: as many as MapLibre itself works in. */
const EXTENT = 8192;
const PIXELS = 512;
/** Pixels of the neighbouring tiles each tile also holds, for lines a few pixels wide. */
const BUFFER = 8;
/** Stretches shorter than this many pixels are left out, as MapLibre does with GeoJSON. */
const SHORTEST = 0.375;

/**
 * Serves illuminated contours at far zoom, cut by aspect, as vector tiles.
 *
 * As GeoJSON they would fill the browser's memory: MapLibre keeps every
 * stretch as objects of its own at several zooms, some 1.7 kB each, and a
 * planet's 50 m contours have 900,000. A page and all its workers share 4 GB
 * of objects at most. Here the stretches are kept as plain numbers, which do
 * not count towards that, and MapLibre is given only encoded tiles.
 */
export class ContourTiles {
	#version = 0;
	#stretches: ContourStretches | undefined;

	constructor() {
		maplibregl.addProtocol(PROTOCOL, async (params) => ({ data: this.#load(params.url) }));
	}

	/**
	 * Draws these lines from now on, or none; `cutAtRims` ends them at the rims
	 * of the poles' caps. Returns the URL that asks for their tiles.
	 */
	show(lines: ContourLines | undefined, cutAtRims: boolean): string {
		this.#version += 1;
		this.#stretches = lines && new ContourStretches(lines, cutAtRims);
		return this.url;
	}

	get url(): string {
		return `${PROTOCOL}://${this.#version}/{z}/{x}/{y}`;
	}

	#load(url: string): ArrayBuffer {
		const match = /^wb-contours:\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
		if (!match) throw new Error(`Unknown tile ${url}`);
		const [version, z, x, y] = match.slice(1).map(Number) as [number, number, number, number];
		// A tile of lines the map is replacing: an empty one is harmless.
		if (!this.#stretches || version !== this.#version) return new ArrayBuffer(0);
		return encodeStretches(this.#stretches, z, x, y);
	}

	dispose(): void {
		maplibregl.removeProtocol(PROTOCOL);
		this.#stretches = undefined;
	}
}

/** One tile of the stretches, encoded as a Mapbox Vector Tile. */
export function encodeStretches(
	stretches: ContourStretches,
	z: number,
	x: number,
	y: number
): ArrayBuffer {
	const features = stretches.inTile(z, x, y, {
		extent: EXTENT,
		buffer: (BUFFER * EXTENT) / PIXELS,
		shortest: z < STRETCH_MAX_ZOOM ? (SHORTEST * EXTENT) / PIXELS : 0
	});
	if (features.length === 0) return new ArrayBuffer(0);
	const tile = {
		features: features.map(({ properties, lines }) => ({
			type: 2,
			tags: properties,
			geometry: lines
		}))
	} as unknown as GeoJSONVTTile;
	const bytes = fromGeojsonVt({ [STRETCH_LAYER]: tile }, { version: 2, extent: EXTENT });
	return bytes.slice().buffer as ArrayBuffer;
}
