import type { Catalogue } from '$i18n/en.js';
import { encodeInWorker } from '$rendering/export/encodeHeights.js';
import { heightmapName, makeHeightmap, WorldChanged } from '$rendering/export/heightmap.js';
import type { HeightmapSize, HeightSource } from '$rendering/export/heightmap.js';
import type { ImageScale, MapImage } from '$rendering/export/mapImage.js';
import type { WorldExtent } from '$world/model/types.js';
import { downloadFile } from '../download.js';
import { causeOf } from '../errorText.js';

/** What the map on screen gives the exports. */
export interface ExportedMap {
	readonly heights: HeightSource;
	capture(scale: ImageScale): Promise<MapImage>;
}

/** The world as the exports need it. */
interface ExportedWorld {
	id: string;
	extent: WorldExtent;
}

/**
 * Saves the map as an image and the terrain as a heightmap, one at a time.
 * Neither touches the world: what they are doing is kept here alone.
 */
export class MapExports {
	/** What is being made, if anything; a heightmap with the share of it done. */
	job = $state<{ kind: 'image' } | { kind: 'heightmap'; share: number } | null>(null);
	/** The map on screen, once it has loaded. */
	map = $state.raw<ExportedMap | null>(null);
	#cancel: AbortController | undefined;

	constructor(
		private readonly world: () => ExportedWorld,
		private readonly say: (say: (text: Catalogue) => string) => void
	) {}

	async saveImage(scale: ImageScale): Promise<void> {
		if (this.job || !this.map) return;
		const { id } = this.world();
		this.job = { kind: 'image' };
		try {
			const { blob, width, height, full } = await this.map.capture(scale);
			downloadFile(`${id}.map_${width}x${height}.png`, [blob], 'image/png');
			this.say((t) =>
				full ? t.status.imageSaved(width, height) : t.status.imageSmaller(width, height)
			);
		} catch (error) {
			this.say((t) => t.errors.exportFailed(causeOf(error)));
		} finally {
			this.job = null;
		}
	}

	async saveHeightmap(size: HeightmapSize, flattenSea: boolean): Promise<void> {
		if (this.job || !this.map) return;
		const { id, extent } = this.world();
		const cancel = new AbortController();
		this.#cancel = cancel;
		this.job = { kind: 'heightmap', share: 0 };
		try {
			const made = await makeHeightmap(this.map.heights, extent, {
				size,
				flattenSea,
				encode: encodeInWorker,
				signal: cancel.signal,
				onProgress: (share) => (this.job = { kind: 'heightmap', share })
			});
			downloadFile(heightmapName(id, made), made.parts, 'image/png');
			this.say((t) => t.status.heightmapSaved(made.min, made.max));
		} catch (error) {
			if (cancel.signal.aborted) this.say((t) => t.status.heightmapCancelled);
			else if (error instanceof WorldChanged) this.say((t) => t.status.heightmapStopped);
			else this.say((t) => t.errors.exportFailed(causeOf(error)));
		} finally {
			this.#cancel = undefined;
			this.job = null;
		}
	}

	/** Stops the heightmap being made: no file is saved. */
	cancel(): void {
		this.#cancel?.abort();
	}
}
