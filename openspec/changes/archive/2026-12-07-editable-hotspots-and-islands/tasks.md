# Tasks

## 1. Baseline

- [x] 1.1 Save `tests/unit/fixtures/world-before-hotspots.json` from the current build: seed `saved-before`, 40 control points, resolution 32, intra-plate relief on. Record a "before" relief screenshot of `bench` and of a planet. Verify that the fixture loads in the current test suite and the screenshots exist.

## 2. The hotspots stage

- [x] 2.1 Create `steps/hotspots.ts`:
  - `ARTIFACT_HOTSPOTS`, reading `ARTIFACT_REGIONS`, with parameter `count` ("Hotspots") and its spec;
  - move `placeHotspots` and the `intraplate::hotspots` stream into it, writing `GRAPH_HOTSPOTS` nodes `{ position, manual }`;
  - register it just before `intraplate`, and set `count` from `defaultHotspotCountFor` in `createWorld`.

  Verify with unit tests:
  - the pipeline order puts it after tectonics and before intra-plate relief;
  - a seed gives the same hotspot ids and positions as the current build, compared with the fixture's hotspot graph;
  - editing a plate's motion leaves the hotspots valid.

- [x] 2.2 Make `intraplate` read `GRAPH_HOTSPOTS` and drop `hotspotCount`. Write the per-hotspot plate, land, track geometry id, track length and volcano count into a new `GRAPH_HOTSPOT_TRACKS` graph. Verify that the existing `tests/unit/intraplate.test.ts` passes once adapted to the two graphs, and that the relief fields of a fixed seed are identical to before.

## 3. Hotspot edits

- [x] 3.1 Add `moveHotspot`, `addHotspot` and `removeHotspot` to `edits.ts` and `applyEdit.ts`, targeting `ARTIFACT_HOTSPOTS`, with positions clamped inside the world. Add the `manualHotspot` counter and `nextManualHotspotId` (`hs_m####`) to `ids.ts`. Verify with unit tests:
  - the three edits replay after the hotspots stage regenerates, each logged once;
  - a move or removal of a missing hotspot changes nothing;
  - a hotspot dropped outside the world lands just inside it;
  - recording an edit keeps the hotspots valid and dirties intra-plate, height and downstream, but not the plates or tectonics.
- [x] 3.2 Verify the hotspot scenarios end to end with unit tests on generated worlds:
  - a hotspot moved from sea onto a continent gets a volcano and a track starting there, and its old seamounts are gone;
  - an added hotspot gets a track and relief, and a removed one loses them;
  - an added hotspot survives a change of "Hotspots", and a moved generated hotspot keeps its position.

## 4. Volcanic islands in the height stage

- [x] 4.1 Add `hotspotIslands` to `HeightParams` (optional, absent = off), to the height step defaults (true) and specs ("Volcanic islands", boolean, with help text). Verify with the paramSpecs test that the spec exists and a new world has it on.
- [x] 4.2 In `computeHeight`, with the switch on:
  - at sea, cap the floor first, then add the hotspot term;
  - mark cells above 0 as island candidates;
  - drop components under 2 cells to −1 m;
  - run erosion and glaciation over the mask plus the islands;
  - return `islands` in `HeightOutput`, transferred by the worker.

  The height step writes `FIELD_ISLANDS` (all zero when off). Verify with unit tests in `tests/unit/terrain.test.ts`:
  - off, or absent, gives an identical elevation and no island;
  - on, a hotspot over a shallow basin rises into an island while one over a deep basin stays below sea level;
  - the island nearest the hotspot is the highest along its chain;
  - every land cell gained lies within a hotspot's relief;
  - no island is a single cell;
  - every island cell stays above 0 after erosion and glaciation at 1;
  - the land mask's cells are land in both.

## 5. Land with islands downstream

- [x] 5.1 Add `generation/land.ts` with `landMaskWithIslands` and `signedLandWithIslands` (island signed distance combined by maximum). Verify with unit tests that it equals the land mask where there is no island, marks island cells as land at both the mask and height resolutions, and that its signed field is positive exactly on land.
- [x] 5.2 Switch the stages that read land to the helper:
  - `flow`, `water`, `climate`, `biomes` and `rivers` to `landMaskWithIslands`;
  - `coastline` and `biomeMap` to `signedLandWithIslands`.

  Verify with unit tests on a world with islands:
  - each island has its own land polygon and shoreline;
  - island cells get a land biome and land climate;
  - any river on an island ends at its shore;
  - the regions' land state and the land mask are identical with islands on and off.

- [x] 5.3 Feed `snapshot.ts` the island-augmented potential. Verify with zoom-detail unit tests:
  - at level 0, land and sea match the mask plus the islands at every stored cell centre;
  - at level 8 an island is land surrounded by sea, at least 1 m everywhere;
  - the existing detail tests, including the plains fixture, still pass.

## 6. Loading older worlds

- [x] 6.1 In `serializer.ts`, backfill `hotspotIslands: false`, `counters.manualHotspot = 0`, and `stepParams.hotspots.count` from `stepParams.intraplate.hotspotCount` (dropping the old key). Verify with serialization tests:
  - `world-before-hotspots.json` regenerates with an identical elevation, the same hotspots and no island, and the next added hotspot is `hs_m0000`;
  - `world-before-intraplate.json` still regenerates identically;
  - a new world round-trips the new parameter, counter and graph.

## 7. The editor

- [x] 7.1 Add `'hotspots'` to the handles in `views.ts` and to the handles row in `MapLayers.svelte`. Set `STEP_VIEWS.hotspots` and `STEP_VIEWS.intraplate` to the hotspot handles view. Add a `hotspot-handles` layer in `MapView.svelte`, shown in hotspot mode. Verify with `npm run check` and in the running app that switching handles shows only hotspots as handles, and that opening either stage shows them.
- [x] 7.2 Wire the gestures in hotspot mode:
  - drag with `moveHotspot` recorded on release;
  - shift-click with `addHotspot` (a control point in other modes);
  - click to select `{ kind: 'hotspot', id }`.

  Add the store methods `moveHotspot`, `addHotspot` and `removeHotspot`. Verify in the running app that dragging, adding and selecting work and that a drag released over the panel records the edit.

- [x] 7.3 Add the hotspot section to `GraphInspector.svelte`: id, position, plate, land or sea, island or seamount, track length, volcano count, "Remove hotspot". Update `intraplateToGeoJSON` to join `GRAPH_HOTSPOTS` and `GRAPH_HOTSPOT_TRACKS`. Verify with the vectorLayers unit test (a point per hotspot, including an added one) and in the app that removing a hotspot clears its track and relief.
- [x] 7.4 Add an e2e test in `tests/e2e/plates.spec.ts` or a new spec. It switches to hotspot handles, drags a hotspot and checks that its point moved, shift-clicks to add one and checks the count, then selects one and removes it from the inspector. Verify that `npx playwright test` passes for that spec.

## 8. Wrap-up

- [x] 8.1 Update the README:
  - the pipeline diagram and the description of the hotspots stage;
  - hotspot editing under handles;
  - "Volcanic islands" with the height parameters.

  Take "after" screenshots of `bench` and a planet. Verify that the screenshots show volcanic islands at the young end of oceanic chains and seamounts beyond.

- [x] 8.2 Run the whole suite: `npx vitest run`, `npx playwright test`, `npm run lint` and `npm run check`. Compare the height and intra-plate stage times on a planet with the baseline. Verify that everything passes, apart from failures already present before this change, and that generation time grows by only a few percent.
