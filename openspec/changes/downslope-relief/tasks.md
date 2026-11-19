# Tasks

## 1. Prerequisites and baseline

- [ ] 1.1 Check that mountain-relief and add-3d-terrain are archived, so that `openspec/specs/zoom-detail/spec.md` holds mountain-relief's version of "Detailed elevation agrees with the coast". If they are not, stop and ask the user to run `/opsx:archive`. Verify with `openspec validate downslope-relief --strict`.
- [ ] 1.2 Add the orientation measure to `tests/unit/zoomDetail.test.ts`: the mean absolute variation, across and along a given direction, of the relief added at a level over level 0, on a detail without rivers. Record today's across/along ratio on the highest range's flanks (expected about 1) in the test output. Take 2D and 3D "before" screenshots at zooms 7.5 and 11.5 with the scratchpad shots script.

## 2. Orientation field

- [ ] 2.1 In `detail.ts`, build the doubled-angle orientation field on the stored grid (central-difference slope in metres per metre, `o = (g_x² − g_y², 2·g_x·g_y) / |g|`, wrapping on a planet) and sample it by B-spline into `θ`, `strength` and `a = m · smoothstep(0.01, 0.05, strength)`. Verify with unit tests on synthetic height fields:
  - across a straight ridge, `θ` is continuous and points across the ridge on both sides;
  - at a cone's summit, `strength` tends to 0;
  - on a plain, `a = 0`.

## 3. Oriented noise

- [ ] 3.1 Add oriented sampling: on regions, three fixed 2D stretches at 0°, 60° and 120° in a locally isometric frame; on planets, six icosahedron-axis 3D stretches weighted by their tangent effectiveness. Use the cos²(1.5·Δ) kernel, the variance-restoring blend and the soft limit to ±1, with one seeded noise per direction. Verify with unit tests:
  - weights sum to 1 and are smooth in `θ`;
  - with stretch 1 for every direction, the samples' statistics match isotropic noise;
  - samples are identical across the antimeridian on a planet.
- [ ] 3.2 Use it in `fineNoise` for mountain octaves whose wavelength is at least 3 km, with `S_k = 1 + (S_0 − 1)·0.6^k` and `n = n_iso + a·(n_or − n_iso)`, before the ridge transform. Verify that the exact-plains test, the amplitude bound test and the determinism test pass unchanged.

## 4. Tuning and spec scenarios

- [ ] 4.1 Tune `S_0`, its decay and the cutoff until "Ridges run downslope" passes: an across/along ratio of at least 1.8 on the highest range's flanks at zoom 9's level. Also pass "No orientation on flat ground": a ratio between 0.8 and 1.25 on summits and plateaus where `strength` is under 0.5 %. Verify with the zoomDetail unit tests.
- [ ] 4.2 Add "No crease where the slope turns": find stored crest and valley lines (where the gradient flips sign between neighbouring cells) and check that second differences of detailed elevation across them shrink as the step squared. Verify with the unit test.
- [ ] 4.3 Re-run the mountain-relief scenarios ("Mountains have mountain slopes", "Plains keep gentle slopes", "Finer levels add less slope", "New detail fades in", valleys). Adjust only this change's parameters if any fails. Verify with `npx vitest run tests/unit/zoomDetail.test.ts`.

## 5. Whole-change checks

- [ ] 5.1 Take the "after" screenshots matching 1.2 and send the before/after comparison to the user. Verify by eye that, at zooms 7.5 and 9, the highest range reads as ridges and valleys running down from the high ground, without parallel grooves or cross-hatching.
- [ ] 5.2 Run the e2e tile budget test over the highest range. Verify that the relief, vector and DEM medians are each at most 50 ms; if not, apply the mitigations in design.md decision 5 and re-measure.
- [ ] 5.3 Update `README.md`: the close-zoom paragraph (mountain relief runs downslope) and the known simplification on drainage (hollows are elongated, not drained). Verify that `npm run check`, ESLint and Prettier (excluding `.claude/worktrees`), `npx vitest run` and the full e2e suite all pass.
- [ ] 5.4 Run `openspec validate downslope-relief --strict` and verify that it passes.
