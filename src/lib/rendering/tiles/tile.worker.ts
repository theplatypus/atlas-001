/// <reference lib="webworker" />
import { createWorldDetail } from '$world/detail/index.js';
import type { DetailLake, DetailSnapshot, WorldDetail } from '$world/detail/index.js';
import { buildVectorTile } from './vectorTile.js';
import { colourRelief, RELIEF_TILE_SIZE, tileElevation } from './reliefTile.js';
import type { ElevationGrid } from './reliefTile.js';
import { buildDemPixels } from './demTile.js';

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
	  };

export type TileResponse = { id: number; data: ArrayBuffer | null; ms: number };

/** Tiles kept, most recently used last. */
const CACHE_SIZE = 300;
/** Elevation grids kept, shared by the relief and DEM tiles at one position. */
const GRID_CACHE_SIZE = 32;

const scope = self as unknown as DedicatedWorkerGlobalScope;
let detail: WorldDetail | undefined;
let version = -1;
let regionProps: Record<string, Record<string, unknown>> = {};
let lakes: readonly DetailLake[] = [];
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
		lakes = message.snapshot.lakes;
		cache.clear();
		grids.clear();
		return;
	}
	const { id, kind, z, x, y, contourInterval, shade } = message;
	if (!detail || message.version !== version) {
		scope.postMessage({ id, data: null, ms: 0 } satisfies TileResponse);
		return;
	}
	// What else goes into a tile of each kind; the version is the world.
	const options = kind === 'vector' ? contourInterval : kind === 'relief' ? shade : '';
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
		const grid = gridAt(detail, z, x, y);
		const pixels =
			kind === 'relief' ? colourRelief(detail, grid, shade) : buildDemPixels(detail, grid, lakes);
		ms = performance.now() - started;
		data = await encodePng(pixels);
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

async function encodePng(pixels: Uint8ClampedArray): Promise<ArrayBuffer> {
	const canvas = new OffscreenCanvas(RELIEF_TILE_SIZE, RELIEF_TILE_SIZE);
	const context = canvas.getContext('2d')!;
	context.putImageData(
		new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, RELIEF_TILE_SIZE, RELIEF_TILE_SIZE),
		0,
		0
	);
	const blob = await canvas.convertToBlob({ type: 'image/png' });
	return blob.arrayBuffer();
}
