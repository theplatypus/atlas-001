# Design

## Context

See `proposal.md` for the motivation and `specs/` for the behaviour. Facts about today's code that shape the approach:

- **Controls are built generically.** `PipelinePanel.svelte` lists `STEPS` as an accordion. Opening a stage calls `editor.focusStep` (the map switches to that stage's view), and closing it calls `editor.leaveStep`. Each `ParamSpec` (`pipeline/step.ts`) becomes a number input, checkbox, select or text field, followed by its `help`. `ParamSpec` is typed so that a spec can only name a key its stage declares.
- **97 parameters.** Every number spec declares `min`, `max` and `step`. Units live inside labels ("Max elevation (m)"). Labels repeat: "Noise scale", "Octaves", "Persistence" and "Lacunarity" twice each, "Simplify (cells)" four times.
- **A cross-stage control already exists.** `editor/geometryDetail.ts` defines the Detail presets as lists of ordinary `[stage, key, value]` settings, shows "custom" when the parameters match none, and regenerates once (`setGeometryDetail`). The control lives in `MapLayers.svelte`.
- **A change during a run is not re-run.** `setParam` calls `runAll` when auto-regeneration is on, but `#guard` returns at once while `busy`. A parameter changed during a regeneration therefore stays dirty until something else runs the pipeline. Number fields that commit on blur rarely hit this. A slider released twice in a few seconds would.
- **E2E tests** open a stage by clicking `stage-<id>`, fill `param-<stage>-<key>`, read `data-state` on `stage-<id>`, click `run-<id>` and `run-all`, and read `notes-<id>`.

## Goals / Non-Goals

**Goals:**

- One place, checked by a test, that says where every parameter appears, so a new parameter cannot be forgotten and a renamed one cannot leave a dead control.
- Keep the world layer unaware of the presentation: stages declare what a parameter _is_, the editor decides where it _goes_.
- Keep keys, values and saved worlds untouched.

**Non-Goals:**

- The parameter wiki, its markdown pages, modal and illustrations (a later change; see the proposal).
- Virtualised lists, drag-to-reorder or user-customisable layouts.
- Touch-specific controls beyond what native range inputs give.

## Decisions

### 1. The layout lives in the editor, the parameter's own facts in the stage

`ParamSpec` gains only what is intrinsic to a parameter:

- `summary`: at most 90 characters, required;
- for numbers, `unit` (an optional string such as `m`, `°C`, `mm/yr`, `cells`) and `scale: 'linear' | 'log'` (default linear).

`help` stays as the long text.

A new `editor/paramLayout.ts` holds the presentation:

```ts
type TopicId =
	| 'land'
	| 'plates'
	| 'volcanoes'
	| 'terrain'
	| 'valleys'
	| 'rivers'
	| 'climate'
	| 'biomes'
	| 'drawing'
	| 'quality';

interface Topic {
	id: TopicId;
	label: string;
	focusStep: StepId;
	groups: Group[];
}
interface Group {
	label?: string;
	params: Placement[];
} // label-less = the topic's head
interface Placement {
	step: StepId;
	key: string;
	main?: boolean;
	aliases?: string[];
}
```

Topic order, group order and parameter order are the order written. A unit test walks `STEPS` and the layout and fails if a declared parameter appears zero times or more than once, or if the layout names a parameter that no stage declares.

_Alternatives:_

- **A `topic` field on `ParamSpec`.** Rejected. It puts an editor concern in the world layer. Group order across stages could not be expressed without a second ordering key, and the Volcanoes topic would be assembled from three files.
- **Deriving topics from stages with overrides.** Rejected. Most of the value is in breaking the stage boundaries, so overrides would be the norm.

### 2. The initial layout

Main parameters are in **bold**. The rest sit under the topic's "More" fold, and groups show as sub-headings inside it. Labels are the new ones (section 6).

| Topic (focus stage)              | Head                                                                                                                                                                              | Groups                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Land & sea (landMask)            | **Sea share**, **Region influence**, **Coast roughness**, **Control point count**, **Closed edges**, **Continent bias**                                                           | Continent noise: scale, octaves, persistence, lacunarity · Regions: min spacing, border margin, attempts / point, Lloyd relaxation, clip margin, border curvature, border noise                                                                                                                                                                                                                                    |
| Plates & mountains (tectonics)   | **Plates**, **Coast affinity**, **Tectonic influence**, **Max elevation**, belt width, trench depth                                                                               | Ancient ranges: older plates, suture width, ancient ranges height                                                                                                                                                                                                                                                                                                                                                  |
| Volcanoes & islands (intraplate) | **Hotspots**, **Hotspot relief**, **Volcanic islands**, **Arc volcanoes**, **Coastal islands**, **Continental islands**, track age, strait width                                  |                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Terrain texture (height)         | **Upland relief**, **Relief variation**, **Redistribution**, **Micro-relief**, province scale, ridge weight, terracing, terrace steps, domain warp, warp scale, micro-relief size | Coasts & sea floor: coast falloff, shelf width, max depth · Terrain noise: scale, octaves, persistence, lacunarity                                                                                                                                                                                                                                                                                                 |
| Valleys & erosion (skeleton)     | **Erosion**, **Glaciation**, strike alignment, variation, wander, sill erosion, fill epsilon, drain at world edge                                                                 |                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Rivers & lakes (rivers)          | **Min catchment**, **Meander**, delta catchment, climate influence, channel loss                                                                                                  |                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Climate (climate)                |                                                                                                                                                                                   | Planet: **Mean temperature**, **Axial tilt**, eccentricity, perihelion · Temperature: heat transport, lapse rate, microclimate, temperature noise, temperature noise scale · Rain: **Base rainfall**, **Overturning strength**, orographic rainfall, drying per degree, orographic drying, evaporation per degree, moisture mixing · Seasons: seasonal damping, ocean mixed layer, land heat depth, maritime reach |
| Biomes (biomes)                  | **Biome temperature shift**, **Biome rainfall shift**, **Biome borders**                                                                                                          |                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Map drawing (coastline)          | Detail preset, then coast, relief band, river and biome shape simplification, river smoothing passes, biome shape smoothing, border points                                        |                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Quality (height)                 | **Grid resolution**, **Point budget**                                                                                                                                             |                                                                                                                                                                                                                                                                                                                                                                                                                    |

That is 97 placements. In Climate the groups are always shown and only their non-bold rows fold, so the four groups stay readable. The main/More split is a presentation choice that the specs do not pin parameter by parameter. It can be tuned after use without a spec change.

### 3. Slider plus number field, committed on release

A number parameter renders as a native `<input type="range">` and an `<input type="number">` with the unit as a suffix.

- **The range input works on a position, not a value.** For a linear scale, the position is the value, with the spec's `min`, `max` and `step`. For a log scale, the range runs over 0…1000, and a position maps to `v = (min + s)·((max + s)/(min + s))^t − s`, where `t = position/1000` and `s = step`, then snaps to `step` and clamps. The `s` offset lets ranges that start at 0, such as delta catchment (0…500) and fill epsilon (0…1), still use a log scale.
- **Log candidates.** Every range spanning more than two orders of magnitude above its step: control point count, grid resolution, point budget, min catchment, delta catchment, both noise scales, province scale, warp scale, temperature noise scale, ocean mixed layer, land heat depth, maritime reach, fill epsilon. The list is set per spec, not computed.
- **Commits.** The range's `input` event only updates the displayed value. `change` (on release, or per key press) commits with `editor.setParam`. The number field commits on `change` (Enter or blur), clamped to the range and snapped to the step.
- **The default mark** is a tick under the track at the default's position, drawn by the component, not a `<datalist>`, whose rendering differs between browsers.

_Alternatives:_

- **Live regeneration on `input`.** Rejected: stages take from milliseconds to seconds, and a drag would queue dozens of runs.
- **A custom slider component.** Rejected for now. Native range inputs give keyboard, focus and accessibility for free, and the log mapping only needs a position layer around them.

### 4. Changes during a run are coalesced, not dropped

`setParam` (and topic and parameter resets) record that a rerun is wanted when the editor is busy. When `#guard` finishes a run, it starts `runStale` once more if a rerun was requested while it ran. Any number of releases during one run lead to exactly one extra run. Stages read parameters when they start, so a change mid-run makes that stage dirty again after its run, as an edit does today.

_Alternative:_ disabling every control while busy. Rejected: it freezes the panel for seconds on large worlds, which is exactly when you want to keep adjusting.

### 5. Changed state, reset and the topic counts

- A parameter is **changed** when its value differs from its stage's default. Numbers count as different when they are further apart than half a step, so a float round-trip never reads as a change.
- Each control shows a changed marker and a reset button that only appears when changed.
- A topic header shows the number of its changed parameters, and its header offers "Reset topic", which sets them all to defaults and regenerates once, like `setGeometryDetail`.
- The stage-level "Reset params" goes away: it reset parameters spread over several topics, which this layout no longer shows together.

### 6. Unique labels, and the renames

Labels must be unique across stages (a unit test), because search results list parameters out of their topic. Units move to `unit`. The renames:

| Stage.key                                                | Old                   | New                                                        |
| -------------------------------------------------------- | --------------------- | ---------------------------------------------------------- |
| landMask.seaLevel                                        | Sea level             | Sea share                                                  |
| landMask.noiseScale / octaves / persistence / lacunarity | Noise scale …         | Continent noise scale / octaves / persistence / lacunarity |
| height.noiseScale / octaves / persistence / lacunarity   | Noise scale …         | Terrain noise scale / octaves / persistence / lacunarity   |
| height.resolution                                        | Resolution            | Grid resolution                                            |
| coastline.simplify                                       | Simplify (cells)      | Coast simplification                                       |
| relief.simplify                                          | Simplify (cells)      | Relief band simplification                                 |
| rivers.simplify                                          | Simplify (cells)      | River simplification                                       |
| biomeMap.simplify                                        | Simplify (cells)      | Biome shape simplification                                 |
| rivers.smoothing                                         | Smoothing passes      | River smoothing passes                                     |
| biomeMap.smoothing                                       | Smoothing (cells)     | Biome shape smoothing                                      |
| biomes.temperatureBias                                   | Temperature bias (°C) | Biome temperature shift                                    |
| biomes.moistureBias                                      | Moisture bias (mm)    | Biome rainfall shift                                       |
| controlPoints.count                                      | Point count           | Control point count                                        |

It is "Sea share", not "Land share": land is where the noise exceeds the threshold, so raising it gives more sea, and keeping values unchanged rules out inverting it. The help texts of the renamed parameters are reworded to match, so that "Sea share" is not explained as a sea level.

### 7. Summary inline, long help on demand

The summary shows under every control in muted text. An `(i)` button beside the label expands the long `help` in place, and collapses it again. Only one help text is expanded at a time. The parameter wiki will later replace this button with one that opens the topic's page at that parameter, without changing the summary.

_Alternative:_ hover tooltips. Rejected: they don't work on touch, can't be selected or scrolled, and hide that help exists.

### 8. Search

A search field sits above the topic menus.

- **Matching.** A query of at least two characters matches, case- and accent-insensitively, as a substring of the label, summary, key, aliases, group label or topic label. Aliases carry the words people search for that a label lacks: `hotspots.count` gets "volcano, plume", `climate.baseRainfall` gets "precipitation, rain, moisture".
- **Results.** While a query is active, the topic content is replaced by the matching controls, in layout order, each with a link naming its topic (and group). The controls are fully live, and a chip opens that topic and clears the query.
- **Keyboard.** Escape clears the query, and `/` focuses the field when focus is not in an input.

### 9. Topics in the left panel, the pipeline below them

The left panel becomes: World panel, then the parameter panel (search, then the topic menus), then the pipeline. Parameters come first because they are what a person reaches for; the pipeline is for checking what ran. (A first build put the pipeline above as a row of state markers: without the stage names it said little, so it moved below and lists the stages by name.)

- **Topic menus.** Each topic is a full-width header with its label, its changed count and a chevron, and its controls drop down directly under it, like a dropdown menu rather than a row of keywords. Selecting one opens it and applies its `focusStep` view through `editor.focusStep`. Selecting the open one closes it and calls `editor.leaveStep`. At most one topic is open, and the last one is remembered across worlds.
- **The pipeline** lists the stages in `STEPS` order, one row each: the state glyph and colour, the stage number, the stage's name, its state in words when it is not valid, and a chevron. Each row keeps the test id `stage-<id>` and `data-state`. Selecting a row opens the stage details under that row: description, inputs, outputs, seed namespace, provenance (with `notes-<id>`), "Regenerate stage" (`run-<id>`) and "+ downstream". It also lists the topics holding that stage's parameters, as links, which answers "where did that parameter go". "Run stale" (`run-all`) and the auto-regeneration toggle (`live-update`) stay with the pipeline.
- **Test ids.** Controls keep `param-<stage>-<key>` on the field a test fills: the number field for numbers, the checkbox, the select. The range input gets `param-<stage>-<key>-slider`. Topic headers get `topic-<id>`, More folds `more-<topic>`, and the Detail select in Map drawing `topic-geometry-detail` (the layers panel's keeps `geometry-detail`).

### 10. The Detail preset in Map drawing

Map drawing starts with the same Detail select as the layers panel, bound to `editor.geometryDetail` and `setGeometryDetail`. Both controls stay in sync because they read the same state. The individual simplification parameters follow, so "custom" shows in both places when one is changed.

## Risks / Trade-offs

- **97 summaries to write, and some help texts to reword** → Summaries are written stage by stage with the help text beside them. A test enforces their presence and length. The labels and summaries of renamed parameters are reviewed together.
- **The narrow left panel (15–20 rem)** → The label sits above the slider row, the number field is about 5 rem, and topic headers are one per row, so long labels never wrap into a cloud of chips. The layout is checked at 15 rem in the e2e run.
- **Log sliders can't hit every round value** → The number field takes exact values, and the slider snaps to `step`.
- **Coalesced reruns hide a stage reading a parameter changed mid-run** → The stage is marked dirty and rerun, the same rule as an edit during a run. A test covers two releases during one run.
- **E2E churn** → Tests change only in how they reach a control (open a topic instead of a stage). The test ids they assert on are kept.
- **The layout drifts from new parameters** → The completeness test fails until a new parameter is placed, which is the point.

## Migration Plan

No data migration: keys, values and saved worlds are untouched. The change ships as one UI swap. Rolling back is reverting the commit.
