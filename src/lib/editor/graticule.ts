/** How far the globe's north pole leans towards the viewer, in degrees. */
const TILT = 20;
/** Degrees between meridians, and between parallels. */
const SPACING = 15;
/** Degrees between the points a line is drawn through. */
const STEP = 5;

const RAD = Math.PI / 180;

/**
 * The meridians and parallels on the near side of a globe seen from far away,
 * turned by `turn` degrees, as an SVG path centred on the origin.
 */
export function graticulePath(turn: number, radius: number): string {
	const sinTilt = Math.sin(TILT * RAD);
	const cosTilt = Math.cos(TILT * RAD);
	let path = '';
	let drawing = false;
	const to = (lon: number, lat: number): void => {
		const l = (lon + turn) * RAD;
		const p = lat * RAD;
		const x = Math.cos(p) * Math.sin(l);
		const depth = Math.cos(p) * Math.cos(l);
		const y = Math.sin(p) * cosTilt - depth * sinTilt;
		const near = Math.sin(p) * sinTilt + depth * cosTilt;
		if (near < 0) {
			drawing = false;
			return;
		}
		path += `${drawing ? 'L' : 'M'}${(x * radius).toFixed(2)} ${(-y * radius).toFixed(2)}`;
		drawing = true;
	};
	for (let lon = 0; lon < 360; lon += SPACING) {
		drawing = false;
		// Short of the poles, where every meridian would crowd together.
		for (let lat = -75; lat <= 75; lat += STEP) to(lon, lat);
	}
	for (let lat = -75; lat <= 75; lat += SPACING) {
		drawing = false;
		for (let lon = 0; lon <= 360; lon += STEP) to(lon, lat);
	}
	return path;
}
