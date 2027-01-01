import * as maplibregl from 'maplibre-gl';
import type { World } from '$world/model/types.js';
import { isHandheld } from '$world/parallel/device.js';
import { createWorldDetail, snapshotForDetail } from '$world/detail/index.js';
import type { DetailSnapshot, WorldDetail } from '$world/detail/index.js';
import type { HeightBand, HeightBandRequest } from '../export/heightBand.js';
import type { HeightSource } from '../export/heightmap.js';
import type { CapGround } from '../poles/capGround.js';
import type {
	CapGroundRequest,
	CapResponse,
	CapShapes,
	CapShapesRequest,
	HeightBandResponse,
	TileKind,
	TileRequest,
	TileResponse
} from './tile.worker.js';
import { tileSignature } from './tileSignature.js';

export const TILE_PROTOCOL = 'wb';

/**
 * Workers building tiles: as many as the machine has cores to spare, up to
 * this many. Each holds the world and its own caches, some 260 MB of a planet,
 * so a phone, whose browser closes a page that takes too much, has one.
 */
const MAX_TILE_WORKERS = 4;

/**
 * Serves close-zoom tiles to the map through a `wb://` protocol, built in
 * workers from the world's detail. A tile position always goes to the same
 * worker, so its relief and 3D relief tiles share one elevation grid, and a
 * tile asked for again comes from that worker's cache.
 *
 * The world is sent to the worker only when what tiles are made of has
 * changed - judged by the content hashes the pipeline records and the edit
 * count - and each send bumps the version written into tile URLs, so the map
 * never shows a tile of an older world.
 */
export class TileService implements HeightSource {
	#workers: Worker[];
	#pending = new Map<number, (response: TileResponse) => void>();
	#pendingCaps = new Map<number, (cap: CapResponse['cap']) => void>();
	#pendingBands = new Map<number, (band: HeightBand | null) => void>();
	#nextId = 0;
	#signature = '';
	#snapshot: DetailSnapshot | undefined;
	#detail: WorldDetail | undefined;
	version = 0;
	/** Pixels of a relief tile for each one of the usual size, each way: over 1 while an image is made. */
	reliefDensity = 1;
	#elevationHeld = false;
	#heldElevation: (() => void)[] = [];
	/** Milliseconds the last tiles took to build in the worker, their size and `z/x/y`, for measuring. */
	readonly timings: { kind: TileKind; ms: number; bytes: number; tile: string }[] = [];

