import type { HillshadeLayerSpecification } from 'maplibre-gl';
import { RELIEF_LIGHTS, reliefExaggeration } from './fieldImage.js';

/**
 * The 3D relief's light: MapLibre's hillshade over the elevation tiles, lit
 * by the relief map's own four lights, but standing where the viewer does -
 * main light at the screen's top-left - however the map is turned.
 */

/** MapLibre leaves flat ground uncoloured only under lights this high: their sine is a half. */
const LIGHT_ALTITUDE = 30;
/** Opacity of the darkest shadow and the brightest highlight. */
const SHADOW = 0.55;
const HIGHLIGHT = 0.24;
const SHADOW_COLOUR = [14, 18, 34] as const;
const HIGHLIGHT_COLOUR = [255, 250, 235] as const;
/** Elevation tiles are 256 pixels across, so one zoom level closer than the map's. */
const FIRST_TILE_ZOOM = 2;
/** From this tile zoom on, MapLibre adds no exaggeration of its own. */
const LAST_TILE_ZOOM = 15;

/** The lights' directions, clockwise from the map's north, for a map turned to `bearing`. */
export function viewLightDirections(bearing: number): number[] {
	return RELIEF_LIGHTS.map(({ azimuth }) => (((azimuth + bearing) % 360) + 360) % 360);
}

/**
 * MapLibre exaggerates slopes by the tile's zoom before shading them; this is
 * what is left to apply to reach the relief map's exaggeration at that zoom.
 */
function exaggerationLeft(tileZoom: number): number {
	return Math.min(1, reliefExaggeration(tileZoom) / exaggerationOf(tileZoom));
}

/** How many times MapLibre itself exaggerates slopes at a tile's zoom. */
function exaggerationOf(tileZoom: number): number {
	const perLevel = tileZoom < 2 ? 0.4 : tileZoom < 4.5 ? 0.35 : 0.3;
	return 2 * 2 ** (perLevel * (LAST_TILE_ZOOM - tileZoom));
}

/** What the light layer's paint comes to, for the caps, which MapLibre does not light. */
export interface ViewLight {
	/** Times slopes are exaggerated. */
	steepness: number;
	/** Radians: the lights' height, and their directions clockwise from north. */
	altitude: number;
	azimuths: Float32Array;
	/** Each light's colours: red, green, blue and opacity, multiplied by it. */
	shadows: Float32Array;
	highlights: Float32Array;
}

/** The light on a map at a zoom, turned to `bearing`. */
export function viewLight(zoom: number, bearing: number): ViewLight {
	const tileZoom = Math.min(LAST_TILE_ZOOM, Math.max(FIRST_TILE_ZOOM, Math.round(zoom) + 1));
	const radians = (degrees: number) => (degrees * Math.PI) / 180;
	const colours = ([r, g, b]: readonly [number, number, number], strength: number) =>
		Float32Array.from(
			RELIEF_LIGHTS.flatMap(({ weight }) => {
				const opacity = Math.min(1, weight * RELIEF_LIGHTS.length * strength);
				return [(r / 255) * opacity, (g / 255) * opacity, (b / 255) * opacity, opacity];
			})
		);
	return {
		steepness: exaggerationLeft(tileZoom) * exaggerationOf(tileZoom),
		altitude: radians(LIGHT_ALTITUDE),
		azimuths: Float32Array.from(viewLightDirections(bearing), radians),
		shadows: colours(SHADOW_COLOUR, SHADOW),
		highlights: colours(HIGHLIGHT_COLOUR, HIGHLIGHT)
	};
}

/** The hillshade layer's paint for a map turned to `bearing`. */
export function viewLightPaint(bearing: number): NonNullable<HillshadeLayerSpecification['paint']> {
	const stops: number[] = [];
	for (let z = FIRST_TILE_ZOOM; z <= LAST_TILE_ZOOM; z++) stops.push(z - 1, exaggerationLeft(z));
	// MapLibre averages the lights, so each one's opacity carries its weight.
	const share = (weight: number) => weight * RELIEF_LIGHTS.length;
	return {
		'hillshade-method': 'multidirectional',
		// Directions are given on the map and set again as it turns: anchored
		// to the viewport, MapLibre keeps ground it has already drawn lit from
		// the old side after a jump to another bearing.
		'hillshade-illumination-anchor': 'map',
		'hillshade-illumination-direction': viewLightDirections(bearing),
		'hillshade-illumination-altitude': RELIEF_LIGHTS.map(() => LIGHT_ALTITUDE),
		'hillshade-shadow-color': RELIEF_LIGHTS.map(
			({ weight }) => `rgba(${SHADOW_COLOUR.join(', ')}, ${share(weight) * SHADOW})`
		),
		'hillshade-highlight-color': RELIEF_LIGHTS.map(
			({ weight }) => `rgba(${HIGHLIGHT_COLOUR.join(', ')}, ${share(weight) * HIGHLIGHT})`
		),
		'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], ...stops] as never
	};
}
