# Tasks

Groups follow the phases in design.md's migration plan, with group n + 1 for phase n. After each group, `npm test`, `npm run check` and `npm run lint` pass, and with the planet-grid switch off `npm run hashes` matches the baseline of task 1.2 for all three presets.

## 1. Baseline (phase 0)

- [ ] 1.1 Record "before" screenshots of a planet from seed `bench-1`. Save them under `docs/spherical-grid/before/`:
  - the flat map at zoom 1 (relief, biomes, regions);
  - the globe looking down on each pole;
  - the antimeridian at 60° N, zoom 4;
  - 75° N at zoom 5 (coast, rivers, region borders).

  Verify that the files exist and show the unmapped caps on the globe.

- [ ] 1.2 Record the baseline: `npm run hashes` for the three presets, and `npm run bench` with the inline planet time (about 7.7 s expected) and the threaded time. Save the numbers in `docs/spherical-grid/baseline.md`. Also record the e2e tile medians from `tests/e2e/terrain3d.spec.ts`. Verify that the file lists every stage's hash, its time and the three tile medians.
- [ ] 1.3 Spike the polar-cap layer on a scratch route: a MapLibre custom layer drawing a coloured cap from 85.05° to 90° on the globe, with terrain and fog on. Record in `docs/spherical-grid/baseline.md` what MapLibre 6.17 draws above 85.05° without it, and whether the layer sits seamlessly under the tiles. Verify by a screenshot of each pole with and without the layer, and choose the custom layer or the flat-colour fallback (design §9) accordingly.

## 2. The field container (phase 1)

- [ ] 2.1 Add `fields/grid.ts` with the `FieldGrid` interface (design §2) and `LonLatGrid`, built from today's `gridGeometry` and `fieldDimensions`, which become thin wrappers over it. Verify with unit tests that `LonLatGrid` gives the same cell widths, step lengths, D8 neighbours (with wrap) and cell centres as `gridGeometry`, `stepLength` and `wrapColumn` on a region and a planet.
- [ ] 2.2 Give `ScalarField` a `grid`, defaulting to a `LonLatGrid` from `width`, `height` and `extent`. Route `sample` and `sampleNormalized` through `grid.locate`, and make `sample` wrap in longitude on a planet. Verify with unit tests that sampling inside the extent is unchanged on a region, and that a planet's field sampled at longitudes 179.99 and -179.99 interpolates between its first and last columns.
- [ ] 2.3 Save and load the field's grid in `serializer.ts` as an optional `grid` in the `info` of the field's chunk, absent for lon/lat, and under the same key in the version 1 JSON codec. Reject an unknown grid kind, or a size that does not match the grid, with an explicit error. Verify the world-model scenario "A field on an unknown grid", and with unit tests that `world-v1-region.world.json` loads unchanged, that a `.world` round trip keeps `grid` and every artifact hash, and that a lon/lat world's file is the same bytes as before, the export time aside.
- [ ] 2.4 Move the raster kernels onto the grid interface: `distanceField.ts`, `vector/smooth.ts`, `skeleton/blur.ts`, `resample.ts`, `regionRaster.ts` and the row bands in `parallel/rows.ts`, which are cut at face boundaries for a stacked grid. Keep the lon/lat arithmetic in the same order. Verify that `npm run hashes` matches the baseline for all three presets, inline and with `--threads`.
- [ ] 2.5 Move the stages and kernels that read `width`, `height`, `cellWidth` or `wrapX` onto the grid interface, with the lon/lat grid only:
  - `landMask`, `tectonics`, `intraplate`, `height` (`computeHeight`, `landTerrain`);
  - `flow` (`computeFlow`), `water` (`computeWater`), `rivers`;
  - `climate` (`computeClimate`), `biomes`, `biomeMap`, `coastline`, `relief`;
  - the skeleton (`points`, `domain`, `fields`, `burn`, `graph`, `extract`, `evaluate`).

  Verify that `npm run hashes` matches the baseline for all three presets.

## 3. The cube-sphere grid and the switch (phase 2)

