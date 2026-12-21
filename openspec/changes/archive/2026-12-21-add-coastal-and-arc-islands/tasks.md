# Tasks

## 1. Baseline

- [x] 1.1 Record the baseline on `main`'s code: run `npm run hashes` (output saved to a file outside the repository) and `npm run bench`, and take `node scripts/screenshots.mjs islands-before` against the dev server. Verify the three outputs exist and note the height and tectonics stage timings for the planet preset.

## 2. Shared cones and the island field

- [x] 2.1 Move `Lattice` and `arc()` from `generation/steps/intraplate.ts` to a new `generation/lattice.ts` and import them from there. Verify `npm run hashes -- --diff` against that file reports no change and `tests/unit/intraplate.test.ts` passes.
- [x] 2.2 Add the island origin codes (hotspot 1, arc 2, coastal 3) and `FIELD_ARC_RELIEF` to `model/types.ts`. Add `islandOriginAt(world, x, y)` and an optional origin filter on `islandAt` to `generation/land.ts`, keeping every existing helper testing `>= 0.5`. Verify with a new case in `tests/unit/land.test.ts` that reads each code back and still treats every code as land.

## 3. Arc relief in the tectonics stage

- [x] 3.1 In `generation/steps/tectonics.ts`, collect the arc axis cells: both sides oceanic, this side not the denser, converging above `ARC_MIN`, and within half a cell of `0.6 · belt` from the boundary. Verify with a unit test on a two-plate ocean-ocean fixture that axis cells exist only on the non-sinking side.
- [x] 3.2 Place volcanoes along the axis in a seeded shuffled order, with gaps of 2 to 3.5 cone radii checked by a spatial hash. Splat cones of peak `converging · random(0.7, 1)`, kept on their own plate, into `FIELD_ARC_RELIEF` and add the field to the tectonics artifact's contents. Verify with new tests in `tests/unit/arcs.test.ts` covering the spec's scenarios: on the non-sinking side only, zero where a continent meets the boundary, separate peaks with low saddles between neighbours, higher peaks when the closing rate doubles, and zero once an edited plate stops converging.

## 4. Arc volcanoes in the height kernel

- [x] 4.1 Add `arcVolcanoes` (default 4000 m, 0 to 6000, step 100, with help text) to `HeightParams`, `steps/height.ts` and its param specs. Pass the arc relief to the height input and the worker, resampled bilinearly like the hotspot relief. Verify `npm run check` passes.
- [x] 4.2 In the sea branch of `heightRows`, add `arcVolcanoes · rangeShare · arc · offshore` with the same cap ordering as hotspot volcanoes for `islandsOn` on and off. Verify with `tests/unit/terrain.test.ts` cases covering three things: "Arc volcanoes shallow the sea" (switch off, every sea cell below 0), "Arcs rise into chains of islands" (switch on, separate islands on the non-sinking side), and that at 0 the elevation is identical to the elevation without arcs.

## 5. Coastal islands from drowned relief

- [x] 5.1 Add `drowned(x, y, province, offshore)` to `generation/height/landTerrain.ts`. It returns `ISLAND_HEIGHT · peak · fade` from the terrain's own relief and province, as in design decision 1. Verify with a unit test that it is 0 beyond the band, 0 at amount 0, and higher on average for province 1 than for province 0.
- [x] 5.2 Extend `halfLandRows` to blocks within the island band when `coastalIslands > 0`, recording the province there. Verify that with `coastalIslands` at 0 the hashes against the baseline are unchanged apart from the arcs.
- [x] 5.3 In the sea branch, add the drowned relief inside the band, with the early exit when `ISLAND_HEIGHT · fade` cannot reach the floor's depth. Mark cells that emerge with the origin of their largest addition (hotspot, arc or drowned). Add `coastalIslands` (default 0.5, 0 to 1, step 0.05, with help text) to the stage. Verify `npm run check` passes and the planet's island cell count is above 0.
- [x] 5.4 In `finishHeight`, before `keepIslands`, set back below sea level every coastal candidate that is one of the eight neighbours of a mask land cell. On a bounded world with closed edges, also set back every island candidate on the frame. Verify with "A channel to the mainland" in `tests/unit/terrain.test.ts`.
- [x] 5.5 Add the remaining coastal island scenarios to `tests/unit/terrain.test.ts` and verify they pass: rugged coasts break up (roughest third versus calmest third of provinces, per unit of coast length), islands stay within the band, more islands at 1 than at 0.25, none at 0, and at least two thirds of the islands at 256 still present at 512.
- [x] 5.6 Write `scripts/islands.ts`. It renders the land, coloured by island origin, for a rough coast, a calm coast and an ocean-ocean arc on the bench seeds at resolutions 256 and 512, as PNGs under `docs/islands/`. Tune `PEAK_CALM`, `PEAK_ROUGH`, `ISLAND_HEIGHT` and `arcVolcanoes` until rough coasts show scattered islands with sea channels, calm coasts few, and arcs a broken chain. Verify by committing the images and noting the chosen constants in the design's decision 1. (Tuning also changed the threshold law, left the two coarsest octaves and the roughness scaling out of `r`, made the fade start at mid-band, and raised the `arcVolcanoes` default to 4000 m: see decision 1.)

## 6. Downstream and editor

- [x] 6.1 Make `GraphInspector.svelte` decide a hotspot's island with `islandOriginAt(...) === hotspot`. Verify with `tests/unit/hotspotEdits.test.ts` or a new inspector test that a coastal island next to a hotspot is not reported as the hotspot's island.
- [x] 6.2 Extend `tests/unit/islandsDownstream.test.ts`, `tests/unit/coastline.test.ts` and `tests/unit/zoomDetail.test.ts` to a world with hotspot, arc and coastal islands. Check each island has a shoreline, a land biome, land climate, rivers ending at its own shore, and is land at level 0 and at least 1 m high at level 8. Verify they pass.
- [x] 6.3 Extend `tests/unit/regionLand.test.ts` to check that region land states and the land mask are identical with "Coastal islands" at 0 and 1 and "Volcanic islands" on and off. Verify it passes.

## 7. Integration

- [ ] 7.1 Run `npm test`. Update only the expected values that pin default-world output (land counts, polygon counts, region statistics), checking each change follows from islands. Verify the full suite passes, `tests/unit/budget.test.ts` included.
- [ ] 7.2 Run `npm run bench` and compare the height and tectonics stage timings with task 1.1. Verify the planet total stays within `BUDGETS.total.planet` and record both timings in the commit body.

> 7.1 and 7.2 were left open: the suite passes except `budget.test.ts` (region 1073 ms against 1000, continent 2000.3 ms against 2000), and the planet total (7835 ms) stays over its 5000 ms budget, as it was before this change. The budgets were accepted as they stand when the change was archived (2026-12-21).

- [x] 7.3 Run `node scripts/screenshots.mjs islands-after` and compare with `islands-before`. Verify by inspection that the continents' coasts are unchanged and the new islands appear only offshore. Then run `npm run lint` and `npm run check`, and verify both pass.
