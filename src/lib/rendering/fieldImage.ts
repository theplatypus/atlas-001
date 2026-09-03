import type { ScalarField } from '$world/fields/scalarField.js';

/**
 * Renders a ScalarField into an image for MapLibre.
 *
 * MapLibre draws an `image` source as a quad between four corner coordinates,
 * interpolating linearly in Mercator space. The field is uniform in lon/lat, so
 * each output row is sampled at the latitude that corresponds to its Mercator
 * position - otherwise the raster would drift away from the vector regions
 * towards the top and bottom of the world.
 */

const mercatorY = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const inverseMercatorY = (y: number): number =>
	((Math.atan(Math.exp(y)) - Math.PI / 4) * 360) / Math.PI;

export interface ElevationRampStop {
	/** Elevation in metres. */
	at: number;
	color: [number, number, number];
}

/** Deep water through shelf, lowland, upland, rock and snow. */
export const ELEVATION_RAMP: ElevationRampStop[] = [
	{ at: -6000, color: [8, 24, 56] },
	{ at: -2000, color: [16, 52, 100] },
	{ at: -200, color: [38, 96, 150] },
	{ at: -1, color: [86, 148, 190] },
	{ at: 0, color: [214, 205, 162] },
	{ at: 120, color: [126, 158, 96] },
	{ at: 600, color: [92, 128, 74] },
	{ at: 1400, color: [140, 122, 88] },
	{ at: 2200, color: [122, 106, 98] },
	{ at: 3200, color: [236, 238, 242] }
];

function sampleRamp(stops: ElevationRampStop[], value: number): [number, number, number] {
	const first = stops[0]!;
	if (value <= first.at) return first.color;
	for (let i = 1; i < stops.length; i++) {
		const previous = stops[i - 1]!;
		const current = stops[i]!;
		if (value <= current.at) {
			const span = current.at - previous.at || 1;
			const t = (value - previous.at) / span;
			return [
				Math.round(previous.color[0] + (current.color[0] - previous.color[0]) * t),
				Math.round(previous.color[1] + (current.color[1] - previous.color[1]) * t),
				Math.round(previous.color[2] + (current.color[2] - previous.color[2]) * t)
			];
		}
	}
	return stops[stops.length - 1]!.color;
}

export interface FieldImageOptions {
	/** Output size in pixels; defaults to the field resolution. */
	width?: number;
	height?: number;
	/** Blend a Lambert shade computed from the field gradient. */
	hillshade?: boolean;
	/** Exaggeration applied to the gradient before shading. */
	hillshadeStrength?: number;
}

export interface FieldImage {
	dataUrl: string;
	width: number;
	height: number;
	/** Corner coordinates in MapLibre order: TL, TR, BR, BL. */
	coordinates: [[number, number], [number, number], [number, number], [number, number]];
}

/**
 * Rasterises an elevation field to a data URL plus the corner coordinates an
 * image source needs.
 *
 * Returns undefined when there is no canvas (server-side or a test runner).
 */
export function renderElevationImage(
	field: ScalarField,
	options: FieldImageOptions = {}
): FieldImage | undefined {
	const width = Math.max(1, options.width ?? field.width);
	const height = Math.max(1, options.height ?? field.height);
	const canvas = createCanvas(width, height);
	if (!canvas) return undefined;
	const context = canvas.getContext('2d');
	if (!context) return undefined;

	const { minX, minY, maxX, maxY } = field.extent;
	const topMercator = mercatorY(maxY);
	const bottomMercator = mercatorY(minY);

	const image = context.createImageData(width, height);
	const pixels = image.data;
	const hillshade = options.hillshade ?? false;
	const strength = options.hillshadeStrength ?? 1;

	for (let row = 0; row < height; row++) {
		const t = (row + 0.5) / height;
		const lat = inverseMercatorY(topMercator + (bottomMercator - topMercator) * t);
		for (let col = 0; col < width; col++) {
			const lon = minX + ((col + 0.5) / width) * (maxX - minX);
			const elevation = field.sample(lon, lat);
			let [r, g, b] = sampleRamp(ELEVATION_RAMP, elevation);

			if (hillshade && elevation > 0) {
				const shade = lambertShade(field, lon, lat, strength);
				r = Math.round(r * shade);
				g = Math.round(g * shade);
				b = Math.round(b * shade);
			}

			const i = (row * width + col) * 4;
			pixels[i] = r;
			pixels[i + 1] = g;
			pixels[i + 2] = b;
			pixels[i + 3] = 255;
		}
	}

	context.putImageData(image, 0, 0);
	return {
		dataUrl: canvas.toDataURL('image/png'),
		width,
		height,
		coordinates: [
			[minX, maxY],
			[maxX, maxY],
			[maxX, minY],
			[minX, minY]
		]
	};
}

/**
 * Lambert shading from the local gradient, light from the north-west.
 *
 * Returns a multiplier around 1: below 1 on slopes facing away from the light.
 */
function lambertShade(field: ScalarField, lon: number, lat: number, strength: number): number {
	const stepX = (field.extent.maxX - field.extent.minX) / field.width;
	const stepY = (field.extent.maxY - field.extent.minY) / field.height;
	// Vertical exaggeration: elevation is in metres, the grid in degrees.
	const scale = (strength * 1e-3) / Math.max(stepX, 1e-9);
	const dzdx = (field.sample(lon + stepX, lat) - field.sample(lon - stepX, lat)) / 2;
	const dzdy = (field.sample(lon, lat + stepY) - field.sample(lon, lat - stepY)) / 2;
	const nx = -dzdx * scale;
	const ny = -dzdy * scale;
	const length = Math.hypot(nx, ny, 1);
	// Light direction: north-west, 45 degrees above the horizon.
	const shade = (nx * -0.5 + ny * 0.5 + 0.707) / (length * 1.0);
	return Math.min(1.25, Math.max(0.45, 0.55 + 0.65 * shade));
}

function createCanvas(width: number, height: number): HTMLCanvasElement | undefined {
	if (typeof document === 'undefined') return undefined;
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return canvas;
}
