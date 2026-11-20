# Tasks

## 1. Baseline and shared pieces

- [x] 1.1 Record the baseline on the erosion-only terrain:
  - lakes above 1000 m on the seeds `bench`, `zoom-detail-range` and `terrain`, and on a planet;
  - the U-index of river valleys;
  - height stage times on a region and a planet;
  - "before" screenshots at zooms 5, 7 and 9, and in 3D, on a region and a planet.

  Verify that the numbers and images exist.

- [x] 1.2 Move the snowline formula into a shared helper used by `detail.ts`, and move erosion's routing (fill, receivers, flood order, step lengths) into a shared module used by `erosion.ts`. Verify that `npx vitest run` passes unchanged (zoomDetail climate tests, erosion scenarios).

## 2. Glaciation

- [x] 2.1 Add `glaciation` to `HeightParams` (optional, absent = 0), to the height step (default 1, range 0–3, help text), and to the serializer's load migration. Verify with the paramSpecs and serialization unit tests (missing → 0, new world → 1).
- [x] 2.2 Implement `glaciateHeight` (design decisions 2 and 3):
  - routing, then mass balance and ice flux with melt;
  - floor lowering by `√q`, bounded by the maximum overdeepening, with the lip uncarved;
  - widening with the U profile;
  - the lowland fade, the floor, and the sea untouched.

  Call it after `erodeHeight` in `computeHeight`. Verify with unit tests:
  - only lowers, above sea, sea identical;
  - 0 or absent equals erosion-only;
  - a range capped below the snowline is unchanged;
  - region statistics come from the final field.

- [x] 2.3 Calibrate the constants against the terrain scenarios on the three region seeds and a planet:
  - glaciated valley floors lowered by a median of at least 200 m;
  - more lakes than without glaciation, at least one in a basin the ice lowered;
  - no change below 200 m;
  - summits within 10% of the maximum elevation.

  Verify with these scenarios as unit tests in `tests/unit/terrain.test.ts`.

- [x] 2.4 Add the glaciation strength to the detail snapshot, and trough profiles to `valleys.ts` (design decision 7): glacial weight per segment from the stored floor and the latitude snowline, widening, a broader floor, and U walls. Verify with zoomDetail unit tests:
  - a glaciated valley is at least 1.5 times as wide, and the rise at a third of its half-width is at most 15% of the rise at its edge;
  - with glaciation 0, valleys are unchanged;
  - the existing valley, coast and determinism tests pass.

## 3. Whole-change checks

- [x] 3.1 Measure the height stage time on a region and a planet against the budgets (300 ms and 3 s added). Apply the design's mitigations if over, and report the numbers.
- [x] 3.2 Run the whole unit suite. Update any test that pinned a value glaciation moves on purpose, and name it in the apply summary. Verify that `npx vitest run` passes.
- [x] 3.3 Take the "after" screenshots matching 1.1 and send the comparison to the user. Verify by eye that:
  - ranges show deepened main valleys at zooms 5 to 7, and troughs with flat floors at zooms 8 to 10;
  - lakes lie in basins in and at the foot of glaciated ranges;
  - there is no rash of tiny pits or one-cell holes.
- [x] 3.4 Update `README.md`: the height paragraph (glaciers, "Glaciation", the latitude snowline) and the known simplifications (snowline from latitude, no moraines or fjords, lakes at least three stored cells). Update `design.md` with the calibrated constants and the measured times. Verify that `npm run check`, ESLint, Prettier, `npx vitest run` and the full e2e suite (`CI=1`) pass.
- [x] 3.5 Run `openspec validate glacial-erosion --strict` and verify that it passes.
