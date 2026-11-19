# Tasks

## 1. Lakes in the detail snapshot

- [x] 1.1 Add `lakes: { rings, level, bbox }[]` to `DetailSnapshot` in `src/lib/world/detail/snapshot.ts`, taking each lake node's `level` and every ring of its `lakes/<id>` outline geometry. Verify with a unit test that a generated world's snapshot has one entry per lake, with rings equal to the stored geometry.
- [x] 1.2 Make the tile signature follow the lakes (digest of the lakes graph, in `tileSignature.ts`). Verify with a unit or e2e check that changing a water parameter bumps the tile version, and that changing nothing does not.

## 2. Shared elevation grid and DEM tiles

- [x] 2.1 Split `renderRelief` in `reliefTile.ts` into `reliefElevation(detail, z, x, y)`, which returns the margin grid, and the colouring step reading it. Verify that the existing relief unit tests in `tests/unit/tiles.test.ts` pass unchanged (same bytes).
- [x] 2.2 Add `demTile.ts`:
  - terrarium encoding of a grid's interior;
  - the sea clamped to 0;
  - lakes rasterised by scanline at their level (lakes picked by bbox).

  Verify with unit tests:
  - the round trip is within 1/256 m of `detail.elevation`;
  - sea pixels decode to 0 and land pixels to at least 1 m;
  - every pixel inside a lake outline on a sloping-bed fixture decodes to exactly the lake level;
  - the same lattice point is identical from two neighbouring tiles.

- [x] 2.3 In `tile.worker.ts`:
  - add the `dem` kind and an LRU of 32 elevation grids keyed by `version/z/x/y`, shared by relief and DEM;
  - extend `TileRequest`/`TileResponse`, `TileService.#load` (URL pattern `wb://dem/...`), `demUrl()`, and `timings.kind` to include `'dem'`.

  Verify with a unit test that relief bytes are identical whether the DEM or the relief is built first. Verify with `svelte-check` that there are 0 errors.

## 3. Terrain on the map

- [x] 3.1 In `addRelief` (`MapView.svelte`), add the `terrain-dem` `raster-dem` source:
  - terrarium encoding, `tileSize` 256;
  - the same bounds and `maxzoom` as `relief-tiles`;
  - re-pointed with the relief source on a new version, and rebuilt on a new extent, with the terrain re-applied after a rebuild.

  Verify in e2e that no `dem` timings appear with 3D off.

- [x] 3.2 Add `terrain3d` (false) and `terrainExaggeration` (1.5) to `editorStore`, outside `MapViewSettings`. Verify with a unit or e2e check that `applyView(DEFAULT_VIEW)` and the stage views leave them unchanged.
- [x] 3.3 Add the terrain effect in `MapView.svelte`:
  - `setTerrain` (source plus exaggeration, or `null`);
  - the sky for a tilted flat map, keeping the globe's atmosphere;
  - max pitch 75 or 0, with drag-rotate, touch pitch and rotation, and keyboard rotation enabled or disabled;
  - when the toggle itself changes, the camera eases to 55° if under 10°, or back to pitch 0 and bearing 0, with max pitch 0 set on `moveend`.

  Verify in e2e:
  - on: `getTerrain()` is set, pitch > 0, and `queryTerrainElevation` is higher on a mountain than on a plain;
  - off: pitch 0, bearing 0, and a right-drag does not tilt.

- [x] 3.4 Create the navigation control with `showCompass: true, visualizePitch: true`, and hide its compass with a container class while 3D is off, keeping the ruler just above the zoom buttons. Verify in e2e that the compass button is visible only with 3D on and the ruler button is still above the zoom buttons.
- [x] 3.5 Make the exaggeration change re-call `setTerrain` only. Verify in e2e that going from 1.5 to 3 doubles `queryTerrainElevation` at a mountain point (within 2%) and adds no `dem` builds.

## 4. Layers menu

- [x] 4.1 In the Display section of `MapLayers.svelte`, add a "3D relief" toggle (`data-testid="terrain-3d"`) after Flat map / Globe, and the 1 to 5 by 0.5 exaggeration range with its value (`data-testid="terrain-exaggeration"`), shown only while it is on. Verify in e2e that the control order and visibility match the map-view scenario.

## 5. Interaction on raised ground

- [x] 5.1 Add an on-surface helper (`src/lib/editor/surface.ts`): the camera transform's `isPointOnMapSurface`, every point counting as surface if MapLibre ever moves it. Guard the click, context-menu (pin) and ruler click handlers with it. Verify in e2e that with the map tilted to show sky, a click and a right-click on the sky select nothing and drop no pin.
- [x] 5.2 Verify the map-interaction scenarios in e2e with 3D on and the map tilted:
  - a region on a raised mountainside is selected by a click on it;
  - a pin on a summit reports the summit's elevation (matching `detail.elevation` at the pin's position and level);
  - a control point drag lands where it was released and records one edit;
  - the ruler distance across a valley is the great-circle distance within 1%.

  Fix whatever fails.

## 6. Whole-change checks

- [x] 6.1 E2e: with 3D on, "Generate" keeps 3D on with the new world raised; switching to the temperature map keeps the terrain; a planet on the globe with 3D on shows raised ground. If the globe fails, raise it with the user before narrowing the spec.
- [x] 6.2 Measure the DEM tile build time through `__atlas001TileTimings` at zooms 8 to 14. Verify that the median is at most 50 ms. Otherwise apply the half-resolution fallback from design.md and re-measure.
- [x] 6.3 Update `README.md` (layers menu: 3D relief and exaggeration; known simplifications: lakes flat only in 3D, baked light under rotation). Run `npm run check`, `npm run lint`, the unit tests and the e2e tests, all passing.
- [x] 6.4 Run `openspec validate add-3d-terrain --strict` and verify that it passes.
