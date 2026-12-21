# Tasks

## 1. Baseline

- [x] 1.1 Take `node scripts/screenshots.mjs panel-before` against the dev server, and save `npm run hashes` output to a file outside the repository. Verify both exist. The hashes must not change in this change, since no key, value or default moves.

> 1.1: `screenshots.mjs` only takes terrain shots into `docs/relief-skeleton/`, so the panel shots (bench-1 region, the panel closed and with Elevation and Climate open) came from a throwaway Playwright script, saved outside the repository with the hashes.

## 2. Parameter facts in the stages

- [x] 2.1 In `pipeline/step.ts`, add a required `summary` to every `ParamSpec`, and `unit?` and `scale?: 'linear' | 'log'` to number specs. Verify `npm run check` fails only on the specs missing a summary.
- [x] 2.2 Write the summaries (at most 90 characters) and move the units out of the labels into `unit`, stage by stage, for every stage in `generation/steps/*.ts`. Verify `npm run check` passes.
- [x] 2.3 Apply the label renames of design section 6, and reword the help texts of the renamed parameters to match. Verify with `grep` that no old label is left in `src/`.
- [x] 2.4 Declare `scale: 'log'` on the parameters listed in design section 3. Verify each one's minimum plus its step is positive.
- [x] 2.5 Extend `tests/unit/paramSpecs.test.ts`: labels unique across stages, every summary present and at most 90 characters, no unit inside a label for a spec with a unit, log ranges positive after adding the step. Add the generation-pipeline scenarios for the noise, land share and biome shift labels. Verify `npm test` passes and the hashes match task 1.1.

> 2.3: "Land share" became "Sea share". Land is where the noise exceeds the threshold, so raising it gives more sea, and the values may not be inverted. The proposal, design and spec were updated to match. The hashes were identical to task 1.1 after 2.5.

## 3. The layout

- [x] 3.1 Add `editor/paramLayout.ts` with the ten topics, their focus stages, groups, placements, main flags and search aliases, as in design section 2. Verify `npm run check` passes.
- [x] 3.2 Add `tests/unit/paramLayout.test.ts`: every declared parameter is placed exactly once, no placement names an undeclared parameter, every topic has a main parameter. Add the "Hotspots in one place" and "Ancient ranges together" scenarios as checks on the layout. Verify `npm test` passes.

## 4. Editor state

- [x] 4.1 In `editorStore.svelte.ts`, add `isChanged(step, key)` (half-step tolerance for numbers), `changedCount(topic)`, `resetParam(step, key)` and `resetTopic(topic)`, which regenerates once. Remove `resetParams(stepId)`. Verify with unit tests for the "Resetting one parameter" and "Resetting a topic" scenarios.
- [x] 4.2 Make `#guard` coalesce: a run requested while busy sets a flag, and the finishing run starts one more `runStale` if the flag is set. Verify with a unit test of "Two releases during one run": exactly one extra pass, every stage valid, both values applied.
- [x] 4.3 Add the search over the layout: case- and accent-insensitive substring over label, summary, key, aliases, group and topic, active from two characters, results in layout order. Verify with unit tests for "hotspot" and "precipitation".

> 3.2: Map drawing has no main parameter: its head is the Detail setting. The spec now asks for at least one control before the fold rather than a main parameter.
> 4.1: the store also holds the open topic, the selected stage, the search query and the open help. Closing a topic or a stage falls back to the view of whichever is still open. The tests load the store in vitest directly.
> 4.2: a pass that starts while changes are still arriving picks them up itself, so the extra pass may find nothing left to do. The test counts passes, not computed ones.

## 5. Controls

