# Tasks

## 1. Measure

- [x] 1.1 Add a unit-test helper that lists pairs of reaches meeting away from a shared node, and self-crossings, across the antimeridian too. Verify on hand-made lines (crossing, touching, shared stretch, loop, shared end) and that it finds 6, 8 and 62 pairs on the `bench-1` region, `zoom-detail` region and `bench-1` continent before any fix. _(It did, and 470 on the planet. The counts need the old generator, so they are not a kept test.)_

## 2. Fix the lines

- [x] 2.1 Place a junction in every sea or lake mouth cell with several inflows, and let only its biggest inflow build a delta (design §2, §5). Verify with the scenario "Rivers joining at the shore" and that no mouth of the `bench-1` continent has more than one inflow.
- [x] 2.2 Limit meanders by the room to other rivers (design §3). Verify with "Bigger rivers meander more" and that no pair of the `bench-1` region first meets when meanders are added.
- [x] 2.3 Add the pass that ends each river where it first meets another, in its own module (design §1, §4). Verify with unit tests on small hand-made networks: two rivers at one node, three at one node, a river meeting the reach below its confluence, a loop, and two rivers that never join.
- [x] 2.4 Set ids, elevation, discharge, accumulation and order of moved and new confluences, and share nodes between close joins (design §6). Verify with "Moved confluences stay downhill", a valid DAG, no more reaches under 0.05 cell than today, and `riverEdits.test.ts`. _(At most 3 on the tested regions and continents, as before.)_
- [x] 2.5 Draw delta branches off the channel as drawn (design §5). Verify with "Branches reach the sea" and "Branches keep clear of rivers". _(5, 5 and 12 deltas on the continents, as designed. Two second branches found no clear way on a free side and are dropped.)_

## 3. Check

- [x] 3.1 Add the "No crossings" tests for both regions, the three continents and the planet, and "Two rivers down one valley".
- [ ] 3.2 Compare `npm run bench` before and after: every preset stays within its budget. _(Compared, but the budgets are not shown: on this machine the code before the change misses them too. Old to new: region 1,542 to 1,571 ms, continent 2,285 to 2,313, planet 7,711 to 7,959, of which the river stage 828 to 1,120.)_
- [x] 3.3 Compare `npm run hashes` before and after: only the river stage and what reads it change. _(Only `rivers.rivers`, on all nine worlds.)_
- [x] 3.4 Look at the map before and after, at a valley confluence, a shared mouth and a delta, and keep the screenshots.
- [x] 3.5 Update the README's rivers section. Run `npm run check`, lint, the unit suite and the river e2e tests, and `openspec validate join-rivers-where-they-meet --strict`.

## 4. Tests changed because rivers moved

- `water.test.ts`: a delta's channel is followed to the sea past a junction, where a smaller river joins it.
- `skeletonEdits.test.ts`: a side valley's river may meet the main one up to two floor half-widths above the valley's mouth, where the two channels touch first (1.4 km on `atlas-01`); it was 1 km.
- `worldFile.test.ts`: the recipe compared is one written by today's generator, not the stored fixture's.
- `plainsDetail.json`: 5 of 300 planet points, all within 0.6 cells of a river, change by up to 8 m, as close zoom carves along the stored lines.
