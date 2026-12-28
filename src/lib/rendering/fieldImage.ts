import { CubeSphereGrid } from '$world/fields/cubeSphere.js';
import { asLonLat, newLocated, readBetween } from '$world/fields/grid.js';
import type { ScalarField } from '$world/fields/scalarField.js';
import type { WorldExtent } from '$world/model/types.js';

/**
 * Renders a ScalarField into an image for MapLibre.
 *
 * MapLibre draws an `image` source as a quad between four corner coordinates,
 * interpolating linearly in Mercator space. The field is uniform in lon/lat, so
 * each output row is sampled at the latitude that corresponds to its Mercator
 * position - otherwise the raster would drift away from the vector regions
 * towards the top and bottom of the world.
 */

const RADIANS = Math.PI / 180;
const mercatorY = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
/** Where Web Mercator stops: its map is a square. */
const MERCATOR_LIMIT = 85.051;
/** The part of a world the map can draw: a planet reaches past it, to its poles. */
function drawnExtent({ minX, minY, maxX, maxY }: WorldExtent): WorldExtent {
	return {
		minX,
		minY: Math.max(minY, -MERCATOR_LIMIT),
		maxX,
		maxY: Math.min(maxY, MERCATOR_LIMIT)
	};
}
/**
 * The size of a field's own image: a pixel to a cell. A planet's cells do not
 * lie in rows, so its image has a pixel to a cell's width at the equator.
 */
function ownPixels({ grid, width, height, extent }: ScalarField): [number, number] {
	if (!(grid instanceof CubeSphereGrid)) return [width, height];
	const { minX, minY, maxX, maxY } = drawnExtent(extent);
	return [Math.round((maxX - minX) / grid.cellSize), Math.round((maxY - minY) / grid.cellSize)];
}
const inverseMercatorY = (y: number): number =>
	((Math.atan(Math.exp(y)) - Math.PI / 4) * 360) / Math.PI;

export interface RampStop {
	/** Field value at which this colour applies. */
	at: number;
	color: [number, number, number];
}

/** Kept for readability at the call sites that deal in metres. */
export type ElevationRampStop = RampStop;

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
	// Bare rock, then snow: high ranges keep their shape instead of turning
	// into one white blob above the old top of the scale.
	{ at: 3200, color: [142, 132, 126] },
	{ at: 4400, color: [196, 194, 196] },
	{ at: 5600, color: [236, 238, 242] },
	{ at: 8000, color: [252, 252, 255] }
];

/**
 * Bare rock by height: darker low down, lighter higher up, where weathered
 * rock and scree pale. What ground above the treeline is drawn in, and the
 * relief map's colour above 2,200 m, where its elevation colours stop: snow
 * there comes from the climate, not from height alone.
 */
const ROCK_RAMP: RampStop[] = [
	{ at: 1200, color: [116, 106, 96] },
	{ at: 2200, color: [122, 106, 98] },
	{ at: 3500, color: [138, 130, 126] },
	{ at: 5000, color: [160, 156, 154] },
	{ at: 8000, color: [184, 182, 182] }
];

/** The relief map's elevation colours: the elevation ramp up to 2,200 m, rock above. */
export const RELIEF_RAMP: RampStop[] = [
	...ELEVATION_RAMP.filter((stop) => stop.at <= 2200),
	...ROCK_RAMP.filter((stop) => stop.at > 2200)
];

const SNOW: [number, number, number] = [244, 246, 250];

/** Hermite step from 0 at `from` to 1 at `to`; `from` may be above `to`. */
function smoothstep(from: number, to: number, value: number): number {
	const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return t * t * (3 - 2 * t);
}

/**
 * The relief map's colour for ground at `elevation` metres whose warmest
 * month averages `warmest` degrees, on a slope of `slope` metres per metre.
 *
 * Below 1,200 m, the elevation colours as they always were. Above, ground
 * fades to bare rock where the warmest month is too cool for trees (about
 * 10 degrees), and snow lies where it stays below freezing - shed by slopes
 * steeper than about 31 to 42 degrees, which stay rock. Every boundary is a
 * blend, so there is no hard edge.
 */
