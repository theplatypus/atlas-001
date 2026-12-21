# Design

## Context

See proposal.md for why. After `reorganize-parameter-panel`:

- `paramLayout.ts` places all 97 parameters in ten topics with stable ids (`land`, `plates`, `volcanoes`, `terrain`, `valleys`, `rivers`, `climate`, `biomes`, `drawing`, `quality`).
- Each `ParamSpec` carries `label`, `summary`, optional `unit` and `scale`, and an optional `help`. 78 parameters have a help text, about 130 characters on average.
- `ParamControl.svelte` shows an `(i)` button only when `help` exists, and expands it under the control. `editor.openHelp` keeps at most one open.
- The app has no modal yet. `Welcome.svelte` is an overlay with `role="dialog"`, but it isn't modal.
- `MapView.svelte` listens for Escape on the window and clears the selection, unless the key comes from an input, select or textarea.
- The production bundle already warns about a chunk over 500 kB. Nothing is loaded lazily yet.
- The app is a static SvelteKit build (adapter-static, no base path) and runs only in the browser.

## Goals / Non-Goals

**Goals:**

- Writing a page is writing markdown: no Svelte, no per-parameter wiring.
- Facts that live in the code (label, unit, range, default, options) are never retyped in a page.
- A test fails when a parameter is added, removed or moved between topics without its wiki section following.
- Opening the wiki costs nothing until it is used.

**Non-Goals:**

- Live illustrations computed from the current world. Images are static files; a later change can add live figures, for example through a custom block in the markdown.
- Search inside the wiki. The panel's search already finds parameters, and their `(i)` leads to the section.
- Deep links (`#wiki/climate.axialTilt` in the URL), history and back navigation inside the modal.
- Sanitising untrusted markdown. Pages are first-party files bundled with the app; no user content is rendered.

## Decisions

### 1. Files and loading

```
src/lib/wiki/
  pages/land.md … pages/quality.md   one per TopicId, file name = topic id
  img/*.svg                          illustrations
  wiki.ts                            load + render (lazy entry point)
  anchors.ts                         parse section keys, links (no dependencies; unit-testable)
src/lib/editor/components/WikiModal.svelte
```

- Pages are loaded with `import.meta.glob('./pages/*.md', { query: '?raw', import: 'default' })`. Images are loaded with `import.meta.glob('./img/*', { query: '?url', import: 'default' })`. Both are lazy by default, so each page is its own small chunk, fetched on first view.
- `marked` is imported only from `wiki.ts`, which `WikiModal` loads with a dynamic `import()` the first time it opens.
- The main chunk gains only the modal's shell and the store fields.
- This is checked in the e2e run by asserting that no request for a wiki chunk happens before the modal opens.
- Alternatives:
  - mdsvex, pages as Svelte components: heavier tooling, and the pages would be compiled into the app.
  - `static/` markdown fetched at runtime: no build-time check that a page exists, and the image URLs would need hand-managing.

### 2. Page format

A page is plain markdown with fixed top-level structure:

```markdown
# Climate

## In the real world

…prose with [outside links](https://…)…

### Further reading

- …

## How the generator does it

…which stages, what they compute, and the shortcuts…

## Parameters

### climate.axialTilt

…prose…

### climate.baseRainfall

…
```

- **A parameter section is an h3 under `## Parameters` whose text is exactly `<step>.<key>`.**
  - The renderer replaces that heading with the parameter's current label and unit, followed by a facts line built from its spec. For a number: `0 – 90 °, default 23.4`, logarithmic noted when `scale` is `log`. For a choice: its options, with the default marked. For a boolean: on or off by default.
  - The section gets the id `wiki-<step>-<key>`.
  - Why the key and not the label: labels were just renamed and will be again, while keys are what saved worlds use and never change.
- **Order of sections:** free, though pages follow the topic's group order by convention. Groups may appear as h4-free prose between sections; no structure is enforced beyond the three h2 parts.
- **Internal links** use `#<step>.<key>` for a parameter and `#topic:<id>` for a topic page. The renderer rewrites them to `data-wiki` targets; a click handler in the modal resolves them through `paramLayout` (parameter → its topic) and navigates.
- **Outside links** (`http(s)://`) get `target="_blank"` and `rel="noopener noreferrer"`.
- **Images** are `![alt](img/name.svg)`. The renderer maps `img/name.svg` through the image glob to its hashed URL. An unknown name renders a visible "missing image" placeholder in development, and the unit test fails on it.
- The renderer is a small `marked` extension: custom `heading`, `link` and `image` renderers. It also collects the page's h2/h3 headings for the contents column.

### 3. The help texts move into the pages

- Each existing `help` string becomes the first paragraph of its parameter's section, then is rewritten and expanded.
- `help?` is removed from `ParamSpec` and from the 17 stage files in the same commit. Nothing else reads it: only `ParamControl` and one unit test do.
- Alternative: keep `help` as a fallback tooltip. That leaves two places to maintain and lets the two texts diverge.

### 4. State and opening

- `editor.openHelp` is replaced by `editor.wiki: { topic: TopicId; section: string | null } | null` and two methods:
  - `openWiki(topic, section?)`;
  - `closeWiki()`.
- `ParamControl`'s `(i)` button is always shown and calls `openWiki(topicOf(step, key), `${step}.${key}`)`.
  - It keeps the test id `help-<step>-<key>`.
  - `paramLayout` gains `topicOfParam(step, key)`.
