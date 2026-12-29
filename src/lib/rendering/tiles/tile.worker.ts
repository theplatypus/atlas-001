/// <reference lib="webworker" />
import { createWorldDetail } from '$world/detail/index.js';
import type { DetailSnapshot, WorldDetail } from '$world/detail/index.js';
import { buildCapGround } from '../poles/capGround.js';
import type { CapGround } from '../poles/capGround.js';
import type { Pole } from '../poles/capPlane.js';
import { buildCapShapes, buildVectorTile } from './vectorTile.js';
import { colourRelief, tileElevation } from './reliefTile.js';
import type { ElevationGrid } from './reliefTile.js';
import { buildDemPixels } from './demTile.js';
import { sampleHeightBand } from '../export/heightBand.js';
import type { HeightBand, HeightBandRequest } from '../export/heightBand.js';

export type TileKind = 'vector' | 'relief' | 'dem';

export type TileRequest =
	| {
			type: 'world';
			version: number;
			snapshot: DetailSnapshot;
			regionProps: Record<string, Record<string, unknown>>;
	  }
	| {
			type: 'tile';
			id: number;
			kind: TileKind;
			version: number;
			z: number;
			x: number;
			y: number;
			contourInterval: number;
			shade: boolean;
			/** Pixels of a relief tile for each one of the usual size, each way. */
			density: number;
	  }
	| ({ type: 'capGround'; id: number; version: number } & CapGroundRequest)
	| ({ type: 'capShapes'; id: number; version: number } & CapShapesRequest)
	| ({ type: 'heightBand'; id: number; version: number } & HeightBandRequest);

/** What the ground of a pole's cap is drawn from: see `buildCapGround`. */
export interface CapGroundRequest {
	pole: Pole;
	size: number;
	level: number;
	/** The zoom of the relief tiles beside it. */
	z: number;
	shade: boolean;
}

/** What the shapes of a pole's cap are traced from: see `buildCapShapes`. */
export interface CapShapesRequest {
	pole: Pole;
	size: number;
	level: number;
	contourInterval: number;
}

export type CapShapes = ReturnType<typeof buildCapShapes>;

export type TileResponse = { id: number; data: ArrayBuffer | null; ms: number };
export type CapResponse = { id: number; cap: CapGround | CapShapes | null };
export type HeightBandResponse = { id: number; band: HeightBand | null };

/** Tiles kept, most recently used last. */
const CACHE_SIZE = 300;
/** Elevation grids kept, shared by the relief and DEM tiles at one position. */
const GRID_CACHE_SIZE = 32;

const scope = self as unknown as DedicatedWorkerGlobalScope;
let detail: WorldDetail | undefined;
let version = -1;
let regionProps: Record<string, Record<string, unknown>> = {};
const cache = new Map<string, ArrayBuffer>();
const grids = new Map<string, ElevationGrid>();

/** The elevation grid at a tile position, computed once for its relief and DEM tiles. */
function gridAt(world: WorldDetail, z: number, x: number, y: number): ElevationGrid {
	const key = `${z}/${x}/${y}`;
	let grid = grids.get(key);
	if (grid) {
		grids.delete(key);
	} else {
		grid = tileElevation(world, z, x, y);
	}
	grids.set(key, grid);
	if (grids.size > GRID_CACHE_SIZE) grids.delete(grids.keys().next().value!);
	return grid;
}

/**
 * Builds close-zoom tiles off the main thread, from the world's detail.
 *
 * Holds one world at a time; a request for any other version answers with
 * nothing, since the map is about to ask for the new one.
 */
scope.onmessage = async (event: MessageEvent<TileRequest>) => {
	const message = event.data;
	if (message.type === 'world') {
		detail = createWorldDetail(message.snapshot);
		version = message.version;
		regionProps = message.regionProps;
		cache.clear();
		grids.clear();
		return;
	}
	if (message.type === 'heightBand') {
		const band = detail && message.version === version ? sampleHeightBand(detail, message) : null;
		scope.postMessage(
			{ id: message.id, band } satisfies HeightBandResponse,
			band ? [band.metres.buffer] : []
		);
		return;
	}
	if (message.type !== 'tile') {
		if (!detail || message.version !== version) {
			scope.postMessage({ id: message.id, cap: null } satisfies CapResponse);
		} else if (message.type === 'capGround') {
			const { pole, size, level, z, shade } = message;
			const cap = buildCapGround(detail, pole, size, level, z, shade);
			scope.postMessage({ id: message.id, cap } satisfies CapResponse, [
				cap.pixels.buffer,
				cap.heights.buffer
			]);
		} else {
			const { pole, size, level, contourInterval } = message;
			const options = { contourInterval, indexEvery: 4, regionProps };
			const cap = buildCapShapes(detail, pole, size, level, options);
			scope.postMessage({ id: message.id, cap } satisfies CapResponse);
		}
		return;
	}
	const { id, kind, z, x, y, contourInterval, shade, density } = message;
	if (!detail || message.version !== version) {
		scope.postMessage({ id, data: null, ms: 0 } satisfies TileResponse);
		return;
	}
	// What else goes into a tile of each kind; the version is the world.
	const options =
		kind === 'vector' ? contourInterval : kind === 'relief' ? `${shade}x${density}` : '';
	const key = `${kind}/${version}/${z}/${x}/${y}/${options}`;
	let data = cache.get(key);
	// Time spent building the tile, not waiting on the encoder or other tiles.
	let ms = 0;
	if (data) {
		cache.delete(key);
	} else if (kind === 'vector') {
		const started = performance.now();
		data = toBuffer(
			buildVectorTile(detail, z, x, y, { contourInterval, indexEvery: 4, regionProps }).pbf
		);
		ms = performance.now() - started;
	} else {
		const started = performance.now();
		// A dense one is for an image of the map, asked for once: not kept.
		const grid = density > 1 ? tileElevation(detail, z, x, y, density) : gridAt(detail, z, x, y);
		const pixels =
			kind === 'relief' ? colourRelief(detail, grid, shade) : buildDemPixels(detail, grid);
		ms = performance.now() - started;
		data = await encodePng(pixels, grid.width);
	}
	cache.set(key, data);
	if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
	// A copy goes out, so the cached buffer is never detached by the transfer.
	const copy = data.slice(0);
	scope.postMessage({ id, data: copy, ms } satisfies TileResponse, [copy]);
};

function toBuffer(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function encodePng(pixels: Uint8ClampedArray, size: number): Promise<ArrayBuffer> {
	const canvas = new OffscreenCanvas(size, size);
	const context = canvas.getContext('2d')!;
	context.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
	const blob = await canvas.convertToBlob({ type: 'image/png' });
	return blob.arrayBuffer();
}