export function reliefColour(
	elevation: number,
	warmest: number,
	slope: number
): [number, number, number] {
	const base = sampleRamp(RELIEF_RAMP, elevation);
	if (elevation <= 1200) return base;
	const high = smoothstep(1200, 1600, elevation);
	const rock = high * smoothstep(12, 8, warmest);
	const snow = high * smoothstep(0, -2, warmest) * (1 - smoothstep(0.6, 0.9, slope));
	const stone = sampleRamp(ROCK_RAMP, elevation);
	const out: [number, number, number] = [0, 0, 0];
	for (let c = 0; c < 3; c++) {
		const ground = base[c]! + (stone[c]! - base[c]!) * rock;
		out[c] = Math.round(ground + (SNOW[c]! - ground) * snow);
	}
	return out;
}

/** Cold through temperate to hot, in degrees Celsius. */
export const TEMPERATURE_RAMP: RampStop[] = [
	{ at: -40, color: [40, 50, 110] },
	{ at: -20, color: [60, 110, 180] },
	{ at: -5, color: [120, 180, 215] },
	{ at: 5, color: [205, 225, 210] },
	{ at: 15, color: [235, 215, 130] },
	{ at: 25, color: [225, 140, 70] },
	{ at: 35, color: [175, 45, 40] }
];

/** Arid through to saturated, in millimetres of annual rainfall. */
/**
 * Share of the year warm enough to grow, 0 to 1.
 *
 * Its own ramp rather than a reused one because the interesting part is the
 * short end: the difference between two months of growing season and four is
 * the difference between tundra and forest, and a linear grey would hide it.
 */
export const GROWING_SEASON_RAMP: RampStop[] = [
	{ at: 0, color: [60, 62, 70] },
	{ at: 0.15, color: [120, 110, 95] },
	{ at: 0.35, color: [170, 165, 95] },
	{ at: 0.6, color: [120, 165, 80] },
	{ at: 0.85, color: [50, 130, 65] },
	{ at: 1, color: [25, 95, 55] }
];

/**
 * Tectonic uplift, -1 to 1: trenches and rifts blue, quiet plate interiors
 * grey, mountain belts and ridges red.
 */
export const TECTONICS_RAMP: RampStop[] = [
	{ at: -0.8, color: [30, 70, 150] },
	{ at: -0.3, color: [110, 160, 205] },
	{ at: 0, color: [218, 216, 208] },
	{ at: 0.3, color: [230, 160, 100] },
	{ at: 0.8, color: [160, 40, 35] }
];

export const MOISTURE_RAMP: RampStop[] = [
	{ at: 0, color: [190, 160, 110] },
	{ at: 200, color: [214, 196, 140] },
	{ at: 600, color: [180, 200, 120] },
	{ at: 1200, color: [96, 170, 130] },
	{ at: 2200, color: [42, 124, 150] },
	{ at: 3500, color: [24, 70, 130] }
];

/**
 * Thickness of sediment, in metres. Its stops are steps of about ten, as
 * most fills are a few metres thick and a few are hundreds: the legend shows
 * them evenly spaced.
 */
export const SEDIMENT_RAMP: RampStop[] = [
	{ at: 0, color: [92, 98, 110] },
	{ at: 1, color: [232, 222, 190] },
	{ at: 10, color: [226, 188, 110] },
	{ at: 100, color: [190, 112, 50] },
	{ at: 1000, color: [104, 42, 30] }
];

/** Where the height stage built delta lobes: 1 on them, 0 elsewhere. */
export const DELTA_LAND_RAMP: RampStop[] = [
	{ at: 0, color: [92, 98, 110] },
	{ at: 1, color: [240, 176, 64] }
];