- [ ] 3.1 Implement `CubeSphereGrid` in `fields/cubeSphere.ts`:
  - the equiangular face geometry, with faces stacked as `width = N` and `height = 6N`;
  - cell centres as unit vectors and lon/lat;
  - areas and step lengths in km;
  - the D8 neighbour table across edges, with −1 for the missing diagonal at the 8 corners;
  - `locate` with bilinear weights;
  - `latitude`.

  Verify with unit tests that:
  - 6N² cells cover the sphere with areas summing to 4πR² within 1e-6;
  - the largest cell holds at most 1.42 times the smallest;
  - every orthogonal neighbour relation is symmetric, across edges too;
  - exactly 24 cells have 7 neighbours;
  - `locate(centre(i))` returns i for every cell.

- [ ] 3.2 Implement `padFace(field, f, h)` with halos read from the neighbouring faces (design §3). Verify with unit tests that padding a field equal to a smooth function of position (the z coordinate) reproduces that function in the halo to within 1e-3 of its range, including at the corners, for h up to 30.
- [ ] 3.3 Add `fields/adapters.ts`: `toLonLat` and `toCube`, bilinear for continuous fields and nearest for categories. Verify with unit tests that a field converted to cube and back differs from the original by at most 1% of its range below 80° of latitude.
- [ ] 3.4 Add the switch `setPlanetGrid('lonlat' | 'cube')`, with `--grid` in `scripts/bench.ts`, `scripts/hashes.ts` and `scripts/profile.ts`, and `?grid=cube` in the editor. With it on, a new planet's extent is ±90°, and every stage still on lon/lat gets its inputs through the adapters. Verify that with the switch on, a planet generates end to end in the editor with no error, and that with it off the hashes match the baseline.
- [ ] 3.5 Draw any field through `field.sample` in `rendering/fieldImage.ts`, so cube-sphere fields render at far zoom. Verify in the browser preview, with `?grid=cube`, that the relief map of a planet appears with no seam at the face edges at zoom 1.
- [ ] 3.6 Add a CI job, or a second `npm test` pass in `package.json`, running the unit tests with the switch on. Verify that both passes run and pass.

## 4. Noise, control points and the land mask (phase 3)

- [ ] 4.1 Add `rawAt`, `fbmAt` and `ridgedAt` to `SurfaceNoise`, taking a unit vector. Verify with unit tests that `fbmAt(v)` equals `fbm(lon, lat)` at the same point to 1e-6.
- [ ] 4.2 Add the "Latitude limit" parameter to the control points stage (design §11), default 90, with its place in `paramLayout.ts` and its section in the wiki. On a planet, spread control points up to it and generated hotspots over ±90°, with no margin at 90. Verify the `regions` scenarios "A planet's points reach the poles", "The count asked for", "No large gaps" and "Even over the sphere" on seeds `bench-1` to `bench-3`, that no two points are closer than the spacing within 5° of a pole, and that a limit of 85 on a ±90° extent gives the points of a ±85° extent exactly, with both samplers.
- [ ] 4.3 Port `landMask` (`landMaskRows`, `createContinentSampler`, `warpedSourceRows` with offsets in km east and north) and `land.ts` to the cube-sphere. Verify the "A polar continent" and "No seam between faces" scenarios of `land-and-sea` with the switch on, and the hashes with it off.

## 5. The spherical Voronoi (phase 4)

- [ ] 5.1 Implement `geometry/sphericalVoronoi.ts` (design §4): stereographic Delaunay through `d3-delaunay` closed to the removed site, circumcentre vertices, neighbours, and spherical cell centroids. Verify with unit tests on 10, 1,000 and 4,000 random sites that every triangle's circumcircle is empty of other sites, that cells cover the sphere once (areas summing to 4π within 1e-9), and that a site at each pole gives a cell containing it.
- [ ] 5.2 Use it in `steps/regions.ts` on a planet: Lloyd relaxation on the sphere, borders curved in a gnomonic plane about each border's midpoint, rings with continuous longitudes and pole closure, `area` and `surfaceArea`. Verify the `regions` scenarios: "Borders on the great-circle bisector", "The poles belong to a region", "Cells at high latitude are not stretched", and "Neighbours share their border exactly" and "No crossings at full settings" on a planet.
- [ ] 5.3 Rasterise regions onto the cube-sphere in `regionRaster.ts` by gnomonic scanlines per face. Verify with a unit test that every cell's owner is the region whose polygon contains its centre, with at most 0.1% disagreement, all of it on borders, and that no cell is −1 on a planet.

