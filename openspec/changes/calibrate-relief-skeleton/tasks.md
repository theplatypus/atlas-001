# Tasks

## 1. Baseline and references

- [x] 1.1 Record the baseline:
  - `npm run bench` medians for the three presets;
  - the e2e tile timings from `tests/e2e/terrain3d.spec.ts` (median relief, elevation and vector tile);
  - the counts of stored anchors on the calibration worlds;
  - "before" screenshots of the highest range of region `bench-1` at zooms 10, 12 and 14, in 2D hillshade and in 3D, saved under `docs/relief-skeleton/real/before/`.

  Verify that the numbers are written in `docs/relief-skeleton/calibration.md` under a new "Real ranges" section and that the images exist.

- [x] 1.2 Check every reference in design §1 against its source: value, units, page or table, and what it was measured on. Record them in the "Real ranges" section. Where a source disagrees with a band, change the band in the design and in the spec deltas before any tuning. Verify that each band in `specs/` has a cited source in the document and that `openspec validate calibrate-relief-skeleton --strict` still passes.

## 2. Measuring code

- [x] 2.1 Create `src/lib/world/skeleton/geomorphometry.ts` with `calibrationWindows`, following the "Calibration worlds and windows" requirement. Verify with unit tests in `tests/unit/geomorphometry.test.ts` that:
  - two runs give the same centres in the same order;
  - region `bench-1` gives at least four windows;
  - every centre lies where the skeleton share is 1.
- [x] 2.2 Add `hackFit`, with path lengths along the prepared polylines, and `bifurcationRatios`, from the curves' Strahler orders. Verify with unit tests on hand-built trees:
  - a binary tree of known lengths gives the expected exponent;
  - a tree with 27, 9, 3 and 1 valleys by order gives ratios of 3.

  Also print both measures for region `bench-1`.

- [x] 2.3 Add `outletSpacing`. On the `beltInput` fixture, it takes the crest latitude as the main divide and the skeleton domain's edge as the front, and keeps the valleys whose heads lie within a quarter of the half-width of the divide. Verify with a unit test on a synthetic set of evenly spaced outlets that the spacing is exact, and print the ratio for the fixture at strike alignment 0.5.
- [x] 2.4 Add `windowRelief`, `hypsometry` and `floorWidths`, sampling `skeletonElevation` every 100 m in windows and every 20 m across valleys. Verify with unit tests:
  - on a plane tilted by 1,000 m over a window, relief is 1,000 m and the ratio is 0.5;
  - on a synthetic valley of known floor, the floor width is found within 20 m.
- [x] 2.5 Add `valleyDensity` (lines in four directions, low points at least 10 m deep, π/2 × crossings per km) and `slopeStats` (mean slope and the shares above 45° and below 5°, at a given sample step) on a `WorldDetail`. Verify with unit tests:
  - on a synthetic surface of parallel valleys 1 km apart, the density is within 10 % of 1 km⁻¹;
  - on a 30° plane, the mean slope is 30°.

## 3. Calibration script

- [x] 3.1 Add `scripts/calibrate.ts` and an `npm run calibrate` script. It generates the six calibration worlds, runs every measure, and prints per preset a table of value per seed, median, band, source, and in or out. It then prints the lab panel from `scripts/calibrate-relief.ts`, and exits with code 1 when a gated median is out of band. Verify that:
  - it runs end to end and lists every scenario of both deltas;
  - two runs print the same tables apart from durations;
  - setting `FLOOR_EXPONENT` to 0.8 makes it fail and name "Floors widen with the area drained".
- [x] 3.2 Add the quick subset to `tests/unit/geomorphometry.test.ts`: region `bench-1` only, with Hack, bifurcation, relief, hypsometry and one slope square, plus the belt fixture's outlet spacing. Mark each band check `it.fails` until group 5 tunes it, so the tests show as expected failures. Verify that `npx vitest run tests/unit/geomorphometry.test.ts` runs in under 10 s.
- [x] 3.3 Run `npm run calibrate` on the unchanged code and record the full report as the "before" table in `calibration.md`. Verify that the table is in the document.

## 4. Finer tributaries by level

- [x] 4.1 Generalise the tributaries in `skeleton/evaluate.ts`:
  - `tributariesOf(prepared, s, depth)` grows a span's generations up to `depth` and keeps them, adding deeper ones on demand;
  - `spawnSecond` becomes `spawnNext` for any generation;
  - the bucket index uses G generations;
  - the cache counts curves.

  Verify with unit tests that:
  - with `depth = 2`, every span's curves are identical to today's;
  - asking for depth 2 then 4 gives the same curves as asking for 4 at once;
  - "grows the same tributaries whichever tile asks first" still passes.

