# Tasks

Starts once `spherical-regions` and `planet-grid-interface` are archived. Group n + 1 is phase n of design.md's migration plan.

After each group, `npm test`, `npm run check` and `npm run lint` pass, and with the planet-grid switch off `npm run hashes` matches the baseline of task 1.1 for all three presets.

## 1. Baseline and the polar layer (phase 0)

- [ ] 1.1 Record under `docs/spherical-grid/`: the hashes of the three presets; `npm run bench` three times, inline and with `--threads`; the tile medians of `terrain3d.spec.ts`; for planets `bench-1` to `bench-3`, the share of land, mean land rainfall, number of rivers and lakes, and lake area; and screenshots of `bench-1` (flat map at zoom 1 in relief, biomes and regions; the globe above each pole; 60° N at the antimeridian, zoom 4; 75° N, zoom 5). Verify that every file exists and that the globe's shots show the streaks above 85°.
- [ ] 1.2 Try the polar layer on a scratch page: a MapLibre custom layer that draws a coloured cap above 85.05° on the globe, with 3D relief and fog on and off, while the map is turned and tilted. Verify by screenshots of both poles that it covers the streaks and meets the tiles without a gap. If it does not, stop and ask which fallback to take (design §10) before starting group 2.

## 2. The cube-sphere and the switch (phase 1)

- [ ] 2.1 Implement `CubeSphereGrid` in `fields/cubeSphere.ts` behind `FieldGrid`: directions, areas, steps, neighbours, `cellAt`, `locate` and its spec (design §1, §2). Verify with unit tests that areas add up to the sphere's within 1e-6, the largest cell is at most 1.42 times the smallest, every side-by-side neighbour is mutual across edges too, exactly 24 cells have 7 neighbours, and `cellAt` of every cell's centre is that cell.
- [ ] 2.2 Implement padded panels with a margin. Verify with unit tests that padding a field equal to a tilted axis's coordinate gives that function in the margin to within 1e-3 of its range, corners included, for margins up to 30 cells.
- [ ] 2.3 Add `fields/adapters.ts` (design §3). Verify with unit tests that a smooth field taken to the cube and back differs by at most 1% of its range below 80° of latitude, and that categories stay whole.
- [ ] 2.4 Save and load fields on the cube-sphere, by the `grid` entry of `planet-grid-interface`. Verify with unit tests that a round trip keeps every value and hash, and that a build without this task refuses the file by name.
- [ ] 2.5 Add the switch, with `--grid` in `bench.ts`, `hashes.ts` and `profile.ts` and `?grid=cube` in the editor, giving stages that have not moved converted fields and a planet ±90°. Verify that a planet generates from end to end with it on, and draws in the editor without errors.
- [ ] 2.6 Run the unit tests a second time with the switch on, in `npm test`. Verify that both runs are reported.

## 3. Shared kernels (phase 2)

- [ ] 3.1 Run the blurs, distance sweeps and gradients over padded faces (design §2). Verify with unit tests that a blurred disc and a distance field are the same shape at a face's centre, across an edge and at a corner, to within half a cell, and that a blur's width on the ground is within 5% at the equator and at 75°.
- [ ] 3.2 Rasterise region polygons per face (design §6). Verify with a unit test that each cell's region is the one whose polygon holds its centre, for all but 0.1% of cells, all of those on borders, and that every cell has a region.
- [ ] 3.3 Route over the cube-sphere: flood, steepest descent, valley-following, accumulation and the diffuse splitter, with areas converted by the sphere's (design §5). Verify the `hydrology` scenarios "Water crosses the pole", "Water crosses a face's edge" and "Diffuse flow keeps the water" on a synthetic planet with land over a pole, and drainage round a corner.
- [ ] 3.4 Add `climateOnSphere` (design §4). Verify the `climate` scenarios "The poles have a climate" and "No seam between faces" on a synthetic planet, and that the water-budget tests of `moistureBudget.test.ts` pass on it.

## 4. From control points to intra-plate relief (phase 3)

- [ ] 4.1 Add the "Latitude limit" setting, with its place in `paramLayout.ts` and its section in the wiki, and spread control points and generated hotspots up to it. Verify the `regions` scenarios "A planet's points reach the poles", "The count asked for", "No large gaps" and "Even over the sphere", and that a limit of 85 on a ±90° planet gives the points of a ±85° one, with both samplers.
- [ ] 4.2 Take regions to the poles and weight their statistics by area. Verify the `regions` scenarios "Borders on the great-circle bisector", "The planet is tiled once", "A region round a pole", "Statistics match the ground" and "Across the antimeridian".
- [ ] 4.3 Move the land mask, the land potential and the continental islands (design §6), with noise from directions. Verify the `land-and-sea` scenarios "A polar continent", "No seam between faces" and "A strait at high latitude".
- [ ] 4.4 Move plates, tectonics, hotspots and intra-plate relief, volcano shapes included. Verify the `plate-tectonics` scenarios "A belt over the pole" and "Belt width on the ground", and that a volcano on a corner is round to within a cell.

## 5. The skeleton (phase 4)

- [ ] 5.1 Move the points, the domain and the strike field, and build the graph with `sphericalDelaunay` (design §7). Verify the `relief-skeleton` scenario "Spacing does not shrink near the poles", and that no edge of the graph is missing across an edge between faces.
- [ ] 5.2 Move the preliminary climate and its runoff onto a grid of N/4. Verify the `relief-skeleton` scenarios "Snowline across a face's edge" and "Close to the final climate away from the ranges" on a planet.
- [ ] 5.3 Move `evaluate.ts` to a cube-sphere index and local planes. Verify the `relief-skeleton` scenario "A valley across a face edge", and that `skeletonEvaluate.test.ts` passes on a planet.
- [ ] 5.4 Move extraction and valley burning. Verify that the invariants of `reliefSkeleton.test.ts` and the scenario "Water follows the valleys" hold on a planet.

