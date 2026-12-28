import type { WorldDetail } from '$world/detail/index.js';
import { METRES_PER_DEGREE } from '../fieldImage.js';
import { paintGround } from '../tiles/reliefTile.js';
import { CAP_REACH, capBounds, capSlope, fromCapPlane } from './capPlane.js';
import type { Pole } from './capPlane.js';

/** The ground of a pole's cap, on its plane: `size` by `size` points. */
export interface CapGround {
	size: number;
	/** The relief map's colours, as RGBA rows. */
	pixels: Uint8ClampedArray;
	/** Heights in metres as 3D relief raises them, water lying flat. */
	heights: Float32Array;
}

/**
 * Elevation over a pole's cap at a level of detail, coloured and shaded as
 * the relief tiles beside it are, at the zoom `z` of those tiles.
 */
export function buildCapGround(
	detail: WorldDetail,
	pole: Pole,
	size: number,
	level: number,
	z: number,
	shade: boolean
): CapGround {
	const area = detail.within(capBounds(pole));
	// A point more on every side, for the slopes.
	const w = size + 2;
	const place = (i: number, j: number) => fromCapPlane(pole, (i - 0.5) / size, (j - 0.5) / size);
	const elevation = new Float32Array(w * w);
	const heights = new Float32Array(size * size);
	for (let j = 0; j < w; j++) {
		for (let i = 0; i < w; i++) {
			const [lon, lat] = place(i, j);
			elevation[j * w + i] = area.elevation(lon, lat, level);
		}
	}
	const pixels = new Uint8ClampedArray(4 * size * size);
	const across = ((4 * CAP_REACH) / size) * METRES_PER_DEGREE;
	for (let j = 1; j <= size; j++) {
		for (let i = 1; i <= size; i++) {
			const k = j * w + i;
			const at = (j - 1) * size + i - 1;
			const [lon, lat] = place(i, j);
			const e = elevation[k]!;
			const lake = detail.nearLake(lon, lat) ? detail.lakeAt(lon, lat, level) : undefined;
			heights[at] = lake ? lake.level : Math.max(0, e);
			const [east, north] =
				e > 0
					? capSlope(
							pole,
							(i - 0.5) / size,
							(j - 0.5) / size,
							(elevation[k + 1]! - elevation[k - 1]!) / across,
							(elevation[k + w]! - elevation[k - w]!) / across
						)
					: [0, 0];
			paintGround(detail, lon, lat, e, east, north, shade && !lake, z, pixels, 4 * at);
		}
	}
	return { size, pixels, heights };
}
