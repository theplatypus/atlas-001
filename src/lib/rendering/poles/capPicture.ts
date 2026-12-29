import type * as maplibregl from 'maplibre-gl';
import type { Position } from '$world/geometry/geometry.js';
import { CAP_REACH, toCapPlane } from './capPlane.js';
import type { Pole } from './capPlane.js';
import { WIDEST_STEP } from './capRim.js';

/**
 * A pole's cap painted as a picture: the map's own fill and line layers, in
 * their order and in the colours, widths and dashes MapLibre works out for
 * them, over the plane of the cap. What the map draws up to its last row is
 * drawn here past it.
 */

/** Shapes are kept from this many degrees from the pole on. */
export const KEPT = CAP_REACH * 1.5;

interface Shape {
	/** As MapLibre's filters and expressions read a feature. */
	feature: { type: 1 | 2 | 3; id?: unknown; properties: Record<string, unknown>; geometry: [] };
	/** Lines, or the outlines of an area, on the plane from 0 to 1: x and y in turn. */
	paths: Float32Array[];
	area: boolean;
}

export type Shapes = readonly Shape[];

interface Collection {
	features: readonly {
		id?: unknown;
		properties: Record<string, unknown> | null;
		geometry: { type: string; coordinates?: unknown };
	}[];
}

/** The shapes near a pole of a GeoJSON collection in longitude and latitude. */
export function shapesNearPole(collection: Collection, pole: Pole): Shapes {
	const near = ([, lat]: Position) => 90 - pole * lat < KEPT;
	const onPlane = (line: readonly Position[]): Float32Array => {
		const out: number[] = [];
		line.forEach(([lon, lat], i) => {
			const [from, start] = i > 0 ? line[i - 1]! : [lon, lat];
			// A long way round the pole, as along the far edge of a planet's
			// sea, is a circle here and not a straight line.
			const steps = Math.max(1, Math.ceil(Math.abs(lon - from) / WIDEST_STEP));
			for (let k = 1; k <= steps; k++) {
				const t = k / steps;
				out.push(...toCapPlane(pole, from + (lon - from) * t, start + (lat - start) * t));
			}
		});
		return Float32Array.from(out);
	};
	return shapesOf(collection, (line) => (line.some(near) ? onPlane(line) : undefined));
}

/** The shapes of a cap built as a tile of its own, `size` steps across. */
export function shapesOnPlane(features: Collection['features'], size: number): Shapes {
	return shapesOf({ features }, (line) => Float32Array.from(line.flat(), (v) => v / size));
}

function shapesOf(
	{ features }: Collection,
	path: (line: readonly Position[]) => Float32Array | undefined
): Shapes {
	const out: Shape[] = [];
	for (const { id, properties, geometry } of features) {
		const { type, coordinates } = geometry;
		const area = type.endsWith('Polygon');
		if (!area && !type.endsWith('LineString')) continue;
		const lines = (
			type === 'LineString'
				? [coordinates]
				: type === 'MultiPolygon'
					? (coordinates as unknown[][]).flat()
					: coordinates
		) as Position[][];
		const paths: Float32Array[] = [];
		for (const line of lines) {
			const made = path(line);
			if (made) paths.push(made);
		}
		if (paths.length === 0) continue;
		const feature = { type: area ? 3 : 2, id, properties: properties ?? {}, geometry: [] } as const;
		out.push({ feature: { ...feature, geometry: [] }, paths, area });
	}
	return out;
}

/** What this module reads of a MapLibre style layer: its filter, and its paint at the map's zoom. */
interface EvaluatedLayer {
	type: string;
	source: string;
	sourceLayer?: string;
	isHidden(zoom: number): boolean;
	_featureFilter: { filter(globals: { zoom: number }, feature: Shape['feature']): boolean };
	paint: {
		get(name: string): { evaluate(feature: Shape['feature'], state: object): unknown } | undefined;
	};
	getPaintProperty(name: string): unknown;
	getLayoutProperty(name: string): unknown;
}

export interface CapPictureOptions {
	map: maplibregl.Map;
	/** The shapes a layer draws, by its source and the part of it. */
	shapes(source: string, sourceLayer: string | undefined): Shapes;
	/** Draws a layer that is an image: the relief, or a field. */
	image(id: string, context: CanvasRenderingContext2D): void;
	/** The layers from this one on are drawn over the light of 3D relief. */
	overlayFrom: string;
	/** Layers left out: what follows the pointer. */
	skip: ReadonlySet<string>;
	/** Pixels of the picture to a pixel of the screen. */
	scale: number;
}

/**
 * Paints a cap in two parts, `ground` and what lies over the light of 3D
 * relief, on canvases of one size.
 */