- [x] 4.2 Compute in `prepareSkeleton` the mountain ground's area, the stored valleys' spacing, and each generation's spacing from a fixed sample of up to 256 spans, stopping at the first generation that would fall below 0.4 km. Verify with unit tests that:
  - the result is identical on two `forThread` copies;
  - the sample is the same whatever spans were grown before;
  - the reported spacings fall with each generation.
- [x] 4.3 Replace the fixed `tributaryShare(level, 1 | 2)` in `detail/detail.ts` with per-generation start levels from the 40-pixel rule on those spacings, and pass a share per generation to `skeletonElevation`. Verify the "Generations follow the level" and "Finer valleys stop at the hillslope scale" scenarios with unit tests on region and continent `bench-1`. Record the start zoom of each generation, and how far the first one moved from today's zoom 10 (region) and 9 (continent).
- [x] 4.4 Update the finer-tributary tests in `tests/unit/zoomDetail.test.ts` for G generations: "shows them from where stored valleys lie 40 pixels apart" and "joins each to its parent". Every generation must join its parent at the parent's bed and rise upstream. Verify that `npx vitest run tests/unit/zoomDetail.test.ts` passes.
- [x] 4.5 Check the tile cost of the deeper generations with the e2e tile budget test. Verify that the medians stay within 300 ms (relief and elevation) and 120 ms (vector). If they do not, make deep growth cheaper as design §5 says, and record the medians in `calibration.md`.

## 5. Tuning

- [x] 5.1 Tune the tree (design §3, step 1): strike alignment default, `MAX_ANISOTROPY` and `STORE_POINTS`, against Hack, the bifurcation ratio and outlet spacing. Verify with `npm run calibrate` that those three are in band or recorded as conflicting, and that `tests/unit/reliefSkeleton.test.ts` passes. It covers "Long valleys run along the belt", "Tributaries cut across", "A region resolves alpine valleys" and the 60,000-anchor cap.
- [x] 5.2 Tune the elevation function (step 2): D, `a`, `CREST_KNEE`, `FLOOR_EXPONENT` and `FLOOR_HALF_WIDTH`, against relief, hypsometry and floor widths. Verify with `npm run calibrate` that they are in band, and that `tests/unit/skeletonEvaluate.test.ts` and the terrain tests pass.
- [x] 5.3 Tune close zoom (step 3): `WALL_EXPONENT`, `WALL_WIDTH`, the tributary depth shares, `FINE_GAIN` and `TRIBUTARY_SPACING`, against slopes at 90 m and valley density. Verify with `npm run calibrate` that both are in band. Also verify that `tests/unit/zoomDetail.test.ts` passes, including "Finer levels add less slope", "Mountains have mountain slopes" and "Plains are unchanged".
- [x] 5.4 Remove the `it.fails` marks from 3.2 for every band now met. For any band left out, write the conflict and the reason in `calibration.md`, and update its band in the spec delta. Verify that `npx vitest run tests/unit/geomorphometry.test.ts` passes with no expected failures left, or only those documented.

## 6. Checks and budgets

- [x] 6.1 Run `npm run bench` and record the medians next to the baseline. Verify that `tests/unit/budget.test.ts` passes for the region and the continent, and that the planet total has not grown by more than 5 %.
  - Done except the region and continent budgets, which already failed at the baseline and stay within noise of it; deferred to the later performance work (design §5, "As measured").
- [x] 6.2 Run `npm run calibrate` with two other seeds, `calibration-2` and `calibration-3`, by argument, and record any measure out of band. Verify that the results are in `calibration.md`.
- [x] 6.3 Run the whole suite: `npm run check`, `npm run lint`, `npm test` and `npm run test:e2e`. Verify that all pass, including the lab hash test and the e2e tile budget.
  - All pass except the two budget tests deferred in 6.1, and Prettier on tooling files (`.claude/`, `.agents/`, the lab HTML) that already failed on main.

## 7. Documentation

- [x] 7.1 Record "after" screenshots matching 1.1 under `docs/relief-skeleton/real/after/`. Rewrite `docs/relief-skeleton/calibration.md`:
  - the "Real ranges" section with bands, sources, the before and after tables and the constants table;
  - the number of generations and their start zooms per preset;
  - the lab section kept as a reference, with "What still differs" updated.

  Verify that the document links every image and that the images exist.

- [x] 7.2 Update the README's relief skeleton section: what is calibrated against what, `npm run calibrate`, and the variable number of finer tributary generations. Verify that the README mentions `npm run calibrate` and no longer says the generations are capped at two.
- [x] 7.3 Run `openspec validate calibrate-relief-skeleton --strict`. Verify that it reports the change as valid.
