/// <reference lib="webworker" />
import { createWorldDetail } from '$world/detail/index.js';
import type { DetailSnapshot, WorldDetail } from '$world/detail/index.js';
import { buildVectorTile } from './vectorTile.js';
import { buildReliefPixels, RELIEF_TILE_SIZE } from './reliefTile.js';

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
			kind: 'vector' | 'relief';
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

const scope = self as unknown as DedicatedWorkerGlobalScope;
let detail: WorldDetail | undefined;
let version = -1;
let regionProps: Record<string, Record<string, unknown>> = {};
const cache = new Map<string, ArrayBuffer>();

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
		return;
	}
	const { id, kind, z, x, y, contourInterval, shade } = message;
	if (!detail || message.version !== version) {
		scope.postMessage({ id, data: null, ms: 0 } satisfies TileResponse);
		return;
	}
	const key = `${kind}/${version}/${z}/${x}/${y}/${contourInterval}/${shade}`;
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
		const pixels = buildReliefPixels(detail, z, x, y, shade);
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