export function paintCap(
	ground: CanvasRenderingContext2D,
	overlay: CanvasRenderingContext2D,
	{ map, shapes, image, overlayFrom, skip, scale }: CapPictureOptions
): void {
	const { width } = ground.canvas;
	for (const context of [ground, overlay]) context.clearRect(0, 0, width, width);
	const zoom = map.getZoom();
	let context = ground;
	for (const id of map.getLayersOrder()) {
		if (id === overlayFrom) context = overlay;
		if (skip.has(id)) continue;
		const layer = map.getLayer(id) as unknown as EvaluatedLayer | undefined;
		if (!layer || layer.type === 'custom' || layer.isHidden(zoom)) continue;
		if (layer.type === 'background') {
			context.fillStyle = String(layer.paint.get('background-color'));
			context.fillRect(0, 0, width, width);
		} else if (layer.type === 'raster') {
			image(id, context);
		} else if (layer.type === 'fill' || layer.type === 'line') {
			const wanted = shapes(layer.source, layer.sourceLayer).filter(({ feature }) =>
				layer._featureFilter.filter({ zoom }, feature)
			);
			if (layer.type === 'fill') paintFills(context, layer, wanted, scale);
			else paintLines(context, layer, wanted, scale);
		}
	}
	for (const each of [ground, overlay]) {
		each.globalAlpha = 1;
		each.setLineDash([]);
	}
}

function paintFills(
	context: CanvasRenderingContext2D,
	layer: EvaluatedLayer,
	shapes: Shapes,
	scale: number
): void {
	const { width } = context.canvas;
	const outlined = layer.getPaintProperty('fill-outline-color') !== undefined;
	const read = (name: string, { feature }: Shape) => layer.paint.get(name)!.evaluate(feature, {});
	context.setLineDash([]);
	for (const shape of shapes) {
		if (!shape.area) continue;
		const path = new Path2D();
		for (const points of shape.paths) trace(path, points, width, true);
		context.globalAlpha = Number(read('fill-opacity', shape));
		context.fillStyle = String(read('fill-color', shape));
		context.fill(path);
		if (!outlined) continue;
		context.lineWidth = scale;
		context.strokeStyle = String(read('fill-outline-color', shape));
		context.stroke(outline(shape, width));
	}
}

function paintLines(
	context: CanvasRenderingContext2D,
	layer: EvaluatedLayer,
	shapes: Shapes,
	scale: number
): void {
	const across = context.canvas.width;
	const read = (name: string, { feature }: Shape) => layer.paint.get(name)?.evaluate(feature, {});
	context.lineCap = (layer.getLayoutProperty('line-cap') as CanvasLineCap) ?? 'butt';
	context.lineJoin = (layer.getLayoutProperty('line-join') as CanvasLineJoin) ?? 'miter';
	for (const shape of shapes) {
		const alpha = Number(read('line-opacity', shape));
		const width = Number(read('line-width', shape));
		if (!(alpha > 0) || !(width > 0)) continue;
		// Close up the picture is coarser than the screen, and a line thinner than its pixels comes out in dots.
		const wide = Math.max(1, width * scale);
		context.globalAlpha = alpha;
		context.lineWidth = wide;
		context.strokeStyle = String(read('line-color', shape));
		// Dashes are lengths of the line's own width. One with no gap is a plain line.
		const dash = read('line-dasharray', shape) as { to?: number[] } | number[] | undefined;
		const lengths = (Array.isArray(dash) ? dash : dash?.to) ?? [];
		context.setLineDash(lengths.some((v, i) => i % 2 && v > 0) ? lengths.map((v) => v * wide) : []);
		context.stroke(outline(shape, across));
	}
}

/**
 * The lines of a shape, or the outline of an area. An area over the pole is
 * cut open to it along a meridian, both sides of the cut at one place: that is
 * no part of its outline.
 */
function outline({ paths, area }: Shape, width: number): Path2D {
	const path = new Path2D();
	for (const points of paths) {
		if (area) {
			const last = points.length - 2;
			let from = 0;
			for (let i = 0; i <= last; i += 2) {
				if (!atPole(points, i)) continue;
				if (i - 2 > from) trace(path, points.subarray(from, i), width, false);
				from = i + 2;
			}
			if (from === 0) trace(path, points, width, true);
			else if (last > from) trace(path, points.subarray(from), width, false);
		} else trace(path, points, width, false);
	}
	return path;
}

const atPole = (points: Float32Array, i: number) =>
	Math.abs(points[i]! - 0.5) < 1e-7 && Math.abs(points[i + 1]! - 0.5) < 1e-7;

function trace(path: Path2D, points: Float32Array, width: number, closed: boolean): void {
	path.moveTo(points[0]! * width, points[1]! * width);
	for (let i = 2; i < points.length; i += 2) {
		path.lineTo(points[i]! * width, points[i + 1]! * width);
	}
	if (closed) path.closePath();
}