## 6. The height (phase 5)

- [ ] 6.1 Move `computeHeight` and `prepareTerrainGrid`. Verify that the height is continuous across every edge between faces, the antimeridian and both poles, and that the hashes are the same inline and with `--threads`.
- [ ] 6.2 Move `cutChannels`, `keepIslands` and `halfLandRows`. Verify the `land-and-sea` scenario "Islands across a face's edge", and that no coastal island touches the land mask's land on a planet.
- [ ] 6.3 Move sediment and delta lobes, with reach measured on the ground (design §5). Verify the `terrain` scenarios "Sediment is accounted for on a planet" and "No step at a face's edge", and that `deposition.test.ts` passes on a planet.

## 7. Water, climate and biomes (phase 6)

- [ ] 7.1 Move the flow and climate stages onto the kernels of group 3. Verify that every `hydrology` scenario, and `climate.test.ts` and `evaporation.test.ts`, pass on a planet.
- [ ] 7.2 Move the water stage and lakes. Verify that `water.test.ts` and `hydrology.test.ts` pass on a planet, a lake across an edge between faces included.
- [ ] 7.3 Move river extraction, joining, splitting and deltas to local planes (design §8). Verify the `rivers` scenarios "A river over a face edge", "No mouth at the edge of a planet", "No crossings near a pole" and "A delta at high latitude", and that `riverNetworkPlanet.test.ts`, `riverMeetings.test.ts` and `riverDag.test.ts` pass on a planet.
- [ ] 7.4 Move the biomes. Verify the `biomes` scenarios "Ice at the poles" and "A polar region has a biome".
- [ ] 7.5 Compare the planet's land, rain, rivers and lakes with the baseline of task 1.1, on three seeds. Record the table, and verify that any figure that moved by more than 15% has its cause written beside it.

## 8. Shapes, detail, tiles and the poles (phase 7)

- [ ] 8.1 Implement `vector/meshContour.ts` (design §9). Verify with unit tests that the contours of latitude, and of a tilted axis through a corner, are closed, do not cross and enclose the right area to within 0.5%.
- [ ] 8.2 Trace the coast, relief bands, biome shapes and contours with it on a planet. Verify the `vector-map` scenarios "Land and water tile the planet", "A polar landmass" and "No seam at a face edge".
- [ ] 8.3 Move the detail: smooth interpolation, valleys, rivers, lakes, sea ice and sediment (design §8, §10). Verify the `zoom-detail` scenarios "No seam at a face edge" and "Level 0 at the poles", and that `zoomDetail.test.ts`, `closeZoomWater.test.ts` and `closeZoomSediment.test.ts` pass on a planet.
- [ ] 8.4 Move the tiles and far-zoom images. Verify that `tiles.test.ts` passes with the switch on, and that the tile medians are within their budgets and 5% of the baseline.
- [ ] 8.5 Add the polar layer in the form settled in task 1.2. Verify the `map-view` scenarios "The poles on the globe" and "The flat map stops at its limit" with an e2e test that turns the globe to each pole and compares the cap with the ring below it, in relief and biomes.

## 9. The flip (phase 8)

- [ ] 9.1 Upgrade earlier planets in `migrate.ts` (design §11), and show the notice in the editor. Before the flip, save fixtures with the raster: a planet with edits as a recipe, and one without the physical processes. Verify the scenarios of "Upgrading earlier planets", whole, as a recipe and as version 1 JSON, and the `regions` scenario "A planet saved before it reached the poles".
- [ ] 9.2 Make `cube` the default, and set `GLOBE_EXTENT` to ±90°. Verify that `npm test` and `npm run test:e2e` pass, that the hashes of the region and continent presets match the baseline, and the `world-model` scenarios "A planet reaches the poles", "A planet's cells are nearly equal" and "Bounded worlds keep their grid".
- [ ] 9.3 Run the benchmark three times, inline and with `--threads`. Verify that the region and continent are within 3% of the baseline, that the planet is at most 5% slower, and that its `.world` file is under 45 MB. If the planet is slower than that, undo task 9.2 until it is not.
- [ ] 9.4 Record the screenshots of task 1.1 again. Verify that the poles show land, ice, sea and rivers, and that no seam shows at the antimeridian, a face's edge or a corner.

## 10. Remove the switch and document (phase 9)

- [ ] 10.1 Remove the switch, the `--grid` options, the second test run, "Planet borders", and the adapters' uses outside the climate. Verify that the tests, `npm run check` and `npm run lint` pass, and that the region and continent hashes still match.
- [ ] 10.2 Update `README.md`: "Regions and planets", "World files" and the layout list. Rewrite "What a planet still approximates" to name what is left: the flat map's limit, the climate's walk along parallels, and the cube's corners. Verify that it no longer says that nothing is modelled above 85° or that water stops at the top and bottom rows.
- [ ] 10.3 Update the wiki pages that describe how a planet is generated. Verify that `wiki.test.ts` passes.
- [ ] 10.4 Compare each MODIFIED requirement of this change with the main specs, and bring in whatever landed since. Verify that the only differences are the ones this change intends, and that `openspec validate spherical-grid --strict` passes.
