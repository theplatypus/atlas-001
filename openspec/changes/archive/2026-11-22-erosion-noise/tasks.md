# Tasks

## 1. Baseline

- [x] 1.1 Record a plains reference from today's code: detailed elevation at 300 land points where the mountain field is 0, at levels 1 to 9, on a region and a planet, stored as `tests/unit/fixtures/plainsDetail.json`. Verify the fixture test passes on unchanged code.
- [x] 1.2 Take "before" screenshots at zooms 7, 9 and 11, in 2D and 3D, on a region and a planet, with the scratchpad shots script. Record today's tile medians: relief 44.7 ms, DEM 28.2 ms, vector 15.8 ms. Verify that the images and numbers are saved in the scratchpad.

## 2. Gullies (parked)

- [x] 2.1 Build gully octaves steered by the analytic slope of the coarser relief, measure them, and park them on `parked/erosion-gullies` with the reasons. Mountain samples cost 4×, DEM tiles reached a 97 ms median, and crack-like lines followed valley axes. Verify that the branch holds the work and that `organic-elevation` has none of it.

## 3. Calm stored valleys

- [x] 3.1 In `reliefFields`, add the `around` field (the mean stored height within two cells) and the `reach` field (how far that mean stands above the lowland, at least 300 m). Add `storedValley` and `valleyCalm`, and multiply the fine relief by the calm factor where the mountain field is above 0. Verify with the synthetic narrow-range unit test (valley floor `v > 0.9`, crests 0, plains factor 1) and with the plains fixture test.
- [x] 3.2 Add "Stored valleys are calm" and tune `VALLEY_DEPTH`, `VALLEY_CALM` and `VALLEY_MOUNTAIN`: the valley/ridge RMS of the relief added at level 5 is at most 0.5 on `zoom-detail-range` and on a planet. Verify with the unit test: 0.27 and 0.24.
- [x] 3.3 Re-run the existing zoom-detail scenarios: creases along cell lines, mountain slopes, plains slopes, finer levels, fade-in, rivers in valleys, glacial troughs, valleys that do not drown, level 0, the amplitude bound and determinism. Verify with `npx vitest run tests/unit/zoomDetail.test.ts`.

## 4. Whole-change checks

- [x] 4.1 Take the "after" screenshots matching 1.2 and send the before/after board to the user. Verify by eye that stored valleys read as calmer floors between rough ridges at zooms 7 to 11.
- [x] 4.2 Run the e2e tile budget test over the highest range. Verify that the relief, vector and DEM medians are each at most 50 ms.
- [x] 4.3 Update `README.md`:
  - the close-zoom relief paragraph: calm stored valleys;
  - the known simplifications: no gullies yet.

  Remove the temporary shots spec. Verify that `npm run check`, ESLint and Prettier (excluding `.claude/worktrees`), `npx vitest run` and the full e2e suite (`CI=1`) all pass.

- [x] 4.4 Ask the user before withdrawing downslope-relief. On a yes:
  - remove `openspec/changes/downslope-relief/`;
  - drop the `downslope-relief WIP` stash entry, found again by its message.

  Verify with `git stash list` and `openspec list`.

- [x] 4.5 Run `openspec validate erosion-noise --strict`. Verify that it passes.
