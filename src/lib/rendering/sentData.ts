import { digestFeatures } from '$world/pipeline/digest.js';
import type { FeatureCollection } from './geojson.js';

/**
 * Remembers what each of the map's GeoJSON sources was last given, so that
 * the same shapes are not given again.
 *
 * MapLibre's worker answers new data by building its whole index of a source
 * afresh, and the old one is only freed later. A page and all its workers
 * share one JavaScript heap of 4 GB, whatever the machine has: a planet's
 * shapes given again at every change of the world, a selection included,
 * could fill it, and the tab then crashes.
 *
 * It keeps a digest rather than the shapes, which would take room in that same
 * heap, and which could be edited in place.
 */
export class SentData {
	readonly #digests = new Map<string, string>();

	/** Whether a source needs `data`, which it is then taken to have been given. */
	take(source: string, data: FeatureCollection): boolean {
		const digest = digestFeatures(data.features);
		if (this.#digests.get(source) === digest) return false;
		this.#digests.set(source, digest);
		return true;
	}

	/** A source was given something else, such as the preview of a drag. */
	forget(source: string): void {
		this.#digests.delete(source);
	}
}
