import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Catalogue } from '$i18n/en.js';

/**
 * Writes the texts of what MapLibre draws itself, and of the pin, in the
 * language given. MapLibre takes its texts once, when the map is made, so they
 * are written over the ones it put there.
 */
export function relabelMap(map: MapLibreMap, { map: said }: Catalogue): void {
	const root = map.getContainer();
	const label = (selector: string, text: string, title = true): void => {
		for (const element of root.querySelectorAll<HTMLElement>(selector)) {
			element.setAttribute('aria-label', text);
			if (title) element.title = text;
		}
	};
	label('.maplibregl-ctrl-zoom-in', said.zoomIn);
	label('.maplibregl-ctrl-zoom-out', said.zoomOut);
	label('.maplibregl-ctrl-compass', said.resetBearing);
	label('.maplibregl-canvas', said.title, false);
	label('.maplibregl-popup-close-button', said.closePopup, false);
	const pin = root.querySelector<HTMLElement>('.place-pin');
	if (pin) pin.title = said.pin;
}
