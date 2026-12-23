import type { ExpressionSpecification } from 'maplibre-gl';

/** Where the main light stands on a map with north up, degrees clockwise from north. */
const MAIN_LIGHT = 315;

/**
 * How contour lines are painted. Plain: brown on land and blue at sea, as on
 * any topographic chart. Illuminated (Tanaka): each stretch lighter the more
 * squarely its slope faces the light, darker the more it turns away, and
 * wider the more it does either - worked out from the `aspect` every stretch
 * carries, so switching style, or turning the map, restyles without tracing
 * anything again.
 *
 * The light stands at the top-left of the screen: north-west on a map with
 * north up, and round by the bearing on one that is turned.
 */
export function contourPaint(
	style: 'plain' | 'illuminated',
	bearing = 0
): {
	'line-color': ExpressionSpecification;
	'line-opacity': ExpressionSpecification;
	'line-width': ExpressionSpecification;
} {
	const expression = (value: unknown) => value as ExpressionSpecification;
	const depth = ['==', ['get', 'kind'], 'depth'];
	const index = ['get', 'index'];
	if (style === 'plain') {
		return {
			'line-color': expression(['case', depth, '#4f86b8', '#5b4a32']),
			'line-opacity': expression(['case', index, 0.7, 0.4]),
			'line-width': expression([
				'interpolate',
				['linear'],
				['zoom'],
				2,
				['case', index, 0.8, 0.4],
				7,
				['case', index, 1.8, 0.9]
			])
		};
	}
	// How squarely the slope faces the light, 1 facing it and -1 turned away,
	// in quarters; 0 on flat ground.
	const towards = ['*', ['-', ['get', 'aspect'], MAIN_LIGHT + bearing], Math.PI / 180];
	const facing = ['case', ['has', 'aspect'], ['/', ['round', ['*', 4, ['cos', towards]]], 4], 0];
	const spread = ['+', 0.5, ['*', 1.2, ['abs', facing]]];
	const tone = (dark: string, plain: string, light: string) => [
		'interpolate',
		['linear'],
		facing,
		-1,
		dark,
		0,
		plain,
		1,
		light
	];
	return {
		'line-color': expression([
			'case',
			depth,
			tone('#1c3a58', '#4f86b8', '#a8c8e6'),
			tone('#2a2118', '#5b4a32', '#fbf6e8')
		]),
		'line-opacity': expression(['case', index, 0.95, 0.8]),
		'line-width': expression([
			'interpolate',
			['linear'],
			['zoom'],
			2,
			['*', ['case', index, 0.8, 0.4], spread],
			7,
			['*', ['case', index, 1.8, 0.9], spread]
		])
	};
}
