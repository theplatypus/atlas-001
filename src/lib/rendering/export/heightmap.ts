import type { WorldExtent } from '$world/model/types.js';
import { heightmapGrid } from './heightBand.js';
import type { HeightBand, HeightBandRequest } from './heightBand.js';
import type { HeightsEncoder } from './encodeHeights.js';

/** Pixels along a heightmap's longer side. */
export const HEIGHTMAP_SIZES = [1024, 2048, 4096] as const;
export type HeightmapSize = (typeof HEIGHTMAP_SIZES)[number];

/**
 * Pixels in a band. The map's own tiles wait for the band a worker is at, so
 * one takes about as long as two of them.
 */
const BAND_PIXELS = 2 * 256 * 256;

/** The world changed while its heightmap was made. */
export class WorldChanged extends Error {}

/** Where the bands of a heightmap are sampled. */
export interface HeightSource {
	/** How many bands can be sampled at once. */
	readonly lanes: number;
	/** Samples a band in a lane; nothing when the world is no longer `version`. */
	heightBand(lane: number, version: number, request: HeightBandRequest): Promise<HeightBand | null>;
	/** Changes with the world. */
	readonly version: number;
}

export interface HeightmapOptions {
	size: HeightmapSize;
	/** Raises everything below sea level to 0 m. */
	flattenSea: boolean;
	/** Writes the file. */
	encode: HeightsEncoder;
	signal?: AbortSignal;
	/** Told the share of the rows sampled, 0 to 1. */
	onProgress?: (share: number) => void;
}

export interface Heightmap {
	parts: Uint8Array<ArrayBuffer>[];
	width: number;
	height: number;
	/** The elevations black and white stand for, in metres. */
	min: number;
	max: number;
}

/**
 * The whole world's elevation as a 16-bit greyscale PNG, black at its lowest
 * and white at its highest. Rejects with `WorldChanged` if the world changes
 * meanwhile, and with the signal's reason once it is aborted.
 */
export async function makeHeightmap(
	source: HeightSource,
	extent: WorldExtent,
	{ size, flattenSea, encode, signal, onProgress }: HeightmapOptions
): Promise<Heightmap> {
	const { version } = source;
	const check = () => {
		signal?.throwIfAborted();
		if (source.version !== version) throw new WorldChanged();
	};
	const { width, height } = heightmapGrid(extent, size);
	const metres = new Float32Array(width * height);
	const rowsAtOnce = Math.max(1, Math.floor(BAND_PIXELS / width));
	let lowest = Infinity;
	let highest = -Infinity;
	let next = 0;
	let done = 0;
	// Each lane asks for its next band once it has the last: never more than
	// one stands before the map's own tiles.
	const work = async (lane: number): Promise<void> => {
		while (next < height) {
			check();
			const top = next;
			const rows = Math.min(rowsAtOnce, height - top);
			next += rows;
			const band = await source.heightBand(lane, version, { width, height, top, rows });
			check();
			if (!band) throw new WorldChanged();
			metres.set(band.metres, top * width);
			lowest = Math.min(lowest, band.min);
			highest = Math.max(highest, band.max);
			done += rows;
			onProgress?.(done / height);
		}
	};
	await Promise.all(Array.from({ length: source.lanes }, (_, lane) => work(lane)));

	const min = flattenSea ? 0 : lowest;
	const max = flattenSea ? Math.max(0, highest) : highest;
	const text = heightmapText(extent, min, max);
	const parts = await encode({ width, height, metres, min, max, text }, signal);
	check();
	return { parts, width, height, min, max };
}

/** What the file says of itself, for tools and for people: always in English. */
function heightmapText(extent: WorldExtent, min: number, max: number): Record<string, string> {
	const { minX, minY, maxX, maxY } = extent;
	return {
		Software: 'atlas-001',
		Description:
			'Heightmap, 16-bit greyscale, north up, in degrees of longitude and latitude. ' +
			'Metres = minimum + pixel / 65535 * (maximum - minimum).',
		'Minimum elevation (m)': min.toFixed(3),
		'Maximum elevation (m)': max.toFixed(3),
		'Extent (west south east north)': [minX, minY, maxX, maxY].join(' ')
	};
}

/** The file's name, with the elevations of black and white in metres. */
export function heightmapName(world: string, { width, height, min, max }: Heightmap): string {
	const metres = (value: number) => `${(Math.round(value * 10) / 10 + 0).toFixed(1)}m`;
	return `${world}.heightmap_${width}x${height}_${metres(min)}_to_${metres(max)}.png`;
}
