# Proposal

## Why

The relief skeleton was tuned against one picture: the mountain lab's 47 km square, with the world's relief stretched about 5× to match it (`docs/relief-skeleton/calibration.md`). The lab has no units and is far steeper than any real range, so a good match with it says little about whether the world's mountains look like mountains. Measured in metres, a region's high trunks have a mean slope of about 19° at 131 m sampling, with 14 % of the ground flatter than 5°; real high ranges have 25–35° at 90 m. Stored valleys follow a length–area law with an exponent of 0.63–0.69, against 0.5–0.6 in real basins. Close zoom adds exactly two generations of finer tributaries. With both, a region's mountains hold about 0.34 km of valley per km², which puts valleys about 3 km apart at zoom 14. Real ones are 0.3–0.5 km apart. The relief-skeleton change left the constants and the number of generations as open questions. This change settles them against published geomorphometry.

## What Changes

- **Targets from real ranges.** Each target is a band taken from published measurements of real mountains, and is written as a spec scenario:
  - Hack's law: valley length against the area drained;
  - Horton's bifurcation ratio between valley orders;
  - outlet spacing against the half-width of a range (Hovius);
  - valley density growing with zoom, up to the density at which real channels begin;
  - hypsometry and relief within a window;
  - slope distributions at given sample spacings;
  - valley floor width against the area drained.
- **A calibration harness.** `npm run calibrate` generates region and continent worlds from three fixed seeds, measures every target on them, and prints each value next to its band. It fails when a gated measure falls outside its band. It measures in metres, with no vertical stretch. A unit test runs a fast subset on every test run. The lab comparison stays, as a reference only.
- **Tuned constants.** The floor and wall exponents, the high-ground share `a`, the depth share D, `A_store` and the strike alignment are tuned until the bands are met. The chosen values and the measures before and after are recorded.
- **A variable number of finer tributary generations.** This replaces "at most two":
  - a new generation is added from the level at which the previous one's valleys lie 40 screen pixels apart, the rule that already starts the first one;
  - generations stop once they would lie less than about 0.4 km apart, about twice the length of a real hillslope. Finer drainage is left to the finishing erosion, whose 150 m grid holds gullies down to about that spacing.

  The number of generations then depends on the world's skeleton spacing and the zoom. The design estimates three to five at zoom 14 and beyond, with more on coarser skeletons. The harness measures the actual count.

- **No new stored data.** The skeleton stage and the saved document keep their shape. Worlds regenerate with new mountain relief because the constants change.
- **BREAKING:** every world gets different mountain relief, valleys and mountain rivers when regenerated. Anchor and valley ids are kept where `A_store` is unchanged.
- **Not in this change:**
  - performance work. The planet stays over its 5 s budget, as today, and is the subject of a later change;
  - external elevation data. No DEM is downloaded or bundled, and reference values are cited in the design;
  - new parameters in the editor.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `relief-skeleton`:
  - the stored valley tree and the skeleton's elevation match real ranges: Hack's law, bifurcation ratio, outlet spacing, local relief, hypsometry and valley floor widths;
  - a calibration report measures them on generated worlds.
- `zoom-detail`:
  - the number of finer tributary generations follows the level and stops at the hillslope scale, instead of a fixed two;
  - valley density grows with zoom up to real channel densities;
  - mountain slopes at close zoom match real ranges.

## Impact

- **New code:**
  - `src/lib/world/skeleton/geomorphometry.ts`: pure measuring functions shared by the harness and the tests;
  - `scripts/calibrate.ts` and an `npm run calibrate` script.
- **Changed code:**
  - `skeleton/evaluate.ts`: constants (`FLOOR_EXPONENT`, `WALL_EXPONENT`, `HIGH_SHARE`, `CREST_KNEE`, the `TRIBUTARY_*` constants), and `tributariesOf` growing generations on demand up to a depth;
  - `skeleton/relief.ts` (`DEPTH_SHARE`), `skeleton/generate.ts` (`STORE_POINTS`), `skeleton/types.ts` (the strike alignment default);
  - `detail/detail.ts`: the generation levels from the spacing rule, replacing the fixed `tributaryShare(level, 1 | 2)`;
  - `scripts/calibrate-relief.ts`: kept for the lab panel, pointed at by the new report.
- **Tests:** `tests/unit/geomorphometry.test.ts` (new), and the finer-tributary tests in `tests/unit/zoomDetail.test.ts` for any number of generations.
- **Docs:** `docs/relief-skeleton/calibration.md` gains a real-world section, with before and after screenshots and the reference values. The README describes the calibration.
- **Budgets:**
  - region 1 s and continent 2 s must still hold where they held before (on the reference machine they already missed before this change; that is left to the later performance work);
  - the planet, over budget today, must not slow by more than 5 %;
  - the tile budget in `tests/e2e/terrain3d.spec.ts` (median 300 ms for relief and elevation tiles, 120 ms for vector tiles) must still hold with the extra generations.