## 6. Tectonics, the skeleton and height (phase 5)

- [ ] 6.1 Port `tectonics` (the three blurs on padded faces, `chamferNearest` with repeated rounds) and `intraplate` to the cube-sphere. Verify the "A belt over the pole" and "Belt width on the ground" scenarios of `plate-tectonics`.
- [ ] 6.2 Port `hotspots` and `plates` where they read fields or the extent. Verify that a planet's hotspot tracks and plate ids are unchanged between the switch off and on for seed `bench-1`, apart from generated hotspots above 85°.
- [ ] 6.3 Port the skeleton's point lattice to one lattice per face with stacked ids, and `domain.ts`, `fields.ts` (`strikeField` on padded faces, turned to east and north), `graph.ts`, `extract.ts` and `burn.ts` (stepping along valleys by half a cell). Verify the "Spacing does not shrink near the poles" scenario, and that the existing `reliefSkeleton.test.ts` invariants hold on a planet with the switch on.
- [ ] 6.4 Port `skeleton/evaluate.ts` to unit-vector buckets and chord distances on a planet, keeping the degree path for bounded worlds. Verify the "A valley across a face edge" scenario, `skeletonEvaluate.test.ts` on a planet, and the hashes with the switch off.
- [ ] 6.5 Port `computeHeight` and `prepareTerrainGrid` to iterate either grid, with noise from the cell's direction. Verify that `planet.test.ts` "keeps the height field continuous across the antimeridian" passes on the cube-sphere, and add a test that the height is continuous across every face edge.

## 7. Flow, lakes and rivers (phase 6)

- [ ] 7.1 Port `computeFlow` (`priorityFlood`, `steepestDescent`, `followRoute`, `accumulate`) to the neighbour table, seeding only sea cells on a planet, or the lowest cell when there is none. Verify the hydrology scenarios "Water always drains", "Water crosses the pole" and "Water crosses a face edge" on a synthetic planet with land over a pole, and "Water follows the valleys" on `bench-1`.
- [ ] 7.2 Port `computeWater` and the lake ids. Verify that the existing `water.test.ts` and `hydrology.test.ts` scenarios pass with the switch on, and that lake ids follow `lk_r<row>c<col>` over the stacked rows.
- [ ] 7.3 Port `rivers.ts`: cell centres to lon/lat, splitting and joining reaches at a pole, and catchment by mean cell area. Verify the `rivers` scenarios "A river over a face edge" and "No mouth at the edge of a planet", and that `planet.test.ts` "still produces a valid river DAG" and "keeps river geometry continuous" pass on the cube-sphere.

## 8. Climate and biomes (phase 7)

- [ ] 8.1 Run the climate on an auxiliary lon/lat raster on a planet (design §7): 4N × 2N over ±90°, with along-row averaging within 2° of a pole, and results read back onto the cube-sphere. Verify the `climate` scenarios "The poles have a climate" and "No seam between faces", and that `climate.test.ts` passes with the switch on.
- [ ] 8.2 Port `biomes` to the cube-sphere. Verify the `biomes` scenarios "Ice at the poles" and "A polar region has a biome".

## 9. Vector tracing, detail and tiles (phase 8)

