# Tasks

## 1. Baseline

- [x] 1.1 Record "before" screenshots under `docs/close-zoom-water/before/`, on one continent seed:
  - a river mouth at zoom 12 and 14, the shore and river on the relief map;
  - a plains river with its valley at zoom 11 in hillshade;
  - a lake at zoom 11 on the flat map and in 3D relief, tilted towards its shore;
  - an icy coast at zoom 10;
  - the highest range in 3D relief at bearings 0° and 135°.

  Verify that the files exist.

- [x] 1.2 Run the tile budget test ("relief, vector and elevation tiles build within budget over the highest range" in `tests/e2e/terrain3d.spec.ts`) three times. Record its median DEM, relief and vector times in `docs/close-zoom-water/performance.md`. Verify that the file holds the three medians.

## 2. Detailed rivers

- [x] 2.1 Add `src/lib/world/detail/rivers.ts` with `riverLine(reach, level, near?)` (design §1):
  - level 0 is the stored line;
  - from level 1, a centripetal Catmull–Rom curve through the stored vertices, with end tangents from the stem;
  - resampled on the reach's own arc-length lattice;
  - meander octaves keyed by the edge id, each entering at half weight, faded within two stored cells of each end;
  - the push clamped to 0.3 of the room to the nearest other reach and to a quarter of the valley's half-width;
  - all of it weighted by `1 − share`.

  Pass each reach's edge id, stem neighbours and skeleton flag through `snapshotForDetail`. Verify with unit tests in `closeZoomWater.test.ts`: the scenarios "Level 0 is the stored line", "No corners up close", "Reaches keep to their nodes", "Neighbouring tiles see the same river", "No crossings" and "Mountain rivers stay on their channel".

- [x] 2.2 Cut or lengthen mouths (design §3): bisection on `potential` for sea mouths; cut at the first crossing into the sea; at most one stored cell of extension. Verify with a unit test that every sea mouth of a continent at level 8 has every point but its last on land, and a potential within 1e-6 of zero at its last.

## 3. Valleys along the detailed rivers

- [x] 3.1 Give `createValleys` a level (design §2):
  - `along(level)`: each stored segment measured along its detailed stretch, detailed when first needed;
  - `within(bounds)` detailing only nearby stretches;
  - a 16 × 16 grid over the bounds instead of measuring every gathered segment.

  Verify that the existing test "answers the same from a view gathered for an area, inside it and out" still passes at levels 3, 6 and 9, and that `npm run bench` is unchanged (generation does not use detail).

- [x] 3.2 Cut the inner channel along the detailed line: half-width `max(30 m, 10 m · order)`, depth deeper than the floor relief left beside it, under the 70% cap and the 1 m floor. Verify with unit tests for "The river is the valley's lowest ground" and "The valley follows the detailed river". Verify also that "runs rivers in valleys at close zoom" and "cuts valleys without drowning the ground" still pass.

## 4. Detailed lakes and sea ice

- [x] 4.1 Add the lake field to `DetailSnapshot`. Implement `lakePotential` and `lakeAt` (design §4): a bicubic ±1 indicator plus shore octaves from `${seed}::lakes::shore`, the nearest stored cell's lake, and none at sea. Verify with unit tests for "Level 0 agrees with the stored lakes", "The shore grows finer near the stored one", "Islands stay ground" and "Lakes on land only".
- [x] 4.2 Lock the elevation to the lakes in `elevationWith`:
  - at least 1 m below the level inside a lake;
  - at least 1 m above it within 200 m outside, then falling at no more than a 5% grade;
  - applied only within the lakes' grown bboxes.

  Verify with a unit test for "No step at the shore". Verify that "is above the sea on land and below it at sea, at every level" and the determinism test still pass.

- [x] 4.3 Add the ice cover field to `DetailSnapshot`, made with the biome map stage's own `blur` (design §5), and a `seaIceValue(x, y, level)` on the detail. Verify with unit tests that, at level 0, its sign at water cell centres matches the stored sea ice, and that it is never positive on land at levels 3 and 8.
- [x] 4.4 Lengthen or cut river ends at lakes, as at the sea, with `lakePotential`. Verify with a unit test for the `rivers` scenario "Rivers meet the detailed lake shore" at level 6.

## 5. Light that follows the view (spike first)

