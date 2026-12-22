# Tasks

## 1. Baseline

- [ ] 1.1 Record the baseline before any group lands:
  - `npm run hashes` on the bench seeds;
  - `npm run bench` for all three presets;
  - "before" screenshots of a region and a continent (seeds `bench-1` and `terrain`) at zooms 4, 7 and 10 and in 3D, in the relief, rainfall, temperature, biome and river views;
  - each of those worlds saved as a recipe, to regenerate in 6.1 and compare with the hashes above;
  - on the same seeds: the land rainfall histogram, the lake count and area, the number of glaciated anchors, and the share of land below 200 m.

  Verify that the numbers are saved under `docs/physical-processes/baseline.md` and the images next to it.

- [ ] 1.2 Add the parameters of design decision 10 to their stages' `paramSpecs` and defaults, all wired to nothing yet, with their places in `paramLayout.ts` and their sections in the wiki. Fill in the saved-world values for absent keys in `serialization/migrate.ts`. Verify with the parameter, wiki and world file unit tests: a new world gets the new-world column, a `.world` file, a recipe and a version 1 document without the keys get the saved-world column, and `npm run hashes` still matches 1.1.

## 2. Climate that keeps its water (group 1)

- [ ] 2.1 Add `climate/evaporation.ts` (design decision 3): twelve cosine months from mean, warmest and coldest, Thornthwaite with day length, 0 at or below 0 °C. Output it as the `evaporation` field of the moisture artifact; "Mean temperature" writes `max(100, 300 + 50T)`. Verify with unit tests for the climate spec's "A hot summer evaporates more", "No evaporation without a thaw" and "Earth-like magnitudes" scenarios.
- [ ] 2.2 Make the water stage read `evaporation` instead of calling `potentialEvaporation`. Verify that with "Mean temperature" `npm run hashes` matches 1.1, and add the hydrology scenario "Cold ground sheds its rain" to `water.test.ts`.
- [ ] 2.3 Add the `climateWater` row pass (design decision 2): loss-based rain with `F = baseRainfall / dryingPerDegree`, uptake over sea, recycling over land from Pike–Budyko, a per-row budget record, two walks on a wrapped world. Run it only with "Conserve moisture" on. Recalibrate `orographicDrying` and `dryingPerDegree` for that mode until the existing rainfall calibration tests pass with it on. Verify with the climate spec's "The water budget closes", "Rainfall stays in its calibrated range" and "Land gives water back" as unit tests, and that with it off `climate.test.ts` passes unchanged.
- [ ] 2.4 Factor the basin fill out of `computeWater` so the lake pass runs alone, and call it from `climateSteps` between the first walk and `climateWater`, with the flow stage's filled surface. Add `ARTIFACT_FLOW_DIRECTION` to the climate step's inputs. Verify with the climate spec's "A lake waters its lee shore", the pipeline scenario "The climate after the flow routing" in `pipeline.test.ts`, and that `water.test.ts` passes.
- [ ] 2.5 Make the row pool run `climateWater` by bands (`parallel/kernels.ts`). Verify that `rowPool.test.ts` gives identical hashes inline and on the pretend pool with "Conserve moisture" on.
- [ ] 2.6 Measure lake area assumed by the climate against lake area kept by the water stage on the region, continent and planet bench seeds, and record it in `design.md` (decision 4 expects within 15%). Verify that the numbers are recorded.
- [ ] 2.7 Run `npm run bench`, record the climate and water times against design decision 11, and run the budget test. The region and continent budget tests already fail in 1.1. Verify that neither preset gained more than decision 11 allows, or record the overrun and raise open question 1 with the user before going on.
- [ ] 2.8 Take "after" screenshots of the rainfall, biome and river views matching 1.1. Verify by eye that interiors are no wetter than windward coasts, rain shadows remain, and lakes have wetter lee shores, and send the comparison to the user.

## 3. Climate before relief (group 2)