	constructor() {
		const cores = globalThis.navigator?.hardwareConcurrency ?? 2;
		const count = isHandheld() ? 1 : Math.max(1, Math.min(MAX_TILE_WORKERS, cores - 2));
		this.#workers = Array.from({ length: count }, () => {
			const worker = new Worker(new URL('./tile.worker.ts', import.meta.url), { type: 'module' });
			worker.onmessage = (event: MessageEvent<TileResponse | CapResponse | HeightBandResponse>) => {
				if ('band' in event.data) {
					const answer = this.#pendingBands.get(event.data.id);
					this.#pendingBands.delete(event.data.id);
					answer?.(event.data.band);
					return;
				}
				if ('cap' in event.data) {
					const answer = this.#pendingCaps.get(event.data.id);
					this.#pendingCaps.delete(event.data.id);
					answer?.(event.data.cap);
					return;
				}
				const resolve = this.#pending.get(event.data.id);
				this.#pending.delete(event.data.id);
				resolve?.(event.data);
			};
			return worker;
		});
		maplibregl.addProtocol(TILE_PROTOCOL, (params) => this.#load(params.url));
	}

	/**
	 * Sends the world to the worker if its tiles would differ; returns whether
	 * the version changed, so tile URLs need updating.
	 */
	setWorld(world: World, regionProps: Record<string, Record<string, unknown>>): boolean {
		const signature = tileSignature(world, regionProps);
		if (signature === this.#signature) return false;
		this.#signature = signature;
		this.version += 1;
		this.#snapshot = snapshotForDetail(world);
		this.#detail = undefined;
		for (const worker of this.#workers) {
			worker.postMessage({
				type: 'world',
				version: this.version,
				snapshot: this.#snapshot,
				regionProps
			} satisfies TileRequest);
		}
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
		const dense = this.reliefDensity > 1 ? `&density=${this.reliefDensity}` : '';
		return `${TILE_PROTOCOL}://relief/${this.version}/{z}/{x}/{y}?shade=${shade ? 1 : 0}${dense}`;
	}

	/** 3D relief (DEM) tiles: terrarium-encoded detailed elevation, water flat. */
	demUrl(): string {
		return `${TILE_PROTOCOL}://dem/${this.version}/{z}/{x}/{y}`;
	}

	/**
	 * The same tiles for the light that shades 3D relief. A source of its own,
	 * as MapLibre advises, and never held back: it raises no ground.
	 */
	lightUrl(): string {
		return `${this.demUrl()}?light=1`;
	}

	/** The ground of a pole's cap; nothing when the world has changed meanwhile. */
	capGround(request: CapGroundRequest): Promise<CapGround | null> {
		return this.#askCap('capGround', request) as Promise<CapGround | null>;
	}

	/** The detailed shapes of a pole's cap; nothing when the world has changed meanwhile. */
	capShapes(request: CapShapesRequest): Promise<CapShapes | null> {
		return this.#askCap('capShapes', request) as Promise<CapShapes | null>;
	}

	/** Every worker can sample a band of a heightmap. */
	get lanes(): number {
		return this.#workers.length;
	}

	heightBand(
		lane: number,
		version: number,
		request: HeightBandRequest
	): Promise<HeightBand | null> {
		const id = this.#nextId++;
		return new Promise((resolve) => {
			this.#pendingBands.set(id, resolve);
			this.#workers[lane]!.postMessage({
				type: 'heightBand',
				id,
				version,
				...request
			} satisfies TileRequest);
		});
	}

	#askCap<T extends 'capGround' | 'capShapes'>(
		type: T,
		request: T extends 'capGround' ? CapGroundRequest : CapShapesRequest
	): Promise<CapResponse['cap']> {
		const id = this.#nextId++;
		// Each pole has a worker of its own, where there is more than one.
		const worker = this.#workers[request.pole > 0 ? 0 : this.#workers.length - 1]!;
		return new Promise((resolve) => {
			this.#pendingCaps.set(id, resolve);
			worker.postMessage({ type, id, version: this.version, ...request } as TileRequest);
		});
	}

	async #load(url: string): Promise<{ data: ArrayBuffer }> {
		const match =
			/^wb:\/\/(vector|relief|dem)\/(\d+)\/(\d+)\/(\d+)\/(\d+)(?:\?(?:interval=(\d+)|shade=(\d)(?:&density=(\d))?|(light)=1))?/.exec(
				url
			);
		if (!match) throw new Error(`Unknown tile ${url}`);
		const [, kind, version, z, x, y, interval, shade, density, light] = match;
		const id = this.#nextId++;
		const worker = this.#workers[workerFor(Number(z), Number(x), Number(y), this.#workers.length)]!;
		const response = await new Promise<TileResponse>((resolve) => {
			this.#pending.set(id, resolve);
			worker.postMessage({
				type: 'tile',
				id,
				kind: kind as TileKind,
				version: Number(version),
				z: Number(z),
				x: Number(x),
				y: Number(y),
				contourInterval: Number(interval ?? 0),
				shade: shade === '1',
				density: Number(density ?? 1)
			} satisfies TileRequest);
		});
		if (response.ms > 0) {
			this.timings.push({
				kind: kind as TileKind,
				ms: response.ms,
				bytes: response.data?.byteLength ?? 0,
				tile: `${z}/${x}/${y}`
			});
			if (this.timings.length > 500) this.timings.shift();
		}
		// Built, but given to the map only once its camera rests.
		if (kind === 'dem' && !light && this.#elevationHeld) {
			await new Promise<void>((resolve) => this.#heldElevation.push(resolve));
		}
		if (response.data) return { data: response.data };
		// A tile of a world the map is replacing: an empty vector tile is
		// harmless, an image tile cannot be empty.
		if (kind === 'vector') return { data: new ArrayBuffer(0) };
		throw new Error(`Stale ${kind} tile`);
	}

	/**
	 * Holds 3D relief (DEM) tiles back from the map while `held`, and gives
	 * it those held when let go. MapLibre puts a moving camera back on the
	 * ground under it whenever that changes, so new ground arriving while
	 * the camera moves would throw it about; they are still built meanwhile.
	 */
	holdElevation(held: boolean): void {
		this.#elevationHeld = held;
		if (held) return;
		const waiting = this.#heldElevation;
		this.#heldElevation = [];
		for (const resolve of waiting) resolve();
	}

	dispose(): void {
		maplibregl.removeProtocol(TILE_PROTOCOL);
		for (const worker of this.#workers) worker.terminate();
		this.#pending.clear();
		this.#pendingCaps.clear();
		for (const resolve of this.#pendingBands.values()) resolve(null);
		this.#pendingBands.clear();
	}
}

/** The worker a tile position goes to: neighbours spread over all of them. */
function workerFor(z: number, x: number, y: number, count: number): number {
	const h = Math.imul(z, 73856093) ^ Math.imul(x, 19349663) ^ Math.imul(y, 83492791);
	return ((h ^ (h >>> 15)) >>> 0) % count;
}
