import * as maplibregl from 'maplibre-gl';
import type { World } from '$world/model/types.js';
import { createWorldDetail, snapshotForDetail } from '$world/detail/index.js';
import type { DetailSnapshot, WorldDetail } from '$world/detail/index.js';
import type { TileRequest, TileResponse } from './tile.worker.js';

/** Stages whose output decides what close-zoom tiles hold. */
const TILE_INPUTS = ['regions', 'landMask', 'plates', 'height', 'rivers', 'biomes'];
export const TILE_PROTOCOL = 'wb';

/**
 * Serves close-zoom tiles to the map through a `wb://` protocol, built in a
 * worker from the world's detail.
 *
 * The world is sent to the worker only when what tiles are made of has
 * changed - judged by the content hashes the pipeline records and the edit
 * count - and each send bumps the version written into tile URLs, so the map
 * never shows a tile of an older world.
 */
export class TileService {
	#worker: Worker;
	#pending = new Map<number, (response: TileResponse) => void>();
	#nextId = 0;
	#signature = '';
	#snapshot: DetailSnapshot | undefined;
	#detail: WorldDetail | undefined;
	version = 0;
	/** Milliseconds the last tiles took to build in the worker, and their size, for measuring. */
	readonly timings: { kind: 'vector' | 'relief'; ms: number; bytes: number }[] = [];

	constructor() {
		this.#worker = new Worker(new URL('./tile.worker.ts', import.meta.url), { type: 'module' });
		this.#worker.onmessage = (event: MessageEvent<TileResponse>) => {
			const resolve = this.#pending.get(event.data.id);
			this.#pending.delete(event.data.id);
			resolve?.(event.data);
		};
		maplibregl.addProtocol(TILE_PROTOCOL, (params) => this.#load(params.url));
	}

	/**
	 * Sends the world to the worker if its tiles would differ; returns whether
	 * the version changed, so tile URLs need updating.
	 */
	setWorld(world: World, regionProps: Record<string, Record<string, unknown>>): boolean {
		const provenance = world.pipeline.provenance;
		const signature = JSON.stringify([
			world.metadata.seed,
			world.edits.length,
			TILE_INPUTS.map((step) => provenance[step]?.outputHashes ?? null),
			regionProps
		]);
		if (signature === this.#signature) return false;
		this.#signature = signature;
		this.version += 1;
		this.#snapshot = snapshotForDetail(world);
		this.#detail = undefined;
		this.#worker.postMessage({
			type: 'world',
			version: this.version,
			snapshot: this.#snapshot,
			regionProps
		} satisfies TileRequest);
		return true;
	}

	/**
	 * The same detail the worker draws tiles from, on this thread: what the
	 * place details and region selection read, so they report what is shown.
	 */
	get detail(): WorldDetail | undefined {
		if (!this.#detail && this.#snapshot) this.#detail = createWorldDetail(this.#snapshot);
		return this.#detail;
	}

	vectorUrl(contourInterval: number): string {
		return `${TILE_PROTOCOL}://vector/${this.version}/{z}/{x}/{y}?interval=${contourInterval}`;
	}

	reliefUrl(shade: boolean): string {
		return `${TILE_PROTOCOL}://relief/${this.version}/{z}/{x}/{y}?shade=${shade ? 1 : 0}`;
	}

	async #load(url: string): Promise<{ data: ArrayBuffer }> {
		const match =
			/^wb:\/\/(vector|relief)\/(\d+)\/(\d+)\/(\d+)\/(\d+)(?:\?(?:interval=(\d+)|shade=(\d)))?/.exec(
				url
			);
		if (!match) throw new Error(`Unknown tile ${url}`);
		const [, kind, version, z, x, y, interval, shade] = match;
		const id = this.#nextId++;
		const response = await new Promise<TileResponse>((resolve) => {
			this.#pending.set(id, resolve);
			this.#worker.postMessage({
				type: 'tile',
				id,
				kind: kind as 'vector' | 'relief',
				version: Number(version),
				z: Number(z),
				x: Number(x),
				y: Number(y),
				contourInterval: Number(interval ?? 0),
				shade: shade === '1'
			} satisfies TileRequest);
		});
		if (response.ms > 0) {
			this.timings.push({
				kind: kind as 'vector' | 'relief',
				ms: response.ms,
				bytes: response.data?.byteLength ?? 0
			});
			if (this.timings.length > 500) this.timings.shift();
		}
		if (response.data) return { data: response.data };
		// A tile of a world the map is replacing: an empty vector tile is
		// harmless, an image tile cannot be empty.
		if (kind === 'vector') return { data: new ArrayBuffer(0) };
		throw new Error('Stale relief tile');
	}

	dispose(): void {
		maplibregl.removeProtocol(TILE_PROTOCOL);
		this.#worker.terminate();
		this.#pending.clear();
	}
}