export function sampleRamp(stops: RampStop[], value: number): [number, number, number] {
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
	/** Blend a Lambert shade computed from the relief gradient. */
	hillshade?: boolean;
	/** Exaggeration applied to the gradient before shading. */
	hillshadeStrength?: number;
	/** Field to take the relief from; defaults to the field being drawn. */
	reliefField?: ScalarField;
	/** Sample rather than interpolate: for classifications such as biomes. */
	discrete?: boolean;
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
/**
 * How a field value becomes a colour.
 *
 * Passed in rather than switched on inside, so a new layer is a ramp and a
 * label rather than another branch in the renderer.
 */
export type Colorizer = (value: number) => [number, number, number];

export function rampColorizer(stops: RampStop[]): Colorizer {
	return (value) => sampleRamp(stops, value);
}

export function renderFieldImage(
	field: ScalarField,
	colorize: Colorizer,
	options: FieldImageOptions = {}
): FieldImage | undefined {
	const [across, down] = ownPixels(field);
	const width = Math.max(1, options.width ?? across);
	const height = Math.max(1, options.height ?? down);
	const canvas = createCanvas(width, height);
	if (!canvas) return undefined;
	const context = canvas.getContext('2d');
	if (!context) return undefined;

	const { minX, minY, maxX, maxY } = drawnExtent(field.extent);
	const topMercator = mercatorY(maxY);
	const bottomMercator = mercatorY(minY);

	const image = context.createImageData(width, height);
	const paint = fieldPainter(field, colorize, options);

	for (let row = 0; row < height; row++) {
		const t = (row + 0.5) / height;
		const lat = inverseMercatorY(topMercator + (bottomMercator - topMercator) * t);
		for (let col = 0; col < width; col++) {
			const lon = minX + ((col + 0.5) / width) * (maxX - minX);
			paint(lon, lat, image.data, (row * width + col) * 4);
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

/** Writes the colour of a place, as RGBA, into `pixels` from `i`. */
export type Painter = (lon: number, lat: number, pixels: Uint8ClampedArray, i: number) => void;

/** Colours places from a field, shaded as the options say. */
export function fieldPainter(
	field: ScalarField,
	colorize: Colorizer,
	options: FieldImageOptions = {}
): Painter {
	const strength = options.hillshadeStrength ?? 1;
	// Relief can be shaded from a different field: a biome or temperature map
	// still reads better with the terrain under it.
	const ground = options.hillshade ? groundOf(options.reliefField ?? field) : undefined;
	// A classification has no meaningful midpoint between two values, so it is
	// sampled rather than interpolated.
	const read = options.discrete
		? (lon: number, lat: number) => field.sampleNearest(lon, lat)
		: (lon: number, lat: number) => field.sample(lon, lat);
	return (lon, lat, pixels, i) => {
		let [r, g, b] = colorize(read(lon, lat));
		if (ground) {
			const [height, east, north] = ground(lon, lat);
			if (height > 0) {
				const shade = shadeFromGradient(east, north, strength);
				r = Math.round(r * shade);
				g = Math.round(g * shade);
				b = Math.round(b * shade);
			}
		}
		pixels[i] = r;
		pixels[i + 1] = g;
		pixels[i + 2] = b;
		pixels[i + 3] = 255;
	};
}

/**
 * Lays black or white over a place, as RGBA into `pixels` from `i`: what
 * darkens or lightens it as multiplying its colour by the shade would.
 */
export function shadePainter(relief: ScalarField, strength = 1.4): Painter {
	const ground = groundOf(relief);
	return (lon, lat, pixels, i) => {
		const [height, east, north] = ground(lon, lat);
		if (height <= 0) return;
		const shade = shadeFromGradient(east, north, strength);
		const light = shade > 1;
		pixels[i] = light ? 255 : 0;
		pixels[i + 1] = light ? 255 : 0;
		pixels[i + 2] = light ? 255 : 0;
		pixels[i + 3] = Math.round(255 * Math.min(0.6, light ? (shade - 1) * 1.2 : 1 - shade));
	};
}

/** Most pixels the shade overlay may use, whatever the size of the world. */
const SHADE_PIXEL_BUDGET = 2_500_000;

/**
 * Shading alone, as a translucent overlay: dark where slopes face away from
 * the light, pale where they face it, clear on flat ground and at sea.
 *
 * For drawing over vector relief. Colour comes from the sharp bands beneath;
 * this adds only the light, which is a continuous quantity and so belongs in a
 * raster. Multiplying a colour by the shade, as the full raster does, and
 * laying black or white over it at the matching opacity come to the same
 * thing, which is why the two renderings read alike.
 */
export function renderShadeImage(relief: ScalarField, strength = 1.4): FieldImage | undefined {
	// Drawn finer than the grid. Height is sampled bilinearly, so the extra
	// pixels follow the interpolated slope and ridges stop showing as rows of
	// cells; capped so a planet stays a few million pixels.
	const [across, down] = ownPixels(relief);
	const scale = Math.max(1, Math.min(3, Math.sqrt(SHADE_PIXEL_BUDGET / (across * down))));
	const width = Math.round(across * scale);
	const height = Math.round(down * scale);
	const canvas = createCanvas(width, height);
	if (!canvas) return undefined;
	const context = canvas.getContext('2d');
	if (!context) return undefined;

	const { minX, minY, maxX, maxY } = drawnExtent(relief.extent);
	const topMercator = mercatorY(maxY);
	const bottomMercator = mercatorY(minY);
	const image = context.createImageData(width, height);
	const paint = shadePainter(relief, strength);
	for (let row = 0; row < height; row++) {
		const t = (row + 0.5) / height;
		const lat = inverseMercatorY(topMercator + (bottomMercator - topMercator) * t);
		for (let col = 0; col < width; col++) {
			const lon = minX + ((col + 0.5) / width) * (maxX - minX);
			paint(lon, lat, image.data, (row * width + col) * 4);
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

/** The ground at a place: its height and its rise, in metres for every degree east and north. */
type Ground = (lon: number, lat: number) => readonly [height: number, east: number, north: number];

function groundOf(relief: ScalarField): Ground {
	const { grid } = relief;
	if (grid instanceof CubeSphereGrid) return groundOnSphere(relief, grid);
	const { columnDegrees: stepX, cellHeight: stepY } = asLonLat(grid);
	const read = (lon: number, lat: number) => relief.sample(lon, lat);
	const ground: [number, number, number] = [0, 0, 0];
	return (lon, lat) => {
		ground[0] = read(lon, lat);
		// Nothing is shaded at sea: its slope is left as it was.
		if (ground[0] <= 0) return ground;
		ground[1] = (read(lon + stepX, lat) - read(lon - stepX, lat)) / (2 * stepX);
		ground[2] = (read(lon, lat + stepY) - read(lon, lat - stepY)) / (2 * stepX);
		return ground;
	};
}

/**
 * The same on a planet's own grid, a cell away on the ground on every side:
 * read by direction, as working each place out from its longitude and
 * latitude would take most of the time.
 */
function groundOnSphere({ data }: ScalarField, grid: CubeSphereGrid): Ground {
	const at = newLocated();
	const read = (x: number, y: number, z: number) =>
		readBetween(data, grid.locateDirection(x, y, z, at));
	const { cellSize } = grid;
	const cosStep = Math.cos(cellSize * RADIANS);
	const sinStep = Math.sin(cellSize * RADIANS);
	let row = NaN;
	let across = 0;
	let up = 0;
	const ground: [number, number, number] = [0, 0, 0];
	return (lon, lat) => {
		if (lat !== row) {
			row = lat;
			across = Math.cos(lat * RADIANS);
			up = Math.sin(lat * RADIANS);
		}
		const east = Math.sin(lon * RADIANS);
		const front = Math.cos(lon * RADIANS);
		const x = across * front;
		const y = across * east;
		ground[0] = read(x, y, up);
		if (ground[0] <= 0) return ground;
		// A step along each way over the ground: towards the east, then the north.
		const [cx, cy, cz] = [x * cosStep, y * cosStep, up * cosStep];
		const [ex, ey] = [-east * sinStep, front * sinStep];
		const [nx, ny, nz] = [-up * front * sinStep, -up * east * sinStep, across * sinStep];
		ground[1] = (read(cx + ex, cy + ey, cz) - read(cx - ex, cy - ey, cz)) / (2 * cellSize);
		ground[2] =
			(read(cx + nx, cy + ny, cz + nz) - read(cx - nx, cy - ny, cz - nz)) / (2 * cellSize);
		return ground;
	};
}

/**
 * Lambert shading of a slope, given as metres of rise per degree east and per
 * degree north, light from the north-west: the field images' shading (the
 * relief map has its own, `shadeRelief`). A multiplier around 1, below 1 on
 * slopes facing away from the light.
 */
export function shadeFromGradient(dzdx: number, dzdy: number, strength: number): number {
	// Vertical exaggeration: elevation is in metres, the ground in degrees.
	const nx = -dzdx * strength * 1e-3;
	const ny = -dzdy * strength * 1e-3;
	const length = Math.hypot(nx, ny, 1);
	// Light direction: north-west, 45 degrees above the horizon.
	const shade = (nx * -0.5 + ny * 0.5 + 0.707) / length;
	return Math.min(1.25, Math.max(0.45, 0.55 + 0.65 * shade));
}

/** Metres along a degree of the sphere the surface noise uses (radius 6371 km). */
export const METRES_PER_DEGREE = 111_195;

/** The lights of the relief map: azimuth clockwise from north and weight, all 45 degrees up. */
export const RELIEF_LIGHTS = [
	[315, 0.45],
	[270, 0.2],
	[0, 0.2],
	[225, 0.15]
].map(([azimuth, weight]) => {
	const a = (azimuth! * Math.PI) / 180;
	return {
		azimuth: azimuth!,
		x: Math.sin(a) * Math.SQRT1_2,
		y: Math.cos(a) * Math.SQRT1_2,
		z: Math.SQRT1_2,
		weight: weight!
	};
});

/** The exaggerated slope the relief shading tends to, however steep the ground. */
const STEEPEST_SHADED = 1.5;

/**
 * How many times the relief map stretches heights at a zoom of its 256-pixel
 * tiles: less the closer one looks, and never more than 20 times - up close
 * mountains have real slopes to show.
 */
export function reliefExaggeration(zoom: number): number {
	return Math.min(20, Math.max(2.5, 3 * 2 ** ((11 - zoom) / 3)));
}

/**
 * How many times 3D relief stretches heights at a map zoom: 10 times from
 * afar (to about zoom 6), where true heights would look flat, halving every
 * 1.8 zoom levels down to true scale at zoom 12 - smoothly, about 10% per
 * quarter of a zoom level, so zooming never makes the ground jump.
 */
export function terrainExaggeration(zoom: number): number {
	return Math.min(10, Math.max(1, 2 ** ((12 - zoom) / 1.8)));
}

/**
 * The relief map's shading multiplier for a slope, given in metres of rise per
 * metre east and north, at a zoom of its tiles.
 *
 * Shaded as a cartographer would: heights exaggerated less the closer one
 * looks and steep slopes compressed, light from four weighted directions
 * around the north-west so slopes facing away stay readable, and steep ground
 * darkened a little. Flat ground is exactly 1, keeping its elevation colour.
 */
export function shadeRelief(dzdx: number, dzdy: number, zoom: number): number {
	if (dzdx === 0 && dzdy === 0) return 1;
	const exaggeration = reliefExaggeration(zoom);
	let nx = -dzdx * exaggeration;
	let ny = -dzdy * exaggeration;
	// Exaggerated slopes are compressed towards 1.5 (about 56 degrees): steeper
	// than the light, sunlit faces would dull and every shaded face would sink
	// to the same dark, losing the mountains' detail.
	const compress = 1 / (1 + Math.hypot(nx, ny) / STEEPEST_SHADED);
	nx *= compress;
	ny *= compress;
	const length = Math.hypot(nx, ny, 1);
	let lit = 0;
	for (const light of RELIEF_LIGHTS) {
		lit += light.weight * Math.max(0, (nx * light.x + ny * light.y + light.z) / length);
	}
	const steepness = Math.sin(Math.atan(Math.hypot(nx, ny)));
	const shade = (1 + 1.1 * (lit - Math.SQRT1_2)) * (1 - 0.22 * steepness);
	return Math.min(1.2, Math.max(0.35, shade));
}

function createCanvas(width: number, height: number): HTMLCanvasElement | undefined {
	if (typeof document === 'undefined') return undefined;
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return canvas;
}

/** Elevation, with the ramp this renderer was originally written for. */
export function renderElevationImage(
	field: ScalarField,
	options: FieldImageOptions = {}
): FieldImage | undefined {
	return renderFieldImage(field, rampColorizer(ELEVATION_RAMP), options);
}
