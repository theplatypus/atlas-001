# Tasks

## 1. Detail model foundations

- [x] 1.1 Create `src/lib/world/detail/` with `snapshotForDetail(world)` (seed, extent, relevant parameters, height and land-potential fields as typed arrays, region rings with their shared-run pair keys) and `createWorldDetail(snapshot)`; verify a unit test that a snapshot survives `structuredClone` and that `src/lib/world/detail` imports neither `maplibre-gl` nor `svelte`
- [x] 1.2 Add a Catmull-Rom bicubic sampler for `ScalarField`-shaped data; verify unit tests that it returns the stored value at every cell centre and is continuous between cells
- [x] 1.3 Implement `levelForZoom(zoom)` from cell size in pixels (level 0 up to 8 px per cell, +1 per zoom level, capped at zoom 18); verify unit tests for a region and a planet world and the cap between zoom 18 and 20
- [x] 1.4 Move the shared-run extraction from `tectonics.ts` into a module the detail model and tectonics both use; verify the existing tectonics and plates tests still pass

## 2. Detailed land, elevation and borders

- [x] 2.1 Implement `potential(x, y, level)`: bicubic land potential plus further octaves of the coast detail noise rebuilt from the seed; verify unit tests that at level 0 every cell centre matches the stored land mask, and that the coast traced at levels 4 and 8 lies within one stored cell of the stored coast and is longer than at level 0
- [x] 2.2 Implement `elevation(x, y, level)`: bicubic elevation plus bounded fine relief, sign-locked to `potential` at the same level; verify unit tests that land samples are at least 1 m and sea samples below 0 at several levels, that level 0 equals stored elevation at cell centres, and that the added relief on a plain is much smaller than on a range
- [x] 2.3 Implement `borderRun(pairKey, level)` and `regionRing(regionId, level)`: arc-length resampling with tapered, halving wiggles keyed by the pair; verify unit tests that neighbours' detailed shared runs are identical at level 6, that level 0 returns the stored border, and that no ring has crossing segments at the deepest level with border noise 1 and curvature 0.9
- [x] 2.4 Implement `regionAt(x, y, level)` testing the detailed rings of the stored candidate and its neighbours; verify a unit test that a point inside a detailed bulge past the stored border resolves to the bulging region
- [x] 2.5 Verify determinism: a unit test that `potential` and `elevation` give identical values from two independently built details of the same world, and that exporting a world after evaluating detail produces an identical document

## 3. Tile worker and protocol

- [x] 3.1 Add `@maplibre/geojson-vt` and `@maplibre/vt-pbf` (MapLibre's maintained, typed forks, already in the tree through `maplibre-gl`) as dependencies; verify `npm install` and `npm run check` succeed
- [x] 3.2 Create the tile worker holding the current snapshot, with a vector tile builder: coast polygons and shore lines from `potential`, contour lines from `elevation` at the chosen interval, region fills and borders from detailed rings, sampled on a zoom-aligned lattice with a one-cell margin and encoded to MVT; verify a unit test (builder run inline) that a coast line crossing the edge between two adjacent tiles has identical points at the edge
- [x] 3.3 Add the relief tile builder: detailed elevation coloured with `ELEVATION_RAMP` and Lambert-shaded from a one-pixel margin on the zoom lattice, transparent outside a bounded world; verify unit tests that a tile shifted by half a tile reproduces the halves of its two neighbours exactly (no seams), that colours follow the ramp, and that pixels outside the world are transparent
- [x] 3.4 Register the `wb` protocol in the editor, routing `wb://vector/...` and `wb://relief/...` to the worker, with the world version in tile URLs and an LRU cache in the worker; verify an e2e test that tiles are requested and served when zooming in, and that moving a control point while zoomed in yields tiles for the new version

## 4. Map integration

- [x] 4.1 Add the `wb` vector source and close-zoom layers for coast, contours, region fills and borders, split from today's layers at the world's detail threshold; verify an e2e test that at close zoom the shore has many more vertices per kilometre than at the threshold, and that far zoom renders as before (existing vector tests pass)
- [x] 4.2 Draw the relief map from a `raster` source of relief tiles bounded to the world, with "Shade the relief" as a tile URL parameter, replacing the relief image and vector relief bands on screen; verify e2e tests that the relief map uses the relief tiles at far and close zoom, that unchecking the shading re-asks for unshaded tiles, and that other field maps keep the image source; update the e2e tests that checked the former relief rendering
- [x] 4.3 Pass the current level to `describePlace` (land/sea, elevation, region from the detail model) and refresh the pin on `zoomend`; verify an e2e test that a pin dropped where the detailed coast is sea but the stored world is land reports sea at close zoom and land after zooming out
- [x] 4.4 Select regions with `regionAt` at the current level; verify an e2e test that a click inside a detailed border bulge selects the bulging region

## 5. Wrap-up

- [x] 5.1 Measure tile time and worker memory on a planet; verify a vector and a relief tile at zoom 14 each build in under 50 ms in the worker, and record the measured LRU memory in the change's design
- [x] 5.4 Upgrade `maplibre-gl` to version 6 (clears the security advisory on 5.x); verify `npm run check` and the full unit and e2e suites pass
- [x] 5.2 Update the README (vector map and editor sections) for close-zoom detail; verify it matches the specs
- [x] 5.3 Run the full unit and e2e suites and `openspec validate add-zoom-detail --strict`; all pass