- `ParameterPanel`'s topic toolbar gets "About <topic>" (`wiki-topic-<id>`), beside "Reset topic".
- Opening the wiki does not change the open topic, the map view or the search.

### 5. The modal

- It is a native `<dialog>` opened with `showModal()`. This gives a focus trap, an inert background, a `::backdrop` and Escape for free.
- Escape handling:
  - The dialog's `cancel` event closes it through `closeWiki()`.
  - A `keydown` handler on the dialog stops propagation of Escape, so `MapView`'s window listener never sees it.
  - `MapView`'s guard also ignores events whose target is inside a `dialog[open]`, which is cheap insurance.
- A click on the backdrop closes it: a click whose target is the dialog element itself, outside the inner box.
- On close, focus returns to the element that was focused when it opened, stored at open.
- Layout: about 80 rem by 85 vh, capped by the window.
  - A contents column on the left (~14 rem) lists the ten topics; under the current one, its h2/h3 sections.
  - The page column scrolls on its own.
  - Below 50 rem of width, the contents column becomes a select above the page.
- Scrolling to a section: after a page renders, `scrollIntoView({ block: 'start' })` on `#wiki-<step>-<key>`, plus a `target` class that highlights the section for a moment.
- Test ids:
  - `wiki` on the dialog;
  - `wiki-close`;
  - `wiki-nav-<topic>`;
  - `wiki-page-<topic>` on the rendered page;
  - `wiki-section-<step>-<key>` on each parameter section;
  - `wiki-loading`.
- Styles follow the panel's dark palette. Prose is set at a reading size (0.85 rem, 1.55 line height, 42 rem max line length).

### 6. Writing the content

- Each page is written from:
  - the stage code and its comments;
  - the existing help texts;
  - the specs under `openspec/specs/` (which already record many of the shortcuts, such as "pressure-free climate" or "rivers are traced on a coarser grid");
  - the archived change designs.
- Outside sources:
  - Prefer stable references: Wikipedia articles for broad concepts, agency pages (NASA, NOAA, USGS) and well-known papers or textbooks by DOI for specific models, such as Whittaker's biome diagram, Douglas–Peucker, Perlin noise and priority-flood filling.
  - Each link is checked to resolve when written (task 4.5). No source is cited for a claim it does not make.
- Size target: 1,000 to 2,500 words per page. Each parameter section is 2 to 6 sentences: what it changes, how to read low and high values, and which other parameters it interacts with.
- First illustrations, as hand-written SVG in the panel's palette:
  - `octaves.svg` (Terrain texture): persistence and lacunarity;
  - `sea-share.svg` (Land & sea): a noise profile cut by the threshold;
  - `hotspot-track.svg` (Volcanoes & islands): a plate moving over a fixed plume;
  - `rain-shadow.svg` (Climate): windward rain and leeward desert;
  - `whittaker.svg` (Biomes): temperature against rainfall, with the biome regions;
  - `simplification.svg` (Map drawing): a line before and after Douglas–Peucker.

### 7. Tests

- **Unit, `tests/unit/wiki.test.ts`.** It reads the raw pages with `fs`, so it doesn't need Vite. For every topic:
  - the page exists and its h1 is the topic label;
  - its h2s are exactly the three parts, in order;
  - its parameter h3 keys equal the topic's placements as a set, with no duplicates;
  - "In the real world" has at least one `http` link;
  - every `img/…` reference exists in `src/lib/wiki/img/` and has non-empty alt text;
  - every internal `#step.key` / `#topic:id` link resolves.

  The renderer (`anchors.ts` plus the `marked` extension) is tested on a fixture page: heading replaced by label and facts, ids, link rewriting.

- **E2E, `tests/e2e/wiki.spec.ts`.** It replaces the help test in `parameterPanel.spec.ts`:
  - `(i)` on glaciation opens the Valleys & erosion page with its section in view;
  - "About Climate" opens at the top;
  - the contents column switches pages, and an internal link navigates;
  - an outside link has `target="_blank"`;
  - with a region selected, Escape closes the wiki, keeps the selection, and focuses the `(i)` button again;
  - no wiki chunk is requested before opening.

## Risks / Trade-offs

- **Writing ten pages well is most of the work, and quality varies.** → One page is written first (Climate, the richest) and reviewed before the rest follow its pattern. The size target and the section template keep the pages even.
- **Wrong or invented sources.** → Every outside link is opened while writing. The text cites a source only for what it actually says. Broad concepts get encyclopaedic links rather than papers.
- **Pages drift from the code as stages change.** → Facts come from specs, and the completeness test catches added, removed or moved parameters. Prose about what a stage does can still go stale. Each page names the stages it describes, so a change to a stage points at the page to check.
- **Rendered HTML from `marked` is injected with `{@html}`.** → Only bundled first-party pages are rendered, never user input. If user content ever reaches the wiki, a sanitiser must come first; this is noted in `wiki.ts`.
- **`<dialog>` and the map's own key and pointer handlers.** → Escape is stopped at the dialog, and `MapView` ignores events from inside an open dialog. The e2e test covers the selection case.
- **The illustrations may look dated next to a future live figure.** → They are plain SVG files and cheap to replace.

## Migration Plan

- Archive `reorganize-parameter-panel` first, so that `parameter-panel` exists as a main spec for this change's delta.
- No data migration: saved worlds hold parameter keys and values, which do not change. World hashes stay identical, and `npm run hashes` confirms it.
- Rollback is reverting the change's commits. `help` texts are recoverable from the reverted stage files.
