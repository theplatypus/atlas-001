# Tasks

## 1. Detail model: fine relief

- [x] 1.1 Change the relief octaves to weight 0.5·0.42^k (design decision 1); verify a unit test in `tests/unit/zoomDetail.test.ts` that the mean slope each level adds over the level before decreases from level 2 to level 10, and that the existing "Plains stay plains", sign-lock and level-0 tests still pass
- [x] 1.2 Add a uniform cubic B-spline sampler to `src/lib/world/detail/bicubic.ts` and sample the amplitude field with it; verify unit tests that it is a convex combination (never outside the stored range) and that its slope is continuous across a cell line, unlike bilinear
- [x] 1.3 Blend the broad octaves towards soft ridges by the mountain weight (decision 2); verify a unit test that added relief stays within the amplitude bound at every level, and that ridging changes nothing where the amplitude is below 120 m

## 2. Detail model: river-guided valleys

- [x] 2.1 Add the non-distributary river lines and their stream orders to `snapshotForDetail`; verify the snapshot still survives `structuredClone` and that its river count matches the world's non-distributary river edges
- [x] 2.2 Build the river segment bucket index in `createWorldDetail`, with columns wrapping on a planet and longitude scaled by cos(latitude); verify a unit test that the nearest-segment distance it gives equals a brute-force search at random points, on a region and on a planet across the antimeridian
- [x] 2.3 Carve valleys by stream order with the V and flat-floor profiles, calm the added relief on floors, fade in by level and cap at 70% (decision 4); verify unit tests that the river line is lower than the ground a valley width away on both sides at level 4+ for rivers of order 2+, that no carved land sample falls below 30% of its uncarved height or below 1 m, and that level 0 is unchanged
- [x] 2.4 Add the optional relief level to `elevation` (decision 6); verify a unit test that `elevation(x, y, level, level - 2)` is at least 1 m wherever `isLand(x, y, level)` and below 0 elsewhere, and that the determinism test (two independent details agree, export unchanged) still passes

## 3. Relief tiles: cartographic shading

- [x] 3.1 Add the relief shading function (slope in metres, zoom exaggeration, four lights, slope darkening, exact 1 on flat ground) to `src/lib/rendering/fieldImage.ts` and use it in `reliefTile.ts`; verify unit tests in `tests/unit/tiles.test.ts` that flat land pixels equal their ramp colour exactly, that one slope is shaded less strongly at zoom 13 than at zoom 7, that a steep south-east-facing slope keeps at least 35% of its colour, and that the existing seam and transparency tests still pass
- [x] 3.2 Have relief and vector tiles gather the river segments within reach of the tile once; verify a planet zoom-14 vector tile and relief tile each still build in under 50 ms in the worker (`window.__atlas001TileTimings()`), and record the measurement in the design

## 4. Contours: generalised and illuminated

- [x] 4.1 Trace close-zoom contours from generalised elevation in `vectorTile.ts`; verify a unit test that no traced positive contour vertex lies at sea by the detailed coast at that level
- [x] 4.2 Split contour chains into runs by quantised facing with a `facing` property, at close zoom (`vectorTile.ts`, from the elevation gradient) and far zoom (`contours.ts`, from the stored field); verify unit tests that a contour round a cone has facing near +1 on its north-west side and near -1 on its south-east side, that consecutive runs share end points, and that the existing contour tests still pass
- [x] 4.3 Add `contourStyle` (plain or illuminated, default plain) to the editor store and a style choice beside the contour interval in `MapLayers.svelte`, and apply the illuminated paint (colour and width by `facing`, round caps) to `contour-line` and its twin in `MapView.svelte`; verify e2e tests that the choice is offered beside the interval, that switching it changes the contour paint at far and close zoom, and that no vector tile is re-requested and the contours source is not re-traced when switching

## 5. Wrap-up

- [x] 5.1 Render a comparison board at zooms 2, 5, 7, 10 and 13 with the implemented functions, retune the exaggeration curve and light weights if needed (keeping the spec's constraints), and record the final values in the design; verify by delivering the board image
- [x] 5.2 Update the README (close-zoom detail paragraph, layers menu, known simplifications: valleys follow stored river lines); verify it matches the specs
- [x] 5.3 Run `npm run check`, `npm run lint`, the full unit and e2e suites and `openspec validate improve-relief-rendering --strict`; all pass