- [x] 5.1 Add a `ParamControl.svelte`: label with unit, changed marker, reset, `(i)` toggle for the long help, and the summary line. For numbers, a range input plus a number field, with the log position mapping, the default tick, `input` updating only the display, and `change` committing with clamp and snap. For booleans and choices, the checkbox or select. Keep `param-<stage>-<key>` on the field and add `param-<stage>-<key>-slider`. Verify with a unit test of the log mapping (round trip within one step, halfway near the geometric middle) and with an e2e test of "A typed value outside the range".
- [x] 5.2 Allow only one long help open at a time across the panel. Verify with the e2e scenario "Reading more about a parameter".

> 5.1: the unit column is always drawn, empty when a parameter has none, so every slider on the panel has the same length.

## 6. Panel and strip

- [x] 6.1 Add `ParameterPanel.svelte`: search field (`/` to focus, Escape to clear), the topic menus (`topic-<id>`, with changed counts, controls dropping down under their header), the open topic with its head, groups and More fold (with its count), "Reset topic", and search results with topic chips. Opening a topic calls `focusStep` and closing it calls `leaveStep`. The open topic is remembered across worlds. Verify with e2e tests for "Climate shows the climate", "One topic at a time", "Opening More" and "Finding scattered parameters".
- [x] 6.2 Put the Detail select at the head of Map drawing, bound to the same editor state as the layers panel. Verify with the e2e scenario "One setting, two places".
- [x] 6.3 Add `PipelineStrip.svelte`: one row per stage with its name (`stage-<id>`, `data-state`), and selected stage details with description, inputs, outputs, seed namespace, provenance (`notes-<id>`), `run-<id>`, "+ downstream", and links to the topics holding the stage's parameters. Also "Run stale" (`run-all`) and auto-regeneration (`live-update`). Verify with e2e tests for "A stage's state at a glance" and "Where a stage's parameters went".
- [x] 6.4 Replace `PipelinePanel.svelte` in `routes/+page.svelte` with the parameter panel and the strip, and delete it. Verify the layout at a 15 rem left panel with a screenshot: chips wrap, sliders and fields fit, nothing overflows sideways.

> 6.4: after a first review, the topics became full-width dropdown menus (controls open under their own header) and the pipeline moved below them, listing each stage by name (design section 9 updated). No sideways overflow, no console error.

## 7. Tests and verification

- [x] 7.1 Update the e2e tests that open a stage to set a parameter (`milestone-a`, `milestone-c`, `milestone-d`, `vectors`, `terrain3d`, and any other `grep` finds) to open its topic instead, and add the "A drag regenerates once" and "The stage still owns the parameter" scenarios. Verify `npm run test:e2e` passes.
- [ ] 7.2 Run `npm run check`, `npm run lint`, `npm test` and `npm run hashes`. Verify all pass and the hashes match task 1.1.
- [x] 7.3 Take `node scripts/screenshots.mjs panel-after` and compare with task 1.1's screenshots. Verify that each topic opens with its main parameters, that search finds the hotspot parameters, and that the strip shows every stage's state.

> 7.1: the new scenarios are in `tests/e2e/parameterPanel.spec.ts` (9 tests, all passing). The helper `tests/e2e/params.ts` opens a topic and, if needed, its More fold. In the full run, 77 of 90 passed. Of the 13 failures, 11 passed when rerun on an idle machine, and `milestone-a` "generate, inspect, edit…" passed alone. `milestone-c` "clicking a river selects its DAG edge…" fails on `main` too (checked on a throwaway worktree of `main`), so it predates this change.
> 7.2: `npm run check`, `npm run lint` and `npm run hashes` pass, and the hashes match task 1.1. `npm test` does not fully pass: run alone, 16 tests failed, all on timeouts or wall-clock budgets, with the machine's load average between 14 and 19. Rerun with two workers, only the two generation budget tests in `budget.test.ts` still fail: region 1103 ms vs 1000 ms, continent 2048 ms vs 2000 ms. No generation code changed. Left unchecked until the budgets pass on a quieter machine.
> 7.3: the shots after the change came from the same throwaway Playwright script, at 1400 and 1100 px: each topic opens on its main parameters, a search for "hotspot" lists the four hotspot parameters, and the strip shows every stage's state.