- [ ] 9.1 Implement `vector/meshContour.ts` (design §8): the cell-centre triangle mesh with edge quads and corner triangles, marching triangles, ring assembly on the sphere and pole closure. Verify with unit tests on a field equal to latitude (rings round each pole) and on a field equal to the z coordinate of a tilted axis (a circle across a face corner) that the rings are closed, do not cross, and have the expected surface area within 0.5%.
- [ ] 9.2 Use it for the coastline, relief bands and biome shapes in `coastline.ts`, `relief.ts` and `biomeMap.ts`, and in `rendering/contours.ts`, on a planet. Verify the `vector-map` scenarios "Land and water tile the planet", "A polar landmass" and "No seam at a face edge".
- [ ] 9.3 Give `DetailField` its grid, and port `sampleBicubic`, `sampleBSplines`, `detail.ts`, `valleys.ts` and `snapshot.ts` to padded faces (halo 2). Verify the `zoom-detail` scenarios "No seam at a face edge" and "Level 0 at the poles", and that `zoomDetail.test.ts` and `tiles.test.ts` pass with the switch on.
- [ ] 9.4 Locate tile lattice points once per tile on a 17 × 17 sub-lattice, exact near face edges, shared by every field read. Verify that the e2e tile budget test (`terrain3d.spec.ts`) keeps the relief and DEM medians at most 300 ms and the vector median at most 120 ms with the switch on, and within 5% of the baseline of task 1.2.
- [ ] 9.5 Add the polar-cap layer, `rendering/polarCaps.ts`, in the form chosen in task 1.3, for the globe only, in the relief and other field maps. Verify the `map-view` scenarios "The poles on the globe" and "The flat map stops at the Mercator limit" with an e2e test that turns the globe to each pole and compares the cap with the ring below 85°.

## 10. Make the cube-sphere the default (phase 9)

- [ ] 10.1 Implement the saved-planet upgrade in `migrate.ts` (design §11), for `.world` files, recipes and version 1 JSON alike:
  - detect a planet whose extent stops short of ±90;
  - set its "Latitude limit" to the latitude it stopped at, and widen its extent to ±90;
  - keep the control points artifact, and mark everything from `regions` onwards missing;
  - count the edits that no longer apply after the regeneration, and show the notice in the editor.

  Verify the world-model scenarios "A planet saved on the longitude-latitude grid" and "An older planet's recipe", and the `regions` scenario "A planet saved before it reached the poles", in `worldFilePlanet.test.ts`. Save the fixture before this change as a recipe (about 4 kB), with the control points it had; the whole file is made from it on the lon/lat grid while the switch exists.

- [ ] 10.2 Flip `setPlanetGrid` to `cube` by default, and set `GLOBE_EXTENT` to ±90. Verify that `npm test` and `npm run test:e2e` pass, and that `npm run hashes` matches the baseline for the region and continent presets.
- [ ] 10.3 Run `npm run bench`. Verify that the region and continent times are within 5% of the baseline, and that the planet is at most 7.7 s × 1.05 inline and no slower than its baseline threaded time. Record the per-stage times in `docs/spherical-grid/baseline.md` beside the baseline.
- [ ] 10.4 Record "after" screenshots matching task 1.1 under `docs/spherical-grid/after/`: the flat map, both poles on the globe, the antimeridian at 60° N, and 75° N. Verify that the poles show land, sea and relief instead of a flat cap, and that no seam or comb shows at the antimeridian or the face edges.

## 11. Remove the switch and document (phase 10)

- [ ] 11.1 Remove `setPlanetGrid`, the `--grid` options and the adapters' uses outside the climate's auxiliary raster, and drop the planet's lon/lat paths that are no longer reached. Verify that `npm test`, `npm run check` and `npm run lint` pass, and that `npm run hashes` still matches the baseline for the region and continent presets.
- [ ] 11.2 Update `README.md`:
  - "Regions and planets": planets on the cube-sphere and the spherical Voronoi, with bounded worlds unchanged;
  - "What a planet still approximates": what remains, namely the flat map stopping at 85.05°, the climate's zonal kernel on an auxiliary lon/lat raster, the corners of the cube, and accumulation in cells;
  - "World files": what happens to a planet saved before the cube-sphere, whole or as a recipe;
  - the "Layout" list, for the new modules;
  - "Known simplifications" where it mentions the poles.

  Verify that the README no longer says that nothing is modelled above 85°, or that flow treats the poles as a boundary.

- [ ] 11.3 Run `openspec validate spherical-grid --strict`. Verify that it reports the change as valid.
