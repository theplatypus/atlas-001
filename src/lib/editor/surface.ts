import type * as maplibregl from 'maplibre-gl';

/** The part of MapLibre's camera transform the surface test needs. */
interface SurfaceTest {
	isPointOnMapSurface(point: maplibregl.Point, terrain?: unknown): boolean;
}

/**
 * Whether a point on the map's canvas shows the map's surface, raised
 * terrain included, rather than sky above the horizon of a tilted map or
 * space around a globe: a click there means nothing on the map.
 *
 * MapLibre's own handlers ask the camera's transform, which the map holds
 * but does not type publicly; if a future version moves it, every point
 * counts as surface, as before 3D relief - and the sky e2e test says so.
 */
export function onMapSurface(map: maplibregl.Map, point: maplibregl.Point): boolean {
	const transform = (map as unknown as { _camera?: { transform?: Partial<SurfaceTest> } })._camera
		?.transform;
	if (typeof transform?.isPointOnMapSurface !== 'function') return true;
	return transform.isPointOnMapSurface(point, map.terrain ?? undefined);
}
