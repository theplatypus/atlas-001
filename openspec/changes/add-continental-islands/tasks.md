# Tasks

## 1. Baseline

- [x] 1.1 Save `npm run hashes` output to a file outside the repository, and take `node scripts/screenshots.mjs straits-before` against the dev server. Verify both exist.

## 2. Candidate groups

- [x] 2.1 Create `generation/continentalIslands.ts` with a function that takes the bent region raster (`sources` and the owner index), the region order and the land states, and counts shared cell edges per adjacent region pair and edges with sea per region. Verify with a unit test on a hand-made raster that the counts match a hand count.
- [x] 2.2 Add candidate growth: start from each land region touching the sea, add the neighbour sharing the most edges up to 3 regions, and keep the smallest group whose neck is at most a third of its outline. Verify with unit tests: a one-region peninsula tip is a candidate, an inland region never is, and a lobe that needs two regions is found as two.
- [x] 2.3 Add landmass components and greedy non-overlapping acceptance, sorted by neck share then smallest region id, with the remaining-landmass check against accepted cuts. Verify with unit tests that accepted candidates never share a region, a three-region landmass yields none, and the result does not depend on the order of the graph's nodes.

## 3. Cutting straits

- [x] 3.1 In `landMask.ts`, draw each accepted candidate's number from the seed and cut it when it is below `continentalIslands`. Add `continentalIslands` (default 0.5) and `straitWidth` (default 0.6 world units) to the params, defaults and param specs, with help text. Verify `npm run check` passes and that at 0 the hashes match the baseline.
- [x] 3.2 Seed the strait from cells on the border between each cut group and its landmass, compute one `chamferDistance` in world units, and set `regionLand` to 0 within `max(straitWidth, 2 cells) / 2` on the group's and landmass's cells, before the blur. Verify with a unit test that sea and unrelated land cells are untouched.
- [x] 3.3 Add the separation pass: an 8-connected flood from each cut group, forcing the strait core and then the whole band to sea in both mask and potential while the flood still reaches the mainland. Verify with a unit test at "Region influence" 0.5 and high coast roughness that no cut group is joined to its mainland, and that `potential > 0` exactly where the mask is land.
- [x] 3.4 Report `continentalIslands` in the stage counts and the candidate count in the notes. Verify both appear in the stage provenance for a default world.

## 4. Spec scenarios

- [x] 4.1 Add `tests/unit/continentalIslands.test.ts` covering the spec's scenarios: none at 0, every candidate at 1, cuts at 0.3 kept at 0.6, separation along the whole border, only ends of landmasses, region land states unchanged, and the same cuts from the same seed. Verify they pass.
- [x] 4.2 Add the strait-width scenario: the same world at mask resolutions 512 and 1024, with median strait widths within one coarse cell of each other. Verify it passes.
- [x] 4.3 Check by hand that a land override on a cut island's region narrows its strait without closing it. Add that as a case in `tests/unit/regionLand.test.ts` and verify it passes.

## 5. Tuning and integration

- [x] 5.1 Render default region, continent and planet worlds on the bench seeds with `node scripts/screenshots.mjs straits-after`. Tune the neck threshold and the default amount so large landmasses lose a few ends and straits read as natural coast. Verify by comparing with `straits-before` and noting the chosen constants in the design.
- [ ] 5.2 Run `npm test`, updating only expected values that pin default land masks, each checked against the rendered output. Verify the full suite passes, `tests/unit/budget.test.ts` included. Then run `npm run lint` and `npm run check` and verify both pass.

> 5.2 was left open: the suite passes except `budget.test.ts` (region 1111 ms against 1000, continent 2064 ms against 2000), over budget before this change as well. The budgets were accepted as they stand (2026-12-21).
