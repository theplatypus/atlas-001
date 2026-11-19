# Tasks

## 1. Baseline

- [x] 1.1 Add the relief probe as a unit test helper in `tests/unit/zoomDetail.test.ts`. It gives the median slope, the p90 slope and the relief in a 16 km square at a zoom's level of detail, around a point. Record today's values for the highest stored cell and for a lowland plain in the test output. Take 2D and 3D "before" screenshots at zooms 7.5 and 11.5 over the highest range into the scratchpad. Verify that the probe reproduces the investigation's numbers (about 3 % median slope at zoom 11).

## 2. Mountain field and spectrum

- [x] 2.1 In `detail.ts`, build the mountain field on the stored grid (lowland = minimum over 5×5 cells, prominence, mountainness, combined amplitude) and sample it by B-spline. Verify with unit tests:
  - on plains the amplitude equals today's `0.25·range + 20`;
  - at the highest cell it is at most the prominence;
  - it shows no crease along a stored cell line (the second difference there shrinks as the step squared, not as the step).
- [x] 2.2 Replace the fixed octave weights with per-level plain and mountain weight tables: ratio 0.42; ratio 0.58 while the wavelength is at least 1 km, then 0.42; normalised to sum to at most 1; blended by mountainness per sample. Verify with unit tests:
  - plains give exactly today's elevation at every level;
  - `|detailed − stored| ≤ amplitude` at sampled mountain points at every level.
- [x] 2.3 Add the hybrid multifractal scaling and the stronger ridge lean in mountains. Verify that the "Plains stay plains" test still passes and that plains are unchanged.
- [x] 2.4 Fade each new octave in at half weight at its first level. Verify with the "New detail fades in" unit test: the level 1 vs level 0 RMS over a mountain range, away from rivers, is at most 60 % of the first octave at full weight.
- [x] 2.5 Tune `MOUNTAIN_SHARE` (and the 0.58 ratio if needed) until "Mountains have mountain slopes" passes: median slope at least 20 % and relief at least 800 m in a 16 km square at zoom 11 over the highest range. Also pass "Plains keep gentle slopes" (median under 5 %) and the rewritten "Finer levels add less slope" (plains from level 2; mountains for octaves under 1 km). Verify with the zoomDetail unit tests.
- [x] 2.6 Check river valleys with the new amplitude. Verify that "Rivers run in valleys", "Valleys cut but do not drown" and "No valley at the stored scale" pass, adjusting the depth cap if they do not. Replace the old quarter-range bound test with the new bound test.

## 3. Climate in the detail

- [x] 3.1 Add `summer` (`temperatureSummer`) and `lapseRate` to `DetailSnapshot`. Add `warmestMonth(x, y, elevation)` to `WorldDetail`, with the latitude snowline fallback. Verify with unit tests:
  - at a stored cell centre at level 0 it equals the stored summer temperature;
  - 1,000 m higher it is colder by the lapse rate;
  - without a summer field it is 0 °C at `snowline(lat)`.
- [x] 3.2 Add the summer temperature's digest (`digestField`) to `tileSignature`, and take the lakes from the `water` stage's recorded hash: since `hashArtifact` takes only artifact ids, `hashArtifact(world, GRAPH_LAKES)` always gives 'missing'. Verify with a unit test that re-running the climate with a different lapse rate changes the signature, and that re-running it unchanged does not.

## 4. Relief colours and shading

- [x] 4.1 Add `reliefColour(e, t, slope)` in `fieldImage.ts` and replace the ramp's stops above 2,200 m with rock greys. Verify with unit tests:
  - below 1,200 m the colour equals the old ramp exactly;
  - a gentle slope at −2 °C or colder above 1,600 m is snow, and there is none from 0 °C up;
  - at 15 °C it is not snow;
  - a slope of 1.0 m/m (45°) above the snowline is rock.
- [x] 4.2 Use `reliefColour` in `colourRelief` with `detail.warmestMonth` and the unexaggerated slope. Verify with the tiles unit tests:
  - flat ground keeps its unshaded colour exactly;
  - two summits of equal height on a synthetic snapshot with a cold and a warm half are snow and rock respectively;
  - the seam test still passes.
- [x] 4.3 Retune `reliefExaggeration` (starting at `clamp(2·2^((11−z)/3), 1.5, 20)`; settled at `clamp(3·2^((11−z)/3), 2.5, 20)`, since snow-white relief needs more shading to read). Verify that the shading scenarios in `tests/unit/tiles.test.ts` pass (eases off up close, sunlit not dulled, away stays readable, at most 20× at any zoom), and judge 2D screenshots at zooms 6, 9 and 12 by eye.

## 5. Whole-change checks

- [x] 5.1 Take the "after" 2D and 3D screenshots matching the 1.1 "before" set, and send them to the user. Verify by eye that mountains read as ridges and valleys in 3D at zooms 7.5 and 11.5, with snow on gentle high ground and rock faces.
- [x] 5.2 Run the e2e tile budget test, extended to relief and vector tiles over the highest range at zooms 8 to 14. Verify that each kind's median is at most 50 ms. If vector tiles are over budget, apply the contour mitigation from design.md and re-measure.
- [x] 5.3 Update `README.md`: the close-zoom paragraph (mountain relief, snow and rock by climate), and known simplifications (no drainage finer than stored rivers, latitude snowline fallback). Verify that `npm run check`, `npm run lint`, `npx vitest run` and the full e2e suite all pass.
- [x] 5.4 Run `openspec validate mountain-relief --strict` and verify that it passes.
