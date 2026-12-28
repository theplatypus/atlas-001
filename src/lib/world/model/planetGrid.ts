import type { WorldExtent } from './types.js';
import { spansGlobe } from './types.js';

/** A whole planet, poles included. */
export const GLOBE_EXTENT: WorldExtent = { minX: -180, minY: -90, maxX: 180, maxY: 90 };

/**
 * Square degrees a planet counts as where things are spread by them: what its
 * flat map held when it stopped at 85 degrees of latitude.
 */
export const PLANET_AREA = 360 * 170;

/** Whether a world lies on the cube-sphere: a planet that reaches its poles. */
export function onCubeSphere(extent: WorldExtent): boolean {
	return spansGlobe(extent) && extent.minY <= -90 && extent.maxY >= 90;
}
