import type * as maplibregl from 'maplibre-gl';
import type { Painter } from '../fieldImage.js';
import type { TileService } from '../tiles/tileService.js';
import type { CapShapes } from '../tiles/tile.worker.js';
import type { CapGround } from './capGround.js';
import { CapLayer, pixelsPerDegree } from './capLayer.js';
import type { CapDrawing } from './capLayer.js';
import { paintCap, shapesNearPole, shapesOnPlane } from './capPicture.js';
import type { Shapes } from './capPicture.js';
import { CAP_REACH, fromCapPlane, POLES } from './capPlane.js';
import type { Pole } from './capPlane.js';

/**
 * Keeps the globe's two caps like the map below them: redrawn when what the
 * map shows has changed and it has come to rest, and only while they are in
 * view.
 */

/** Pixels across a cap's picture, at the least and at the most. */
const LEAST_PIXELS = 512;
const MOST_PIXELS = 2048;
/** Finer detail than this is not drawn: close up, a cap is softer than the map beside it. */
const FINEST_LEVEL = 3;
/** Points across a cap's ground from each level on. */
const GROUND_POINTS = [512, 1024];
/** Lattice steps across the shapes of a cap. */
const SHAPE_STEPS = 512;
/** Pixels across a cap's picture of a field, which has a cell to several of them. */
const FIELD_PIXELS = 512;
/** Zooms apart that a picture is drawn again. */
const ZOOM_STEP = 0.25;
/** The pole is out of view once the map's middle is this far past the equator. */
const OUT_OF_VIEW = 40;

export interface PolarCapsOptions {
	map: maplibregl.Map;
	tiles: TileService;
	/** The data last given to a GeoJSON source. */
	data(source: string): Parameters<typeof shapesNearPole>[0] | undefined;
	/** Paints places as an image layer shows them; nothing for the relief, or without an image. */
	painter(): Painter | undefined;
	/** The layers that show the relief tiles, and a field as an image. */
	reliefLayer: string;
	fieldLayer: string;
	/** The layers from this one on lie over the light of 3D relief. */
	overlayFrom: string;
	/** Layers that follow the pointer, which the caps leave out. */
	skip: ReadonlySet<string>;
}

interface Cap {
	drawing: CapDrawing;
	/** What the parts were last made from. */
	groundKey: string;
	ground?: CapGround;
	shapesKey: string;
	shapes?: CapShapes;
	/** The state of the map the picture shows. */
	drawn: { version: number; zoom: number; ground?: CapGround; shapes?: CapShapes } | undefined;
	busy: boolean;
}

export class PolarCaps {
	readonly layer = new CapLayer();
	#options: PolarCapsOptions;
	#caps = new Map<Pole, Cap>();
	#version = 0;
	#enabled = false;
	#shade = false;
	#contourInterval = 0;
	/** The shapes near each pole of the collections drawn, for as long as those live. */
	#near = new WeakMap<object, Map<Pole, Shapes>>();
	#onIdle = () => this.#refresh();

