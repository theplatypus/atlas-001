# Tasks

## 1. Baseline

- [ ] 1.1 Take `node scripts/screenshots.mjs panel-before` against the dev server, and save `npm run hashes` output to a file outside the repository. Verify both exist. The hashes must not change in this change, since no key, value or default moves.

## 2. Parameter facts in the stages

- [ ] 2.1 In `pipeline/step.ts`, add a required `summary` to every `ParamSpec`, and `unit?` and `scale?: 'linear' | 'log'` to number specs. Verify `npm run check` fails only on the specs missing a summary.
- [ ] 2.2 Write the summaries (at most 90 characters) and move the units out of the labels into `unit`, stage by stage, for every stage in `generation/steps/*.ts`. Verify `npm run check` passes.
- [ ] 2.3 Apply the label renames of design section 6, and reword the help texts of the renamed parameters to match. Verify with `grep` that no old label is left in `src/`.
- [ ] 2.4 Declare `scale: 'log'` on the parameters listed in design section 3. Verify each one's minimum plus its step is positive.
- [ ] 2.5 Extend `tests/unit/paramSpecs.test.ts`: labels unique across stages, every summary present and at most 90 characters, no unit inside a label for a spec with a unit, log ranges positive after adding the step. Add the generation-pipeline scenarios for the noise, land share and biome shift labels. Verify `npm test` passes and the hashes match task 1.1.

## 3. The layout

- [ ] 3.1 Add `editor/paramLayout.ts` with the ten topics, their focus stages, groups, placements, main flags and search aliases, as in design section 2. Verify `npm run check` passes.
- [ ] 3.2 Add `tests/unit/paramLayout.test.ts`: every declared parameter is placed exactly once, no placement names an undeclared parameter, every topic has a main parameter. Add the "Hotspots in one place" and "Ancient ranges together" scenarios as checks on the layout. Verify `npm test` passes.

## 4. Editor state

- [ ] 4.1 In `editorStore.svelte.ts`, add `isChanged(step, key)` (half-step tolerance for numbers), `changedCount(topic)`, `resetParam(step, key)` and `resetTopic(topic)`, which regenerates once. Remove `resetParams(stepId)`. Verify with unit tests for the "Resetting one parameter" and "Resetting a topic" scenarios.
- [ ] 4.2 Make `#guard` coalesce: a run requested while busy sets a flag, and the finishing run starts one more `runStale` if the flag is set. Verify with a unit test of "Two releases during one run": exactly one extra pass, every stage valid, both values applied.
- [ ] 4.3 Add the search over the layout: case- and accent-insensitive substring over label, summary, key, aliases, group and topic, active from two characters, results in layout order. Verify with unit tests for "hotspot" and "precipitation".

## 5. Controls

- [ ] 5.1 Add a `ParamControl.svelte`: label with unit, changed marker, reset, `(i)` toggle for the long help, and the summary line. For numbers, a range input plus a number field, with the log position mapping, the default tick, `input` updating only the display, and `change` committing with clamp and snap. For booleans and choices, the checkbox or select. Keep `param-<stage>-<key>` on the field and add `param-<stage>-<key>-slider`. Verify with a unit test of the log mapping (round trip within one step, halfway near the geometric middle) and with an e2e test of "A typed value outside the range".
- [ ] 5.2 Allow only one long help open at a time across the panel. Verify with the e2e scenario "Reading more about a parameter".

## 6. Panel and strip

- [ ] 6.1 Add `ParameterPanel.svelte`: search field (`/` to focus, Escape to clear), the wrapping topic chips (`topic-<id>`, with changed counts), the open topic with its head, groups and More fold (with its count), "Reset topic", and search results with topic chips. Opening a topic calls `focusStep` and closing it calls `leaveStep`. The open topic is remembered across worlds. Verify with e2e tests for "Climate shows the climate", "One topic at a time", "Opening More" and "Finding scattered parameters".
- [ ] 6.2 Put the Detail select at the head of Map drawing, bound to the same editor state as the layers panel. Verify with the e2e scenario "One setting, two places".
- [ ] 6.3 Add `PipelineStrip.svelte`: one marker per stage (`stage-<id>`, `data-state`, accessible name), and selected stage details with description, inputs, outputs, seed namespace, provenance (`notes-<id>`), `run-<id>`, "+ downstream", and links to the topics holding the stage's parameters. Also "Run stale" (`run-all`) and auto-regeneration (`live-update`). Verify with e2e tests for "A stage's state at a glance" and "Where a stage's parameters went".
- [ ] 6.4 Replace `PipelinePanel.svelte` in `routes/+page.svelte` with the parameter panel and the strip, and delete it. Verify the layout at a 15 rem left panel with a screenshot: chips wrap, sliders and fields fit, nothing overflows sideways.

## 7. Tests and verification

- [ ] 7.1 Update the e2e tests that open a stage to set a parameter (`milestone-a`, `milestone-c`, `milestone-d`, `vectors`, `terrain3d`, and any other `grep` finds) to open its topic instead, and add the "A drag regenerates once" and "The stage still owns the parameter" scenarios. Verify `npm run test:e2e` passes.
- [ ] 7.2 Run `npm run check`, `npm run lint`, `npm test` and `npm run hashes`. Verify all pass and the hashes match task 1.1.
- [ ] 7.3 Take `node scripts/screenshots.mjs panel-after` and compare with task 1.1's screenshots. Verify that each topic opens with its main parameters, that search finds the hotspot parameters, and that the strip shows every stage's state.
