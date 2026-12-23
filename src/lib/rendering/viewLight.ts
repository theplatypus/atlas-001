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
	const perLevel = tileZoom < 2 ? 0.4 : tileZoom < 4.5 ? 0.35 : 0.3;
	const already = 2 * 2 ** (perLevel * (LAST_TILE_ZOOM - tileZoom));
	return Math.min(1, reliefExaggeration(tileZoom) / already);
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
			({ weight }) => `rgba(14, 18, 34, ${share(weight) * SHADOW})`
		),
		'hillshade-highlight-color': RELIEF_LIGHTS.map(
			({ weight }) => `rgba(255, 250, 235, ${share(weight) * HIGHLIGHT})`
		),
		'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], ...stops] as never
	};
}