- [ ] 3.1 Add `skeleton/preclimate.ts` (design decision 5): the quarter-resolution grid, the target-based ground with `MEAN_SHARE`, `climateSteps` run inline without regions or lakes, and bilinear point sampling with lapse-rate correction. Output `preclimateRunoff` in the skeleton artifact. Verify with a unit test that the grid is 64 × 43 on a region, and that nothing is computed when "Snowline" is "Latitude" and "Rain-driven erosion" is 0.
- [ ] 3.2 Add `paramInputs: [heightStep.id, climateStep.id]` to the skeleton step, and calibrate `MEAN_SHARE`. Verify with the relief-skeleton scenarios "Close to the final climate away from the ranges" and "A colder planet regenerates its relief", and the generation-pipeline scenario "Climate parameters reach the relief".
- [ ] 3.3 Add `skeleton/massBalance.ts` (design decision 6) and use it in `glaciate` when "Snowline" is "Climate"; keep the latitude term verbatim otherwise. Calibrate `DDF`. Verify with the relief-skeleton scenarios "A dry range holds less ice", "The climate's snowline is Earth-like" and "Latitude is today's ice", and that the existing glacial scenarios pass in both modes.
- [ ] 3.4 Weight the solver's drained area by runoff (`w = clamp((runoff / mean)^r, 0.1, 3)`), leaving `grain` on plain area. Verify with "The wet flank is cut deeper" and "Area alone at 0" in `reliefSkeleton.test.ts`, and that the skeleton invariants (connected tree, beds never rising without ice, anchor cap) pass with it at 1.
- [ ] 3.5 Re-run the terrain and skeleton calibration checks that `calibrate-relief-skeleton` relies on (`docs/relief-skeleton/calibration.md`) with the group's defaults on, over the ten seeds of `docs/binary-world-format/measurements.md`. Verify that the trunk depth share and valley spacing stay within that document's ranges, or record the shift in `design.md`.
- [ ] 3.6 Run `npm run bench` and the budget test, and record the skeleton time against decision 11. Verify as in 2.7.
- [ ] 3.7 Take "after" screenshots matching 1.1, with a dry range and a wet range at similar latitude side by side. Verify by eye that the dry range has fewer and shorter troughs and the wet flank's valleys are deeper, and send the comparison to the user.

## 4. Sediment and deltas (group 3)

- [ ] 4.1 Add `height/deposition.ts` (design decision 7, steps 1 to 5 and 7): land-only flood with wander 0, supply from `T − h` in the domain, runoff-weighted water, capacity, two rounds of flux and height sweeps, basin trapping to the spill elevation, and Float64 bookkeeping. Run it as the last pass of `heightSteps`, and output `sediment`. Verify with the terrain scenarios "Sediment is accounted for", "Only raises" and "Off is today's terrain" as unit tests.
- [ ] 4.2 Calibrate `DELIVERY` and `K_t` on the region, continent and a planet. Verify with "Fans at the mountain front" and "Basins fill", and that land with more than 1 m of sediment stays under 10% of a planet's land.
- [ ] 4.3 Add delta lobes (decision 7, step 6) and output `deltaLand`. Verify with "Big rivers build land", "Lobes use only what reached the sea" and "Deep water stops a lobe".
- [ ] 4.4 Check that lobes are land downstream with no rule of their own, since `landFromElevation` and `signedLand` (`generation/land.ts`) take any ground raised above the sea, and that nothing but the rivers stage and the editor reads `deltaLand`. Verify with the terrain scenarios "A delta lobe is land downstream" and "Lobes leave the regions alone", and that `islandsDownstream.test.ts` passes.
- [ ] 4.5 Start a delta at a lobe's root and end its branches at the lobe's shore in `steps/rivers.ts`. Verify with the rivers scenario "Branches cross the lobe", and that `water.test.ts`'s delta and river-end tests pass.
- [ ] 4.6 Update the terrain tests for the modified "Stored mountains from the skeleton": coast unchanged outside lobes, plains and seam measured less their sediment. Verify that `terrain.test.ts` and `skeletonEvaluate.test.ts` pass.
- [ ] 4.7 Add the sediment field to `DetailSnapshot` and the alluvial floor to `detail.ts` (design decision 8), and post it to the tile worker. Verify with the zoom-detail scenarios "Filled floors stay flat", "Never below the fill" and "No sediment, no change", and that `zoomDetail.test.ts`, `tiles.test.ts` and `terrain3d.test.ts` pass.
- [ ] 4.8 Add sediment and delta land views in the editor's field views. Verify in the browser that both render and that the legend reads in metres.
- [ ] 4.9 Run `npm run bench` and the budget test, and record the height and rivers times against decision 11. Verify as in 2.7.
- [ ] 4.10 Take "after" screenshots matching 1.1, plus a mountain front and a big river mouth at zooms 7 and 10 and in 3D. Verify by eye that fans spread from valley exits, closed basins have flat floors, lobes stand out from the coast with their branches crossing them, and the skeleton's valleys are still carved, and send the comparison to the user.

