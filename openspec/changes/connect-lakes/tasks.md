# Tasks

## 1. Pin the defect down

- [ ] 1.1 Add a unit-test helper that counts a lake's side-connected pieces, across the antimeridian on a planet. Verify that it finds one piece in a hand-made square lake and two in a pair touching at a corner, and that a test on the `bench-2` continent fails before the fix.
- [ ] 1.2 Trace where the 277 lake cells of the `bench-3` continent go with the prototype's order (design, Risks). Verify by naming the basins and the reason in this file.

## 2. Connect the lakes

- [ ] 2.1 Fill each basin by spreading from its lowest cell over its sides (design §1, §2). Verify with a hand-made level basin, whose lake is one compact piece of as many cells as its evaporation needs, and with "One body of water".
- [ ] 2.2 Give every other pool of at least 3 cells a lake of its own (design §3). Verify with "Two hollows, two lakes", unique lake ids on the three presets, and the existing tests for outflows and closed basins.

## 3. Check

- [ ] 3.1 Compare `npm run hashes` before and after. Verify that only the water and river stages, and what is drawn from them, change.
- [ ] 3.2 Update the tests and fixtures that hold lakes, listing each and why here. Verify that no requirement was loosened to make one pass.
- [ ] 3.3 Look at `pale-lagoon-63` around 15° W, 28° N at zoom 4 and 10, and at two lakes of the `bench-2` continent, before and after. Keep the screenshots in `docs/connect-lakes/`.
- [ ] 3.4 Update the README's paragraph on `water`. Run `npm run check`, lint, the unit suite, the hydrology e2e tests, the time budgets, and `openspec validate connect-lakes --strict`.
