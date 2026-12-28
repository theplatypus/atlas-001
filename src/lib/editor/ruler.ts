import * as maplibregl from 'maplibre-gl';
import type { Catalogue } from '$i18n/en.js';
import { distanceKm, greatCirclePath } from './measure.js';
import { onMapSurface } from './surface.js';

type Point = [number, number];

const SOURCE = 'ruler';

/**
 * A ruler beside the zoom buttons: switch it on, click two points, and the
 * great-circle distance between them is drawn and labelled. The line follows
 * the cursor until the second click; a third click starts a new measure.
 * Escape, or the button again, puts it away.
 *
 * While it is on, clicks on the map measure instead of selecting, which the
 * map asks it about through `active`.
 */
export class RulerControl implements maplibregl.IControl {
	#map: maplibregl.Map | undefined;
	#container: HTMLDivElement | undefined;
	#button: HTMLButtonElement | undefined;
	#label: maplibregl.Marker | undefined;
	#points: Point[] = [];
	#cursor: Point | undefined;
	#active = false;
	/**
	 * Whether the map's style has loaded, once. Not `isStyleLoaded()`, which
	 * is false again whenever a source is reloading - as the ruler's own is
	 * right after each click - and so skipped drawing the second point.
	 */
	#ready = false;

	/** `text` gives the texts of the moment; `relabel` applies them after a change. */
	constructor(private readonly text: () => Catalogue) {}

	get active(): boolean {
		return this.#active;
	}

	onAdd(map: maplibregl.Map): HTMLElement {
		this.#map = map;
		if (map.loaded()) this.#ready = true;
		else map.once('load', () => (this.#ready = true));
		const container = document.createElement('div');
		container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'ruler-button';
		button.setAttribute('aria-pressed', 'false');
		button.dataset.testid = 'ruler-toggle';
		button.innerHTML =
			'<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">' +
			'<rect x="2" y="7" width="16" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
			'<path d="M5 7v3M8 7v2M11 7v3M14 7v2" stroke="currentColor" stroke-width="1.2"/></svg>';
		button.addEventListener('click', () => this.toggle());
		container.append(button);
		this.#container = container;
		this.#button = button;
		this.relabel();
		map.on('click', this.#onClick);
		map.on('mousemove', this.#onMove);
		window.addEventListener('keydown', this.#onKey);
		return container;
	}

	onRemove(): void {
		this.#map?.off('click', this.#onClick);
		this.#map?.off('mousemove', this.#onMove);
		window.removeEventListener('keydown', this.#onKey);
		this.#label?.remove();
		this.#container?.remove();
		this.#map = undefined;
	}

	/** Writes the button's title and the distance again, in the language of the moment. */
	relabel(): void {
		const { ruler } = this.text().map;
		if (this.#button) this.#button.title = ruler;
		this.#button?.setAttribute('aria-label', ruler);
		if (this.#active) this.#draw();
	}

	toggle(on = !this.#active): void {
		this.#active = on;
		this.#button?.setAttribute('aria-pressed', String(on));
		this.#button?.classList.toggle('active', on);
		if (this.#map) this.#map.getCanvas().style.cursor = on ? 'crosshair' : '';
		if (!on) {
			this.#points = [];
			this.#cursor = undefined;
		}
		this.#draw();
	}

	#onClick = (event: maplibregl.MapMouseEvent): void => {
		if (!this.#active) return;
		// Sky above a tilted map's horizon is not a place to measure from.
		if (!onMapSurface(event.target, event.point)) return;
		const point: Point = [event.lngLat.lng, event.lngLat.lat];
		this.#points = this.#points.length === 1 ? [this.#points[0]!, point] : [point];
		this.#cursor = undefined;
		this.#draw();
	};

	#onMove = (event: maplibregl.MapMouseEvent): void => {
		if (!this.#active || this.#points.length !== 1) return;
		if (!onMapSurface(event.target, event.point)) return;
		this.#cursor = [event.lngLat.lng, event.lngLat.lat];
		this.#draw();
	};

	#onKey = (event: KeyboardEvent): void => {
		if (event.key === 'Escape' && this.#active) this.toggle(false);
	};

	/** Keeps the ruler's layers on top of whatever the map has drawn since. */
	#ensureLayers(map: maplibregl.Map): void {
		if (!map.getSource(SOURCE)) {
			map.addSource(SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
			map.addLayer({
				id: 'ruler-casing',
				type: 'line',
				source: SOURCE,
				filter: ['==', ['geometry-type'], 'LineString'],
				paint: { 'line-color': '#0a0f1a', 'line-width': 4, 'line-opacity': 0.6 }
			});
			map.addLayer({
				id: 'ruler-line',
				type: 'line',
				source: SOURCE,
				filter: ['==', ['geometry-type'], 'LineString'],
				paint: { 'line-color': '#ffd166', 'line-width': 2, 'line-dasharray': [3, 2] }
			});
			map.addLayer({
				id: 'ruler-points',
				type: 'circle',
				source: SOURCE,
				filter: ['==', ['geometry-type'], 'Point'],
				paint: {
					'circle-radius': 4,
					'circle-color': '#ffd166',
					'circle-stroke-color': '#0a0f1a',
					'circle-stroke-width': 1.5
				}
			});
		} else {
			for (const id of ['ruler-casing', 'ruler-line', 'ruler-points']) map.moveLayer(id);
		}
	}

	#draw(): void {
		const map = this.#map;
		if (!map || !this.#ready) return;
		this.#ensureLayers(map);
		const ends =
			this.#points.length === 2
				? this.#points
				: this.#cursor
					? [this.#points[0]!, this.#cursor]
					: [];
		const features: GeoJSON.Feature[] = this.#points.map((p) => ({
			type: 'Feature',
			properties: {},
			geometry: { type: 'Point', coordinates: p }
		}));
		let label: { at: Point; text: string } | undefined;
		if (ends.length === 2 && this.#points.length >= 1) {
			const [a, b] = ends as [Point, Point];
			const path = greatCirclePath(a, b);
			features.push({
				type: 'Feature',
				properties: {},
				geometry: { type: 'LineString', coordinates: path }
			});
			label = {
				at: path[Math.floor(path.length / 2)]!,
				text: this.text().numbers.write('distance', distanceKm(a, b))
			};
		}
		(map.getSource(SOURCE) as maplibregl.GeoJSONSource).setData({
			type: 'FeatureCollection',
			features
		});
		if (label) {
			if (!this.#label) {
				const element = document.createElement('div');
				element.className = 'ruler-label';
				element.dataset.testid = 'ruler-distance';
				this.#label = new maplibregl.Marker({ element, anchor: 'bottom', offset: [0, -6] });
			}
			this.#label.getElement().textContent = label.text;
			this.#label.setLngLat(label.at).addTo(map);
		} else {
			this.#label?.remove();
		}
	}
}
