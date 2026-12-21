# Tasks

## 1. Baseline and invariant

- [x] 1.1 Save `npm run hashes` and `npm run bench` output to files outside the repository, and take `node scripts/screenshots.mjs land-before` against the dev server. Verify all three exist.
- [x] 1.2 Add `tests/unit/landFromElevation.test.ts` with the invariant: on default region, continent and planet worlds, with "Volcanic islands" on and off and "Coastal islands" at 0 and 1, every land mask cell is above 0 m and every cell above 0 m is a mask or island cell. Run it before any other change and record which worlds fail, if any.

> 1.2: no world failed before any change. Every land mask cell was already above 0 m, and every other cell above 0 m was an island cell.

- [x] 1.3 In the height stage, clamp every land mask cell to at least `LAND_FLOOR` (1 m). Verify that the invariant test passes on every world and that the hashes differ from the baseline only where a land cell was below 1 m.

> 1.3: the hashes changed on continent/bench-2 (1 land cell below 1 m) and on the three planets (59 on planet/bench-1), and nowhere else. No land cell was at or below 0 m. Later tasks compare against hashes taken after this step.

## 2. One grid

- [x] 2.1 In `landMask.ts`, remove `resolution` from the params, defaults and param specs, declare `paramInputs: ['height']`, and size the mask, potential and region index from the height's resolution. Stop seeding `landMask.resolution` in `model/world.ts`. Verify `npm run check` passes and that the default worlds' hashes match the baseline (their two resolutions were already equal).
- [x] 2.2 Add the "One grid" and "Changing the resolution redraws the mask" scenarios to a unit test: equal dimensions for mask, potential, region index and elevation at 512, and changing the height's resolution marks the land mask and everything after it dirty. Verify they pass.

> 2.2: `paramInputs` gained `{ step, keys }`, so only the height's resolution, not every elevation parameter, redraws the mask (design decision 1). A third test checks that changing another elevation parameter leaves the mask valid.

- [x] 2.3 Update the tests that set `landMask.resolution` (the strait-width scenario in `tests/unit/continentalIslands.test.ts` among them) to set the height's resolution instead. Verify they pass.

## 3. Land from the elevation

- [x] 3.1 In `generation/land.ts`, add `landFromElevation(world, width, height)` (elevation above 0 m, resampled by nearest neighbour only when the grid differs). Switch flow, climate, water, rivers and biomes to it, and drop `ARTIFACT_LAND_MASK` from the inputs of flow, climate, water and biomes. Verify the hashes of the default worlds match after step 1.3, and that `tests/unit/islandsDownstream.test.ts` passes.
- [x] 3.2 Replace `signedLandWithIslands` and `landPotentialWithIslands` with `signedLand` and `potentialWithLand`: raise the potential over cells above 0 m that the mask holds as sea, and clamp the sign to the elevation. Switch the coastline, biome map, rivers and `detail/snapshot.ts` to them. Verify with a unit test that the sign of `signedLand` matches `landFromElevation` cell for cell, and that the default worlds' hashes still match.
- [x] 3.3 Declare `ARTIFACT_HEIGHT` among the coastline's inputs, and among the rivers' and biome map's if missing. Verify with a unit test that changing "Coastal islands" marks the coastline stale.
- [x] 3.4 Remove `landMaskWithIslands` and any reader left of the mask after the height, keeping `FIELD_ISLANDS` for `islandAt` and `islandOriginAt`. Verify with `grep` that no stage after the height reads `FIELD_LAND_MASK` for land or sea, and that `npm run check` passes.

> 3.1: `islandsDownstream`'s land-climate case now puts the island cells at +1 m and -1 m instead of clearing the islands field, since land comes from the elevation. 3.4: the coastline, rivers and biome map still read the land mask, but only for its grid and its potential (the coast's shape). The rivers' fallback for worlds without a potential now samples land from the elevation. Hashes were identical to the post-1.3 baseline after 3.2.

## 4. Spec scenarios

- [x] 4.1 Cover "Land is ground above the sea" (land exactly where the elevation is above 0 m in flow, climate, lakes, rivers and biomes; islands are land downstream; regions unchanged) and terrain's "The plan is kept". Verify they pass.
- [x] 4.2 Cover the coastline's "The coast follows the elevation" and zoom detail's "Level 0 agrees with the stored mask" (now checked against the elevation). Verify they pass.
- [x] 4.3 In `tests/unit/regionLand.test.ts`, cover "An override makes continental crust" (the plates and tectonics see continental crust, and every land mask cell of the polygon is above 0 m after regeneration) and "An override sinks land". Verify they pass.

> 4.1: in `landFromElevation.test.ts`, biomes, lakes and river sources and junctions are checked against the elevation on a world with hotspot and coastal islands; flow is covered by `islandsDownstream` (islands drain to their own shores); regions by `regionLand`'s "is the same whatever the islands". River nodes are checked by their own cell's elevation: one junction in 162 on that world is drawn over a sea cell, independently of this change. 4.2: `coastline.test.ts`'s agreement and `zoomDetail.test.ts`'s level 0 now compare with `landFromElevation`. 4.3: the overrides are followed by `invalidateDownstream(world, ARTIFACT_LAND_MASK)`, as the editor does.

## 5. Integration

- [x] 5.1 Take `node scripts/screenshots.mjs land-after` and compare with `land-before`. Verify that default worlds look identical, and that a world with its height resolution raised to 512 has a coast drawn at 512 rather than stepped by the old mask.
- [x] 5.2 Run `npm test`, updating only expected values that pin default-world output, each checked against the rendered output. Then run `npm run lint`, `npm run check` and `npm run bench`, comparing the timings with task 1.1. Verify the suite passes (`tests/unit/budget.test.ts` was already over budget before this change, as noted in `add-continental-islands`), and record the timings in the commit body.
- [x] 5.3 Update the README's description of land and sea, and the stage help texts that mention the mask resolution. Verify by reading the panel for the land mask and height stages in the dev server.

> 5.1: on region/bench-1 the before and after shots differ only in timings; on planet/bench-1, also a geometry count and a few river segments, from the 1 m floor of 1.3. A world at elevation resolution 512 regenerates its land mask on a 512x341 grid (the panel's "Generated" time moves) and draws a smooth coast. The mask's "Params hash" does not change with the height's resolution: it is provenance only, as for the skeleton. 5.2: 722 of 729 passed under load. The 5 tests that timed out passed when rerun alone; the 2 budget tests were already over before this change. Bench after (before): region 1037 ms (1063), continent 2000 ms (2154), planet 7789 ms (8278), planet relief stages 4072 ms (4270). 5.3: README, the land mask's description, and the help for the elevation's resolution and the strait width.
