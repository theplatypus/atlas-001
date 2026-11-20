# Tasks

## 1. Setup and baseline

- [x] 1.1 Install dependencies in the `organic-elevation` worktree (`npm ci`). Verify that `npm run check` and `npx vitest run` pass there before any change.
- [x] 1.2 Record the baseline:
  - height and flow stage times on a region and a planet, from the pipeline's step timings;
  - "before" relief screenshots at zooms 5, 7 and 9, and in 3D, on a region and a planet, into the scratchpad.

  Verify that the numbers and images exist.

## 2. Shared routing

- [x] 2.1 Refactor `computeFlow.ts` into exported pieces: priority-flood fill (with flood order), D8 receivers (with the wander jitter and seed), and accumulation with optional per-cell weights. `computeFlow` keeps calling them. Verify that the hydrology, water and rivers unit tests pass unchanged, and add a unit test that `computeFlow`'s outputs are bit-identical to a copy of the pre-refactor kernel kept in the test.

## 3. Erosion

- [x] 3.1 Add the `erosion` parameter to `HeightParams` (optional, absent = 0) and to the height step: default 1, range 0–3, with help text. Verify with the paramSpecs unit test and `npm run check`.
- [x] 3.2 Implement the implicit stream-power pass (design decisions 2, 3 and 5):
  - routing re-run each step, accumulation of cell areas in m², distances in metres;
  - lowering only above the receiver, sea cells untouched, land clamped to `[min(h₀, 1 m), h_before]`.

  Run it in `computeHeight` after the terrain is built, then compute region statistics from the eroded field using the first pass's site attribution. Verify with unit tests:
  - erosion only lowers, land stays above 0, sea is unchanged;
  - erosion 0 and absent give the uneroded field exactly;
  - region statistics match the eroded field;
  - worker-style and inline calls give identical output.

- [x] 3.3 Calibrate the `K · Δt` constant and the step count `N` against the spec scenarios on the default region:
  - valleys lowered at least three times as much as divides;
  - at least 80% of river cells in valleys, and more than without erosion;
  - plains within 30 m;
  - the highest peak within 10% of the maximum elevation.

  Verify with these scenarios as unit tests in `tests/unit/terrain.test.ts`, also passing on a planet.

## 4. Downstream and spec checks

- [x] 4.1 Run the whole unit suite. For each test that pinned a number erosion changes on purpose (river placement, lake counts, detail amplitudes), update it and note why in the apply summary. Verify that `npx vitest run` passes.
- [x] 4.2 Add "Nothing more is saved": serialize a world with erosion on and off, and compare their field ids and the height field's size. Verify with the serialization unit test.
- [x] 4.3 Measure the height stage time on a region and a planet against the budgets: at most 400 ms and 6 s added. If over, apply the mitigations in design.md's risks in order, re-measure, and report the numbers either way.

## 5. Whole-change checks

- [x] 5.1 Take the "after" screenshots matching 1.2 and send the before/after comparison to the user. Verify by eye that:
  - ranges show branching valleys and ridges;
  - rivers run at valley floors;
  - plains look as before;
  - no one-cell grooves show at zooms 5 to 9 (otherwise apply design.md's smoothing mitigation).
- [x] 5.2 Update `README.md`: the terrain paragraph (rivers carve the stored elevation, the "Erosion" parameter) and the known simplifications (no sediment deposition, drained area rather than rainfall). Verify that `npm run check`, ESLint and Prettier (excluding `.claude/worktrees`), `npx vitest run` and the full e2e suite pass.
- [x] 5.3 Run `openspec validate stored-erosion --strict` and verify that it passes.
