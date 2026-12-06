# Tasks

## 1. Shared pieces and baseline

- [x] 1.1 Record the baseline for later comparison:
  - elevation statistics (median land, highest peak, share of land above 1000 m) on the seeds `bench` and `terrain` and on a planet;
  - height stage times on a region and a planet;
  - "before" relief screenshots of a region and a planet.

  Verify that the numbers and images exist.

- [x] 1.2 Export `growPlates` and `pickSeeds` from `plates.ts`, and give `growPlates` an optional `salt` mixed into the per-edge hash, absent for the plates stage. Verify with a unit test that the plates of a fixed seed are identical to before, and that `npx vitest run tests/unit/plates.test.ts` passes.
- [x] 1.3 Add a rotation helper next to `plateVelocity`: rotate a point about a plate's pole by an angle (Rodrigues). Verify with a unit test that the derivative at angle 0 matches `plateVelocity` in heading and speed, and that every rotated point stays on the small circle about the pole.

## 2. The intra-plate stage

- [x] 2.1 Wire the new stage:
  - add `ARTIFACT_INTRAPLATE`, `FIELD_HOTSPOT_RELIEF`, `FIELD_SUTURE_RELIEF`, `GRAPH_HOTSPOTS` and the `intraplate/` geometry prefix to `model/types.ts`;
  - create `steps/intraplate.ts` with parameters `hotspotCount`, `trackAge` (80), `olderPlateCount` and `sutureWidth` (1.5) and their specs, reading regions, land mask, plates and tectonics;
  - register it in `pipeline/registry.ts` between tectonics and height;
  - add `defaultHotspotCountFor` to `model/world.ts`, setting `hotspotCount` and `olderPlateCount` at world creation.

  Verify with the pipeline and paramSpecs unit tests (the order puts it after tectonics and before height; editing a plate's motion dirties it), and a customSize test (planet > continent > region ≥ 1 hotspot).

- [x] 2.2 Implement hotspot placement: uniform draws on the sphere within the extent, minimum spacing with a bounded fallback, `hs_g####` ids, and node attributes (position, plate, land). Verify with unit tests:
  - the count matches the parameter;
  - every hotspot is inside the world and under one plate;
  - editing a plate's motion moves none;
  - 0 hotspots gives no hotspot, no track and a zero field.

- [x] 2.3 Implement tracks: sample the rotation every quarter region spacing up to `trackAge`, stop on another plate or outside a bounded world, split at the antimeridian, store each track as a line and its length on the node. Verify with unit tests on a planet:
  - a track leaves its hotspot heading with its plate, within a few degrees;
  - at 5 cm/yr it is about 4,000 km long while on its plate;
  - doubling the speed doubles the length;
  - a track ends at its plate's edge;
  - changing one plate's heading changes only that plate's tracks.

- [x] 2.4 Implement the hotspot relief field: the swell, the active volcano, older volcanoes at random gaps with √age decay, cone radius at least 1.5 cells, combined by maximum. Verify with unit tests:
  - the maximum lies within two cells of each hotspot;
  - older-third peaks are lower on average than younger-third peaks;
  - the field is zero beyond the swell, and stays within 0 to 1.

- [x] 2.5 Implement the older plates and the suture relief field:
  - grow the older plates with the `intraplate::older` salt and seed, with `coastAffinity` 0;
  - find the boundary cells and their distance (`chamferNearest`);
  - apply the Gaussian profile over `sutureWidth`, the massif factor, the fade from `|uplift|`, and zero on sea.

  Verify with unit tests:
  - the field is zero on every sea cell, and zero where `|uplift|` is strong;
  - most suture length lies away from today's plate boundaries;
  - the field is above half the peak at half a width;
  - a long suture has high stretches and near-zero gaps;
  - 1 older plate gives no sutures.

- [x] 2.6 Output the suture lines (`sharedRuns` between regions on different older plates, kept where the midpoint is on land and the fade is above one half) and the stage's counts and notes for provenance. Verify with a unit test that the world holds a point per hotspot, a line per track and the sutures, and that two generations from the same seed are identical.

## 3. Relief in the height stage

- [x] 3.1 Add `hotspotRelief` (3000) and `ancientRelief` (1500) to `HeightParams` (optional, absent = 0), to the height step's defaults and specs with help texts, and to the serializer's load backfill. Verify with the paramSpecs and serialization unit tests: missing gives 0, a new world gets the defaults.
- [x] 3.2 Marshal the two fields through `steps/height.ts` and `HeightInput` into the worker (plain typed arrays, no transfer of the caller's buffers), and resample them in `computeHeight`. Verify that `npx vitest run` passes, with heights at 0 giving an identical elevation.
- [x] 3.3 Build the relief in `computeHeight` (design, "Building relief in `computeHeight`"):
  - on land, the hotspot term and the suture term with rolling crests (the province floor was dropped, see design);
  - at sea, seamounts before the `-5 * offshore` cap;
  - both scaled by `rangeShare`.

  Verify with the terrain scenarios as unit tests in `tests/unit/terrain.test.ts`:
  - at 0, or loaded from an older world, the elevation is identical;
  - a volcano on a plain stands at least half the hotspot relief above the ground beyond its swell (erosion and glaciation 0);
  - suture land is raised by a median of at least a third of the ancient ranges height;
  - raising the maximum elevation from 7000 to 10000 m changes suture and hotspot ground by only a few percent;
  - the same cells are land with intra-plate relief on and at 0;
  - seamounts make the sea shallower but every sea cell stays below sea level;
  - tectonic influence 0 raises nothing above upland plus micro-relief.

- [x] 3.4 Calibrate the shape constants (swell size, cone radius, decay, suture width, massif threshold) on the seeds `bench` and `terrain` and on a planet. Verify that all terrain tests still pass, including erosion's "highest peaks within 10%", and that the "after" screenshots show lone volcanoes, seamount chains and worn ranges crossing continents.

## 4. The map

- [x] 4.1 Add `intraplateToGeoJSON` to `rendering/geojson.ts`: hotspot points, track lines and suture lines with their `part` and attributes. Verify with a unit test in `tests/unit/vectorLayers.test.ts` that a generated world yields one point per hotspot, its tracks and its sutures.
- [x] 4.2 Wire the overlay:
  - `showIntraplate` in `MapViewSettings` (off in `DEFAULT_VIEW`);
  - a "Hotspots and sutures" checkbox after "Plate boundaries" in `MapLayers.svelte`;
  - circle and line layers in `MapView.svelte`;
  - `STEP_VIEWS.intraplate` (relief, overlay, plate boundaries and arrows, no rivers, lakes or contours).

  Verify in the running app that the checkbox draws the overlay over the relief and the biome map, and that opening the stage switches the view and closing it restores the previous one.

- [x] 4.3 Add an e2e test, in `tests/e2e/plates.spec.ts` or a new spec, that:
  - opens the intra-plate stage and finds the overlay shown;
  - turns "Hotspots and sutures" off and on from the layers menu;
  - checks that a new world opens with it off.

  Verify that `npx playwright test` passes for that spec.

## 5. Wrap-up

- [x] 5.1 Run the whole suite (`npx vitest run`, `npx playwright test`, lint and type checks) and compare the height stage times with the baseline. Verify that everything passes and the height and intra-plate stages together add at most a modest share to generation time on a planet.
- [x] 5.2 Check that a world saved before this change loads and regenerates with an identical elevation. Verify with a serialization round-trip test from a fixture saved without the new parameters and stage.