- [x] 5.1 Spike: in 3D relief, add a `hillshade` layer on a second `raster-dem` source over `tiles.demUrl()`, with `multidirectional`, `viewport` anchor, directions 315°, 270°, 0° and 225° at 45°, and opacities from `RELIEF_LIGHTS`' weights. Request the relief tiles with `shade=0`. Compare with the baked shading at bearing 0° on a board of the highest range at zooms 6, 9 and 12, and send it to the user. Check by pixel sampling that:
  - flat ground keeps its colour within 2%;
  - sunlit steep faces stay at least nine tenths as bright as flat ground;
  - faces away from the light stay readable.

  Verify that the user picks this approach or the per-sector fallback in design.md decision 8. If the fallback is picked, update the `terrain-3d` scenario "Turning builds nothing" as decision 8 says before going on.

- [x] 5.2 Make the chosen approach permanent in `MapView.svelte`:
  - in 3D relief, the hillshade layer below the region tint, unshaded relief tiles, and no `renderShadeImage` overlay for other maps;
  - with 3D relief off, everything exactly as today.

  Verify the `terrain-3d` scenarios "A turned map is lit from the top-left", "Turning builds nothing" and "Back to the flat map's shading" in e2e tests in `terrain3d.spec.ts`.

- [x] 5.3 Replace `facing` with `aspect` on contour stretches in `facing.ts`, `contours.ts` and `vectorTile.ts` (16 classes of 22.5°). Compute the illuminated paint from `aspect` and the bearing in `contourPaint`, reset on `rotateend`. Verify with:
  - the updated `tiles.test.ts` test "mark each stretch of contour with how its slope faces the light";
  - the existing illuminated-contour e2e check on the flat map;
  - a new e2e check for "Illuminated contours on a turned map".

## 6. Water in tiles and on the map

- [x] 6.1 Add the `rivers`, `lakes` and `seaIce` layers to `buildVectorTile` (design §6), with `edgeId`, `order` and `intermittent` on rivers, and `lakeId`, `kind` and `color` on lakes. Set contour samples inside a lake to its level. Verify with unit tests in `tiles.test.ts`:
  - rivers and lake shores cross tile edges without a seam;
  - sea mouths lie within a tenth of a lattice step of the drawn shore;
  - sea ice is never on land and meets the drawn shore within a tenth of a lattice step;
  - no contour vertex lies inside a lake at level 6.
- [x] 6.2 Make far-zoom contours stop at lakes: `traceContours` sets lake cells to their level. Verify with a unit test for the far-zoom half of "No contours across a lake".
- [x] 6.3 Add the river, lake and sea-ice twins to `DETAIL_TWINS`, and the river twins to the click handler's `queryRenderedFeatures`. Verify in e2e tests in `zoomDetail.spec.ts` that:
  - past the threshold, rivers, lakes and sea ice are drawn from the `detail` source;
  - "Selecting a river up close" holds;
  - "A regenerated world redraws its tiles" holds for rivers.
- [x] 6.4 Give `ElevationGrid` a `lake` array filled from `lakeAt` (design §7). Make `buildDemPixels` and `colourRelief` use it, and remove `flattenLakes`, `snapshot.lakes` and the worker's `lakes`. Verify with:
  - the updated `terrain3d.test.ts` lake tests, now against `lakeAt`;
  - a unit test for "Lakes are not shaded";
  - an e2e test for "No step at a lake shore" with `queryTerrainElevation`.
- [x] 6.5 Make `describePlace` report a lake's level as the elevation and the depth of water there. Verify with an e2e test for "A pin on a lake".

## 7. Docs, screenshots and checks

- [x] 7.1 Take "after" screenshots matching 1.1 under `docs/close-zoom-water/after/` and send before and after boards to the user. Verify by eye that:
  - mouths sit on the shore;
  - plains rivers run smoothly down the middle of their valleys;
  - lakes meet their shores with no step in 3D;
  - sea ice stops at headlands;
  - the turned 3D map is lit from the top-left.

  Tune the constants in design.md decisions 1, 2 and 4 within the spec's bounds if needed.

- [x] 7.2 Run the tile budget test three times and add the medians to `docs/close-zoom-water/performance.md`. Verify that each median passes the test's budget and is at most 10% above its median from 1.2.
- [ ] 7.3 Update `README.md`:
  - the close-zoom paragraph says rivers, lakes and sea ice are detailed, and valleys follow the detailed river with an inner channel;
  - the display paragraph says 3D relief is lit from the screen's top-left;
  - the "Known simplifications" bullet on close-zoom detail keeps only the biome borders between biomes and the stored deltas;
  - the bullet on 3D relief drops the lake step and the north-west light, and states the shading difference between the flat map and 3D if it remains.

  Verify that `npm run check`, ESLint and Prettier (excluding `.claude/worktrees`), `npx vitest run` and the full e2e suite (`CI=1`) all pass.

- [x] 7.4 Run `openspec validate close-zoom-water-and-light --strict`. Verify that it passes.
