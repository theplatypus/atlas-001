# Proposal

## Why

The pipeline panel shows 97 parameters, sorted the way the world is computed: one accordion section per stage, each listing number inputs with a help paragraph under them. Three problems follow:

- **Parameters are hard to find.** Elevation alone holds 27 parameters and Climate 20, and every help text from 40 to 290 characters is always on screen.
- **One idea is spread over several stages.** You think in terms of what you want to change, not how it is computed. The hotspot parameters sit in three stages (hotspots, intra-plate relief, elevation). The island parameters sit in two (land mask, elevation). The old worn-down ranges are split between intra-plate relief and elevation. Mountain belts span plates, tectonics and elevation.
- **Similar names.** "Noise scale", "Octaves", "Persistence" and "Lacunarity" appear in both the land mask and the elevation, and "Simplify (cells)" appears four times. "Sea level" is a noise threshold, not a height, now that land is ground above 0 m. The biome stage's "Temperature bias" reads like the climate's "Mean temperature" but only shifts the biome classification.

Number inputs also make every parameter a typed value with no sense of its range or default. Yet every number parameter already declares its bounds.

## What Changes

- **Parameters by topic.** A new parameter panel groups every parameter into ten topics that follow what a person wants to change, whichever stage computes it: Land & sea, Plates & mountains, Volcanoes & islands, Terrain texture, Valleys & erosion, Rivers & lakes, Climate, Biomes, Map drawing, Quality. Each parameter belongs to exactly one topic, optionally to a named group within it, and is either a main parameter or under the topic's "More" fold. The stage a parameter belongs to and what it regenerates do not change.
- **Sliders.** Every number parameter gets a slider beside a number field. Wide ranges use a logarithmic slider. The slider marks the default. A changed parameter is flagged and can be reset on its own, and each topic shows how many of its parameters differ from their defaults. Dragging regenerates once, on release.
- **A one-line summary.** Each parameter declares a summary of at most 90 characters, shown under it. Its current long help text stays available on demand, until the planned parameter wiki replaces it.
- **Search.** A search field filters every parameter across topics by label, summary, key or alias, and lists the matches with their topics.
- **The pipeline as a stage list.** The stage accordion becomes a compact list below the topics, one row per stage with its name and state, "Run stale" and auto-regeneration. Selecting a stage shows its description, inputs, outputs, provenance and regenerate actions, as the accordion does today, without its parameters.
- **Unique labels.** No two parameters share a label: the duplicated noise, simplification and smoothing labels name what they apply to. **BREAKING** for anyone who knows the old labels, though keys, values and saved worlds are unchanged. In particular:
  - the land mask's "Sea level" becomes "Sea share" (raising it gives more sea, as before);
  - the land mask's noise becomes "Continent noise …" and the elevation's "Terrain noise …";
  - the biome stage's biases become "Biome temperature shift" and "Biome rainfall shift".
- **Not in this change**, deliberately:
  - the parameter wiki (one markdown page per topic on the real-world science, with sources, and on the generation process and its shortcuts, opened in a modal with live illustrations). It builds on this change's topic ids and will be its own change;
  - renaming parameter keys or stage ids, merging parameters, or new macro controls beyond the existing Detail setting;
  - changes to the right-hand graph inspector or the map layers panel. The Detail setting stays in the layers panel and is also offered at the head of Map drawing.

## Capabilities

### New Capabilities

- `parameter-panel`: how stage parameters are presented and edited: topics, groups and the main/More split, sliders with defaults and reset, the summary line and on-demand help, search, unique labels, and the pipeline status strip that replaces the stage accordion.

### Modified Capabilities

- `generation-pipeline`: "Typed stage parameters" adds to each parameter a summary and, for numbers, a unit and a linear or logarithmic scale, and requires labels to be unique across stages.

## Impact

- **Changed code:**
  - `pipeline/step.ts`: `ParamSpec` gains `summary`, and for numbers `unit` and `scale`. `help` stays, as the long text;
  - `generation/steps/*.ts`: a summary for every parameter, units moved out of labels, log scales where ranges are wide, the label renames;
  - a new `editor/paramLayout.ts` listing the topics and, for every `[stage, key]`, its topic, group, main/More and search aliases, beside `editor/geometryDetail.ts`;
  - new components for the parameter panel, the slider control, search, and the pipeline strip; `PipelinePanel.svelte` is replaced; `routes/+page.svelte` places them in the left panel;
  - `editorStore.svelte.ts`: changed-from-default state per parameter and per topic, reset one parameter, reset a topic.
- **Unchanged:** parameter keys, values, defaults, ranges, stage ids, saved worlds and the edit log. Changing a parameter is still a `setStepParameter` edit on its stage.
- **Tests:**
  - a unit test that every declared parameter appears exactly once in the layout and the layout names no parameter that does not exist;
  - a unit test that no two parameters share a label, that every summary fits, and that every log-scale parameter's minimum plus its step is positive;
  - the e2e tests that open a stage to set a parameter switch to opening its topic. The `param-<stage>-<key>` and `stage-<id>` test ids and their `data-state` are kept.
- **Later changes:** the parameter wiki reads the topic ids from `paramLayout.ts`. `spherical-grid` and `physical-processes` add their parameters to the layout, which the completeness test enforces.
