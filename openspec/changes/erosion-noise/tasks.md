# Tasks

## 1. Baseline

- [ ] 1.1 Record a plains reference from today's code: detailed elevation at a few hundred points where the mountain field is 0, at levels 1 to 9, on a region and a planet. Store them as a test fixture.
  - Read the `downslope-relief WIP` stash entry (`25e2c81`) with `git stash show -p` and copy its directional measure into `tests/unit/zoomDetail.test.ts`.
  - Log today's across/along ratio on the highest range's flanks; about 1 is expected.
  - Verify the fixture test passes on unchanged code.
- [ ] 1.2 Take "before" screenshots at zooms 7, 9 and 11, in 2D and 3D, on a region and a planet, with the scratchpad shots script. Record today's relief and DEM tile medians from the e2e budget test. Verify that the images and numbers are saved in the scratchpad.

## 2. Gradients

- [ ] 2.1 In `noise.ts`, add 2D and 3D simplex variants that also write their gradient. Verify with unit tests:
  - their values equal `createNoise2D` and `createNoise3D` exactly;
  - their gradients match central finite differences to 1e-6.
- [ ] 2.2 In `surfaceNoise.ts`, add `rawEachWithGradient`, with gradients in units per metre east and north, on regions and planets. Verify with unit tests:
  - the gradients match finite differences in metres;
  - on a planet, the gradients are continuous across the antimeridian.
- [ ] 2.3 In `bicubic.ts`, add `sampleBicubicGradient`. Verify that it matches finite differences of `sampleBicubic` on a synthetic field.

## 3. Stored-valley field

- [ ] 3.1 In `reliefFields`, add the valleyness field: the position index over 2 cells, normalised by prominence, mapped by `VALLEY_DEPTH`. Multiply the mountain amplitude by `1 − m·v·(1 − VALLEY_CALM)`. Verify with unit tests:
  - a synthetic V valley gets `v` near 1 on its floor and 0 on its crests;
  - plains keep their amplitude exactly.

## 4. Gully octaves

- [ ] 4.1 Add the gully kernel (`src/lib/world/detail/gullies.ts`): phacelle-style stripes with hashed phases on a 2D isometric lattice (region) or a 3D lattice (planet), the variance-restoring blend, the soft limit and the derivative. Verify with unit tests:
  - values stay within −1 to 1;
  - stripes vary across the given direction and are nearly constant along it;
  - results are identical across the antimeridian.
- [ ] 4.2 In `fineNoise`, accumulate the surface beneath and its gradient, from the stored height gradient and the octaves before. Blend gully octaves in the band `GULLY_FROM` to `GULLY_TO` by `s_k`. Keep the isotropic path, untouched, when the mountain field is 0. Verify:
  - the plains fixture from 1.1 is bit-identical;
  - the amplitude bound and determinism tests pass.

## 5. Spec scenarios and tuning

- [ ] 5.1 Add "Gullies run downslope" (an across/along ratio of at least 1.5 for the gully band's added relief at level 7 on flanks) and "Gullies branch" (more than 30° from the stored downslope in at least 25 % of places). Tune `GULLY_FROM`, `GULLY_TO`, `SLOPE_FROM`/`SLOPE_TO` and the gully ridge lean until both pass, on a region and a planet. Verify with `npx vitest run tests/unit/zoomDetail.test.ts`.
- [ ] 5.2 Add "Stored valleys are calm": the RMS of the added relief at level 5 in the bottom quarter of the position index is at most half that in the top quarter, on mountain cells away from rivers. Tune `VALLEY_DEPTH` and `VALLEY_CALM`. Verify with the unit test.
- [ ] 5.3 Add "Gullies leave no crease": second differences shrink as the step squared on flanks, on summits, and across stored crest and valley lines. Verify with the unit test.
- [ ] 5.4 Re-run the existing scenarios: mountain slopes, plains slopes, finer levels, fade-in, rivers in valleys, glacial troughs, valleys that do not drown, and level 0. Adjust only this change's parameters if any fails. Verify that `npx vitest run tests/unit/zoomDetail.test.ts` passes.

## 6. Whole-change checks

- [ ] 6.1 Take the "after" screenshots matching 1.2 and send the before/after board to the user. Verify by eye, with the user, that at zooms 7 to 11 ranges read as branching gullies down from the crests, with calm stored valleys, and no combs or corrugation. If they read as corrugation, switch to the jittered Gaussian kernel (design decision 2) and repeat 5.1.
- [ ] 6.2 Run the e2e tile budget test over the highest range. Verify that the relief, vector and DEM medians are each at most 50 ms. If not, apply design decision 5's mitigations in order and re-measure.
- [ ] 6.3 Update `README.md`:
  - the close-zoom relief paragraph: gullies and calm stored valleys;
  - the known simplifications: gullies are not a drainage network.

  Verify that `npm run check`, ESLint and Prettier (excluding `.claude/worktrees`), `npx vitest run` and the full e2e suite (`CI=1`) all pass.
- [ ] 6.4 Ask the user before withdrawing downslope-relief. On a yes:
  - remove `openspec/changes/downslope-relief/`;
  - drop the `downslope-relief WIP` stash entry, found again by its message.

  Verify with `git stash list` and `openspec list`.
- [ ] 6.5 Run `openspec validate erosion-noise --strict`. Verify that it passes.
