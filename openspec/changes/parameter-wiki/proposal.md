# Proposal

## Why

The parameter panel now gives each parameter a one-line summary, but the longer explanation is still a sentence or two shown in place, and 19 parameters have none. That is not enough to understand what a parameter stands for in the real world, or what the generator does with it and where it cuts corners. Without that, tuning a world means trial and error. The `reorganize-parameter-panel` change kept the topic ids stable so that a wiki could follow, and this is that wiki.

## What Changes

- **A wiki of ten pages, one per parameter topic** (Land & sea, Plates & mountains, Volcanoes & islands, Terrain texture, Valleys & erosion, Rivers & lakes, Climate, Biomes, Map drawing, Quality). Each page is a markdown file in the repository with three parts:
  - **In the real world**: the science behind the topic, with links to outside sources and a short further-reading list;
  - **How the generator does it**: the stages involved, what they compute, and the shortcuts they take compared with the real process;
  - **Parameters**: one section per parameter of the topic, saying what it changes in the world, how to read its values, and what it interacts with.
- **Facts come from the code, not the page.** A parameter's section heading names only its key. The wiki shows the parameter's current label, unit, range and default from its specification, so the page cannot drift when a label or range changes.
- **A modal to read it.**
  - The `(i)` button on every parameter opens the modal on its topic's page, scrolled to that parameter's section.
  - Each open topic offers "About <topic>", which opens its page at the top.
  - A contents column lists the ten topics and the current page's sections.
  - Links between pages stay inside the modal.
  - Escape, the close button or a click on the backdrop closes it, and closing returns focus to where it was.
- **Illustrations.** Pages can include images stored beside them. The first set is a handful of diagrams where a picture says more than a paragraph: noise octaves, the sea share threshold, a hotspot track, a rain shadow, the biome diagram and line simplification.
- **The inline long help goes.** The `(i)` no longer expands text under the control. The 78 existing help texts become the starting point of their parameter sections, and the `help` field leaves parameter specifications. **BREAKING** only for code reading `ParamSpec.help`; nothing outside the editor does. The one-line summary stays under every control.
- **Pages load on demand.** The pages, the markdown renderer and the images are fetched when the wiki is first opened, so the editor's initial download does not grow.

Out of scope:

- live illustrations drawn from the current world;
- editing parameters from inside the wiki;
- links into the wiki from the URL;
- translation.

## Capabilities

### New Capabilities

- `parameter-wiki`: the topic pages and what they must contain, how parameter facts are shown, opening the wiki on a topic or a parameter, navigation between pages, closing, and loading on demand.

### Modified Capabilities

- `parameter-panel`: the "Summary and help on demand" requirement changes: the summary stays, and the long help is reached through the wiki instead of being shown beside the control. This capability is introduced by `reorganize-parameter-panel`, which must be archived before this change.
- `generation-pipeline`: "Typed stage parameters" no longer allows a longer help text on a parameter specification. The explanation lives in the wiki.

## Impact

- **New files:**
  - `src/lib/wiki/`: the ten pages (`pages/<topic>.md`), their images (`img/`), and a module that loads pages and renders them with the parameter facts filled in;
  - `src/lib/editor/components/WikiModal.svelte`.
- **Changed files:**
  - `ParamControl.svelte`: the `(i)` button opens the wiki;
  - `ParameterPanel.svelte`: "About <topic>";
  - `editorStore.svelte.ts`: which page and section are open, replacing `openHelp`;
  - `MapView.svelte`: Escape inside the modal no longer clears the map selection;
  - `routes/+page.svelte`: mounts the modal.
- **Stage files:** the 17 stage files under `src/lib/world/generation/steps/` lose their `help` texts, and `ParamSpec` in `pipeline/step.ts` loses the field. Generation is unchanged and world hashes stay identical.
- **Dependency:** `marked`, a markdown parser, loaded only with the wiki.
- **Tests:**
  - a unit test checks that every topic has a page with its three parts, that every parameter has exactly one section in its topic's page, that no section names an unknown key, that every image a page uses exists, and that every page links to at least one outside source;
  - the help e2e test becomes a wiki test.
- **Order:** archive `reorganize-parameter-panel` before this change, since this change modifies its `parameter-panel` capability. The branch `claude/parameter-wiki` starts from it.
