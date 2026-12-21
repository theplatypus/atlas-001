# Tasks

## 1. Setup

- [ ] 1.1 Confirm `reorganize-parameter-panel` is archived (or archive it first), so `openspec/specs/parameter-panel/spec.md` exists. Verify `openspec validate parameter-wiki --strict` reports no archive warning for the `parameter-panel` delta.
- [ ] 1.2 Add `marked` to the dependencies. Verify that `npm install` succeeds and that `npm run build` still passes.
- [ ] 1.3 Record the baseline with `npm run hashes`, and the size of the built entry chunk. Verify both are saved in the scratchpad for task 7.2.

## 2. Rendering

- [ ] 2.1 Add `src/lib/wiki/anchors.ts`, with no dependencies:
  - parse a page's h2/h3 structure and its parameter section keys;
  - classify links as parameter (`#step.key`), topic (`#topic:id`) or outside (`http(s)://`);
  - format a parameter's facts line from its `ParamSpec` (range, unit, default, log scale, choice options, boolean default).

  Verify with unit tests on a fixture page.

- [ ] 2.2 Add `src/lib/wiki/wiki.ts`:
  - load pages and images lazily with `import.meta.glob`;
  - render with a `marked` extension: parameter h3 → label, unit, facts line and id `wiki-<step>-<key>`; internal links → `data-wiki` targets; outside links → new tab with `rel="noopener noreferrer"`; `img/…` → bundled URL;
  - return the HTML and the section list for the contents column.

  Note the first-party-only `{@html}` assumption at the top of the file. Verify with a unit test rendering the fixture page.

- [ ] 2.3 Add `topicOfParam(step, key)` to `paramLayout.ts`. Verify with a test in `tests/unit/paramLayout.test.ts` that every placement maps back to its topic.

## 3. Modal and wiring

- [ ] 3.1 Replace `editor.openHelp` with `editor.wiki`, plus `openWiki(topic, section?)` and `closeWiki()`. Verify with a unit test that opening on a parameter sets its topic and section, and that closing clears them.
- [ ] 3.2 Add `WikiModal.svelte`, built on a native `<dialog>`:
  - a contents column with the topics and the current page's sections, a scrolling page column, and a loading state;
  - scroll to and highlight the asked-for section;
  - internal link navigation;
  - close on the button, Escape (`cancel`) or a backdrop click, with focus returned to the opener;
  - Escape stopped at the dialog;
  - below 50 rem of width, the contents column becomes a select above the page.

  Mount it in `routes/+page.svelte`. Verify by opening it in the dev server at 1400 and 700 px.

- [ ] 3.3 `ParamControl.svelte`:
  - always show the `(i)` button (`help-<step>-<key>`), which opens the wiki at the parameter;
  - remove the inline help paragraph and its styles.

  Verify that every parameter in the Climate topic shows the button.

- [ ] 3.4 `ParameterPanel.svelte`: add "About <topic>" (`wiki-topic-<id>`) in the topic toolbar. Verify that it opens the topic's page at the top.
- [ ] 3.5 `MapView.svelte`: ignore Escape whose target is inside an open `dialog`. Verify with the e2e scenario in 6.2.

## 4. Content

- [ ] 4.1 Write `pages/climate.md` in full, as the pattern for the others:
  - its three parts, a section for every Climate parameter, and at least two outside sources;
  - fold in the existing help texts.

  Verify that the wiki unit test passes for Climate, and review the rendered page in the dev server before going on.

- [ ] 4.2 Write `land.md`, `plates.md`, `volcanoes.md` and `terrain.md`, following the Climate pattern. Verify that the wiki unit test passes for each.
- [ ] 4.3 Write `valleys.md`, `rivers.md`, `biomes.md`, `drawing.md` and `quality.md`. Verify that the wiki unit test passes for all ten topics.
- [ ] 4.4 Draw the six SVG illustrations (`octaves`, `sea-share`, `hotspot-track`, `rain-shadow`, `whittaker`, `simplification`) in the panel's palette, and place each in its page with alt text. Verify that they render in the modal and that the image check in the unit test passes.
- [ ] 4.5 Open every outside link once and replace any that fail or don't support the sentence citing them. Verify with a scripted HEAD/GET pass over all `http` links in the pages, saving its output to the scratchpad.

## 5. Remove the inline help

- [ ] 5.1 Remove `help` from `ParamSpec` in `pipeline/step.ts` and from the 17 stage files, after checking that each text was folded into its page (tasks 4.1–4.3). Update `tests/unit/paramSpecs.test.ts`, which reads `help`. Verify that `npm run check` passes with no reference to `.help` left in `src/`.

## 6. Tests

- [ ] 6.1 Add `tests/unit/wiki.test.ts`, which reads the raw pages from disk. Per topic, it checks:
  - the page exists, and its h1 is the topic label;
  - the three h2 parts appear in order;
  - the parameter keys equal the topic's placements, with no duplicates;
  - there is at least one outside link in "In the real world";
  - every image exists and has alt text;
  - every internal link resolves.

  Verify that it fails when a section is deleted from a page, and passes again once it is restored.

- [ ] 6.2 Add `tests/e2e/wiki.spec.ts`, and remove the help test from `parameterPanel.spec.ts`. It covers:
  - `(i)` on glaciation opens Valleys & erosion with that section in view;
  - "About Climate" opens at the top;
  - the contents column switches to Biomes;
  - a link to base rainfall navigates to Climate;
  - an outside link has `target="_blank"`;
  - with a region selected, Escape closes the wiki, keeps the selection and focuses the `(i)` button again;
  - no wiki page chunk is requested before the first opening.

  Verify that the spec passes.

## 7. Verification

- [ ] 7.1 Run `npm run check`, `npm run lint` and `npm test`, and the e2e tests for the panel, the wiki and the milestones. Verify that they pass, and note any failure that also happens on `main`.
- [ ] 7.2 Run `npm run hashes`, and build. Verify that the hashes match task 1.3, and that the entry chunk grew by no more than a few kB (the modal shell), with `marked` and the pages in separate chunks.
- [ ] 7.3 Screenshot the modal on the Climate page and on a parameter section, at 1400 and 700 px. Verify the reading width, the contents column, the illustrations, and that nothing overflows.