## 5. Diffuse flow (group 4)

- [ ] 5.1 Add `flow/mfd.ts` (design decision 9): the splitting test, Quinn weights with the slope-dependent exponent, the blend with D8 by "Diffuse flow", and accumulation in the flood's reverse order. Output `flowDiffuse`. Verify with the hydrology scenarios "Diffuse flow keeps the water", "Channels stay single-threaded", "Plains drain more broadly" and "Off is today's routing" in `flowRouting.test.ts`.
- [ ] 5.2 Make `computeWater` split discharge with the same weights on flagged cells. Verify with "Diffuse discharge matches diffuse accumulation", and that `water.test.ts` passes with diffuse flow at 1.
- [ ] 5.3 Make river extraction skip flagged cells. Verify with the rivers scenario "Discharge never falls along a river without loss", and that `riverDag.test.ts`, `hydrology.test.ts` and `skeletonRivers.test.ts` pass with diffuse flow at 1.
- [ ] 5.4 Re-run the river density check of `generation-pipeline`'s "Detail is resolution independent" with diffuse flow on. Verify that it passes, or tune "Channel area" and record why.
- [ ] 5.5 Run `npm run bench` and the budget test, and record the flow and water times against decision 11. Verify as in 2.7.
- [ ] 5.6 Take "after" screenshots of the river and accumulation views on a lowland plain matching 1.1. Verify by eye that plains drain in broad sheets that gather into crisp rivers, with no combs, and send the comparison to the user.

## 6. Whole-change checks

- [ ] 6.1 Load the recipes saved in 1.1, the version 1 fixture `world-v1-region.world.json` and a world saved before the relief skeleton, and regenerate them. Verify with the world-model scenario "A world saved before the physical processes" as a unit test: every output listed in 1.1 has the hash recorded there, the fixture's fields, graphs and geometries are identical to those it holds, sediment is 0 and there are no lobes. Check that a recipe names only the four stages with new fields as different (design, Risks). Then switch each process on in turn and check that only its stage and those downstream regenerate.
- [ ] 6.2 Run `npm run hashes` with every switch at its saved-world value. Verify that it matches 1.1 inline and with `--threads`.
- [ ] 6.3 Run the whole unit suite with the new-world defaults. Update any test that pinned a value these processes move on purpose, and name each in the apply summary. Verify that `npx vitest run` passes.
- [ ] 6.4 Run the full bench and record the final per-stage table and the total cost of the change in `design.md` decision 11, for the performance change to take over. Run `npm run world-size`, record the planet's file size there too, and check that it is at most 50 MB. Verify that the region and continent gained no more than decision 11 allows since 1.1, or that open question 1 was settled with the user.
- [ ] 6.5 Update `README.md`:
  - the climate, hydrology and height paragraphs for the new processes and parameters;
  - in "Known simplifications", replace the erosion and deposition bullet, the glacier snowline bullet, the climate conservation bullet, the D8 bullet, the lake evaporation bullet and the delta bullet with what remains: no plains erosion or hillslope diffusion, a single-pass graded fill rather than a landscape evolution, a 100 km preliminary climate that is not refined by the final relief, the climate's lake estimate that can differ from the water stage's, Thornthwaite's low bias in dry heat, MFD only on unchannelled flat ground, and delta lobes without waves, tides or longshore drift;
  - the "Without a climate, snow follows" bullet, if close zoom still uses it (open question 6).

  Verify that every bullet matches the code.

- [ ] 6.6 Verify that `npm run check`, ESLint, Prettier, `npx vitest run` and the full e2e suite (`CI=1`) pass.
- [ ] 6.7 Run `openspec validate physical-processes --strict` and verify that it passes.