	constructor(options: PolarCapsOptions) {
		this.#options = options;
		options.map.addLayer(this.layer);
		options.map.on('idle', this.#onIdle);
	}

	/** Notes that something the map draws has changed. */
	changed(): void {
		this.#version++;
	}

	/** Whether there are caps to draw, on a globe that has poles, and how the map beside them is drawn. */
	configure(on: { enabled: boolean; shade: boolean; lit: boolean; contourInterval: number }): void {
		this.#enabled = on.enabled;
		this.#shade = on.shade;
		this.layer.lit = on.lit;
		this.#contourInterval = on.contourInterval;
		if (!on.enabled) {
			for (const pole of POLES) this.layer.show(pole, undefined);
			this.#caps.clear();
		}
		this.changed();
		this.#options.map.triggerRepaint();
	}

	/** Whether the caps in view show the map as it is. */
	get settled(): boolean {
		return POLES.every((pole) => {
			if (!this.#enabled || !this.#inView(pole)) return true;
			const cap = this.#caps.get(pole);
			return cap !== undefined && !cap.busy && this.#isCurrent(cap);
		});
	}

	dispose(): void {
		this.#options.map.off('idle', this.#onIdle);
		this.#caps.clear();
	}

	#inView(pole: Pole): boolean {
		return pole * this.#options.map.getCenter().lat > -OUT_OF_VIEW;
	}

	#isCurrent({ drawn, ground, shapes }: Cap): boolean {
		return (
			drawn !== undefined &&
			drawn.version === this.#version &&
			Math.abs(drawn.zoom - this.#options.map.getZoom()) < ZOOM_STEP &&
			drawn.ground === ground &&
			drawn.shapes === shapes
		);
	}

	#refresh(): void {
		if (!this.#enabled) return;
		for (const pole of POLES) if (this.#inView(pole)) void this.#update(pole);
	}

	async #update(pole: Pole): Promise<void> {
		const { map, tiles, reliefLayer } = this.#options;
		const { detail } = tiles;
		let cap = this.#caps.get(pole);
		if (!detail || cap?.busy) return;
		if (cap && this.#isCurrent(cap)) return;
		if (!cap) {
			const canvas = () => document.createElement('canvas');
			const drawing = { ground: canvas(), overlay: canvas() };
			cap = { drawing, groundKey: '', shapesKey: '', drawn: undefined, busy: false };
			this.#caps.set(pole, cap);
		}
		cap.busy = true;
		const version = this.#version;
		const zoom = map.getZoom();
		const level = Math.min(FINEST_LEVEL, detail.levelForZoom(zoom));
		const relief = map.getLayoutProperty(reliefLayer, 'visibility') !== 'none';
		let stale = false;
		if (relief || map.getTerrain()) {
			// The zoom of the relief tiles beside the cap, which sets how strongly they are shaded.
			const z = Math.round(zoom) + 1;
			const size = GROUND_POINTS[Math.min(level, GROUND_POINTS.length - 1)]!;
			const request = { pole, size, level, z, shade: this.#shade };
			const key = JSON.stringify([tiles.version, request]);
			if (key !== cap.groundKey) {
				const ground = await tiles.capGround(request);
				if (ground) [cap.ground, cap.groundKey] = [ground, key];
				else stale = true;
			}
		} else [cap.ground, cap.groundKey] = [undefined, ''];
		if (zoom >= detail.thresholdZoom && !stale) {
			const request = {
				pole,
				size: SHAPE_STEPS,
				level,
				contourInterval: this.#contourInterval
			};
			const key = JSON.stringify([tiles.version, request]);
			if (key !== cap.shapesKey) {
				const shapes = await tiles.capShapes(request);
				if (shapes) [cap.shapes, cap.shapesKey] = [shapes, key];
				else stale = true;
			}
		}
		cap.busy = false;
		// The world, or the map, has moved on: drawn once it rests again.
		if (this.#caps.get(pole) !== cap || !this.#enabled) return;
		if (stale) {
			map.triggerRepaint();
			return;
		}
		this.#draw(pole, cap);
		cap.drawn = { version, zoom, ground: cap.ground, shapes: cap.shapes };
		this.layer.show(pole, cap.drawing);
	}

	#draw(pole: Pole, cap: Cap): void {
		const { map, painter, data, reliefLayer, fieldLayer, overlayFrom, skip } = this.#options;
		const across = 2 * CAP_REACH * pixelsPerDegree(map);
		const wanted = across * map.getPixelRatio();
		const size = Math.min(
			MOST_PIXELS,
			Math.max(LEAST_PIXELS, 2 ** Math.ceil(Math.log2(Math.max(1, wanted))))
		);
		const { ground, overlay } = cap.drawing;
		for (const canvas of [ground, overlay]) {
			if (canvas.width !== size) canvas.width = canvas.height = size;
		}
		paintCap(ground.getContext('2d')!, overlay.getContext('2d')!, {
			map,
			overlayFrom,
			skip,
			scale: size / across,
			shapes: (source, layer) => {
				if (source === 'detail') {
					const features = cap.shapes?.[layer ?? ''];
					return features
						? this.#kept(features, pole, () => shapesOnPlane(features, SHAPE_STEPS))
						: [];
				}
				const collection = data(source);
				return collection
					? this.#kept(collection, pole, () => shapesNearPole(collection, pole))
					: [];
			},
			image: (id, context) => {
				if (id === reliefLayer && cap.ground) {
					stamp(context, cap.ground.pixels, cap.ground.size);
				} else if (id === fieldLayer) {
					const paint = painter();
					if (paint) stamp(context, paintPlane(pole, paint), FIELD_PIXELS);
				}
			}
		});
		cap.drawing = {
			ground,
			overlay,
			...(cap.ground ? { heights: cap.ground.heights, size: cap.ground.size } : {})
		};
	}

	#kept(from: object, pole: Pole, make: () => Shapes): Shapes {
		let made = this.#near.get(from);
		if (!made) this.#near.set(from, (made = new Map()));
		let shapes = made.get(pole);
		if (!shapes) made.set(pole, (shapes = make()));
		return shapes;
	}
}

function paintPlane(pole: Pole, paint: Painter): Uint8ClampedArray {
	const pixels = new Uint8ClampedArray(4 * FIELD_PIXELS * FIELD_PIXELS);
	for (let j = 0; j < FIELD_PIXELS; j++) {
		for (let i = 0; i < FIELD_PIXELS; i++) {
			const [lon, lat] = fromCapPlane(pole, (i + 0.5) / FIELD_PIXELS, (j + 0.5) / FIELD_PIXELS);
			paint(lon, lat, pixels, 4 * (j * FIELD_PIXELS + i));
		}
	}
	return pixels;
}

/** Lays an image over a whole canvas, whatever its size, letting through what is under it where it is clear. */
function stamp(context: CanvasRenderingContext2D, pixels: Uint8ClampedArray, size: number): void {
	const canvas = new OffscreenCanvas(size, size);
	canvas
		.getContext('2d')!
		.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
	context.globalAlpha = 1;
	context.drawImage(canvas, 0, 0, context.canvas.width, context.canvas.height);
}
