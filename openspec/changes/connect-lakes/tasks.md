# Tasks

## 1. Pin the defect down

- [x] 1.1 Add a unit-test helper that counts a lake's side-connected pieces, across the antimeridian on a planet. Verify that it finds one piece in a hand-made square lake and two in a pair touching at a corner, and that a test on the `bench-2` continent fails before the fix. (Done: `helpers/lakePieces.ts` and `connectedLakes.test.ts`. With the old kernel its world tests fail on every preset, and so did the hand-made basins.)
- [x] 1.2 Trace where the 277 lake cells of the `bench-3` continent go with the prototype's order (design, Risks). Verify by naming the basins and the reason in this file. (Done. No pool is lost, and it is not the order: on the same rain, the old and new orders keep 1,495 and 1,490 cells. It is the rain. The climate foresees lakes with this same kernel, so its rain moves. The closed lake at 19° W, 37° N, 1,242 cells, then receives 1,385 instead of 1,075, overflows, cuts its rim and is left as three pools of 412, 409 and 102: 319 cells fewer. The lake at 6° E, 3.5° N turns fresh the same way and gains 47. A lake of 4 cells at 18° E, 17° N, joined only at a corner, goes.)

## 2. Connect the lakes

- [x] 2.1 Fill each basin by spreading from its lowest cell over its sides (design §1, §2). Verify with a hand-made level basin, whose lake is one compact piece of as many cells as its evaporation needs, and with "One body of water". (Done, with ties going to the nearest cell and the start in the broadest of the lowest places: design §1.)
- [x] 2.2 Give every other pool of at least 3 cells a lake of its own (design §3). Verify with "Two hollows, two lakes", unique lake ids on the three presets, and the existing tests for outflows and closed basins. (Done. The pool at the basin's exit stands for it, or else the biggest. The outflow check failed on two worlds, so `steps/rivers.ts` now asks whether a lake is fresh.)

## 3. Check

- [x] 3.1 Compare `npm run hashes` before and after. Verify that only the lakes and what depends on them change: the rainfall the climate works out from foreseen lakes, with the biomes and the regions' climate, then water and rivers. (Done, on nine worlds. The task first expected the water and river stages alone; the design's Risks say why that was wrong. With "Conserve moisture" off, as in the four saved recipes, it is so.)
- [x] 3.2 Update the tests and fixtures that hold lakes, listing each and why here. Verify that no requirement was loosened to make one pass. (Done:

  - `savedWorlds.test.ts` and its fixture `before-physical-processes.json`: 19 hashes of the four recipes, all of lakes, discharge or rivers, recorded again. The recipes now also report the water stage as different.
  - `water.test.ts`, "makes freshwater lakes, saline lakes and salt flats": it expected an outflow of every fresh lake. Further pools of a basin have none, so it now asks it of those whose inflow is counted. This follows the change to the "All three kinds" scenario.)

- [x] 3.3 Look at `pale-lagoon-63` around 15° W, 28° N at zoom 4 and 10, and at two lakes of the `bench-2` continent, before and after. Keep the screenshots in `docs/connect-lakes/`. (Done: `docs/connect-lakes/`. The zoom 10 view is at 16.5° W, 28.5° N, where both shores are in sight.)
- [x] 3.4 Update the README's paragraph on `water`. Run `npm run check`, lint, the unit suite, the hydrology e2e tests, the time budgets, and `openspec validate connect-lakes --strict`. (Done: 1,122 unit tests, and all 106 end-to-end tests rather than the hydrology ones alone. Two 3D tests timed out in the full run, on a machine at a load of 160, and passed with the rest of their file afterwards. The budgets pass too.)
