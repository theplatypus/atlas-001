# Tasks

## 1. Drainage

- [x] 1.1 In `priorityFlood`, raise a filled cell to the next 32-bit height when the epsilon does not raise it. Verify with a unit test that every cell of a wide, high hollow reaches the sea at epsilon 0 and 1e-6, and that the test fails without the fix.
- [x] 1.2 Verify with `npm run hashes` that default worlds are unchanged.

## 2. Texts and placement

- [x] 2.1 Correct the summaries, the code comments on maximum depth and the arid boundary, and the "fjord" alias. Verify with `paramSpecs.test.ts` (length, uniqueness).
- [x] 2.2 Move border points to Land & sea, with its wiki section. Verify with `paramLayout.test.ts` and `wiki.test.ts`.
- [x] 2.3 Test the depth limit with no trenches, and that trenches go below it by at most the trench depth.

## 3. Checks

- [ ] 3.1 `npm run check`, lint, the unit suite, and the panel and wiki e2e tests. `openspec validate fix-parameter-mismatches --strict`.

> 1.1: at epsilon 0 the default world left 352 of its 17,071 land cells with no way down. The new test fails on both epsilons without the fix.
> 1.2: hashes identical on every preset and seed.
> 2.3: with default settings trenches pass the maximum depth on 0.1 to 0.7% of the sea cells of continents and planets, down to 5,715 m for 4,200 m.
> 3.1: check, lint on `src`, `tests` and `scripts`, and the panel and wiki e2e tests (12) pass. Unit suite: 822 of 827, the five failures all timeouts or time limits under load. Run one file at a time, all pass but the region time budget, which sits at its limit with or without this change. Left unchecked for it.
