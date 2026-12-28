# parameter-panel Specification

## Purpose

Defines how stage parameters are presented and edited in the editor: grouped by the topic a person wants to change rather than by the stage that computes them, as sliders with their defaults, with a short summary and help on demand, findable by search, above a list of the pipeline's stages.

## Requirements

### Requirement: Parameters grouped by topic

The parameter panel SHALL group every stage parameter into these topics, in this order: Land & sea, Plates & mountains, Volcanoes & islands, Terrain texture, Valleys & erosion, Rivers & lakes, Climate, Biomes, Map drawing, Quality. Every parameter that a stage declares SHALL appear in exactly one topic, and the panel SHALL show no control for a parameter that no stage declares. A topic MAY divide its parameters into named groups. Changing a parameter from its topic SHALL change it on the stage that declares it, exactly as before: the same edit, the same invalidation.

#### Scenario: Every parameter once

- **WHEN** the topics are listed with their parameters
- **THEN** each parameter of each stage appears exactly once, and no listed parameter is missing from its stage

#### Scenario: Hotspots in one place

- **WHEN** the Volcanoes & islands topic is opened
- **THEN** it holds the hotspot count, the track age, the hotspot relief, volcanic islands, arc volcanoes, coastal islands, continental islands and the strait width, although they belong to four different stages

#### Scenario: Ancient ranges together

- **WHEN** the Plates & mountains topic is opened
- **THEN** its Ancient ranges group holds the older plate count, the suture width and the height of the ancient ranges

#### Scenario: The stage still owns the parameter

- **WHEN** auto-regeneration is off and the hotspot relief is changed from the Volcanoes & islands topic
- **THEN** the height and everything after it become dirty, while the hotspots and intra-plate stages stay valid

### Requirement: Main parameters and a More fold

Each topic SHALL show its main parameters directly and SHALL keep the others behind a "More" fold that shows how many parameters it holds. Opening the fold SHALL show the remaining parameters under their group headings. Each topic SHALL show at least one control before its fold: a main parameter, or for Map drawing the Detail setting.

#### Scenario: A short topic at first sight

- **WHEN** the Terrain texture topic is opened
- **THEN** only its main parameters are shown, with a "More" fold that names how many more it holds

#### Scenario: Opening More

- **WHEN** the More fold of Terrain texture is opened
- **THEN** its remaining parameters are shown, the terrain noise parameters under a "Terrain noise" heading

### Requirement: Opening a topic

At most one topic SHALL be open at a time. Opening a topic SHALL switch the map to the view of the stage most related to it, as opening a stage did, and closing the open topic SHALL restore the view from before. The panel SHALL remember the last open topic when a new world is generated.

#### Scenario: Climate shows the climate

- **WHEN** the Climate topic is opened and then closed
- **THEN** the map shows the climate view while it is open, and the previous view after it is closed

#### Scenario: One topic at a time

- **WHEN** Climate is open and Biomes is opened
- **THEN** Climate closes and Biomes is the only open topic

### Requirement: Number parameters as sliders

Every number parameter SHALL be shown as a slider over its declared range beside a number field, with its unit, and the slider SHALL mark the parameter's default. A parameter declared on a logarithmic scale SHALL move geometrically along its slider. Moving the slider SHALL show the value as it moves and SHALL change the parameter only when the slider is released or moved by a key press, so that a drag regenerates once. A value typed in the number field SHALL be read as the interface's language writes numbers, and SHALL take effect when confirmed, clamped to the range and rounded to the step. In French, a point SHALL be read as a decimal sign as a comma is. Something that is not a number SHALL leave the parameter as it was.

#### Scenario: A drag regenerates once

- **WHEN** auto-regeneration is on and the max elevation slider is dragged across its range and released
- **THEN** the pipeline runs once, with the value at release

#### Scenario: A typed value outside the range

- **WHEN** 50 000 is typed into the max elevation field and confirmed
- **THEN** the parameter becomes the top of its range and the slider sits at its end

#### Scenario: A logarithmic slider

- **WHEN** the control point count slider is set halfway along its track
- **THEN** the count is near the geometric middle of its range, not the arithmetic one

#### Scenario: The default is marked

- **WHEN** a number parameter's slider is shown
- **THEN** a mark under its track shows where the default lies

#### Scenario: A decimal comma

- **WHEN** the interface is in French and "23,4" is typed in the axial tilt field and confirmed
- **THEN** the axial tilt is 23.4 degrees, and the field shows "23,4"

#### Scenario: Not a number

- **WHEN** "abc" is typed in a number field and confirmed
- **THEN** the field shows the value it had, and nothing regenerates

### Requirement: Changes during a regeneration are not lost

When auto-regeneration is on and a parameter changes while the pipeline is running, the editor SHALL run the stale stages again once the running pass ends. However many changes arrive during one pass, they SHALL lead to one more pass.

#### Scenario: Two releases during one run

- **WHEN** auto-regeneration is on and two parameters are changed while a regeneration is running
- **THEN** once it ends, exactly one more pass runs, and afterwards every stage is valid with both values applied

### Requirement: Changed parameters and reset

A parameter whose value differs from its stage's default SHALL be marked as changed and SHALL offer a reset to its default. Each topic SHALL show how many of its parameters are changed, and SHALL offer to reset them all at once with a single regeneration.

#### Scenario: Resetting one parameter

- **WHEN** the axial tilt is changed and then reset
- **THEN** it is back to its default, its changed mark is gone, and the Climate topic's count drops by one

#### Scenario: Resetting a topic

- **WHEN** auto-regeneration is on, three Climate parameters are changed, and "Reset topic" is used on Climate
- **THEN** all three are back to their defaults, Climate shows no changed parameters, and the pipeline runs once

### Requirement: Summary and help on demand

Each parameter SHALL show its one-line summary under its control. Each parameter SHALL offer to open the parameter wiki at its own section; the panel SHALL NOT expand long explanations beside the control.

#### Scenario: Reading more about a parameter

- **WHEN** more is asked about the glaciation parameter
- **THEN** the parameter wiki opens at the glaciation section, and the panel itself shows only the glaciation summary

### Requirement: Search across topics

A search field SHALL filter every parameter, across all topics, by its label, summary, search aliases, group or topic in the interface's language, or by its key, ignoring case and accents, once at least two characters are typed. While a search is active, the panel SHALL list the matching parameters as working controls, each naming its topic, and choosing a topic name SHALL open that topic and clear the search. Clearing the search SHALL bring back the open topic.

#### Scenario: Finding scattered parameters

- **WHEN** "hotspot" is typed in the search field
- **THEN** the hotspot count, track age, hotspot relief and volcanic islands are listed, each marked Volcanoes & islands

#### Scenario: A word the label lacks

- **WHEN** "precipitation" is typed in the search field
- **THEN** the base rainfall is among the matches

#### Scenario: Editing from the results

- **WHEN** a matching parameter is changed from the search results
- **THEN** it changes exactly as it would from its topic

#### Scenario: Searching in French

- **WHEN** the interface is in French and "precipitations" is typed in the search field, without its accent
- **THEN** the base rainfall is among the matches, under its French label

### Requirement: Pipeline stage list

The stages SHALL be listed below the parameter topics, one row per stage in pipeline order, each showing the stage's name and state. Selecting a row SHALL show the stage's description, inputs, outputs, seed namespace and provenance, a way to regenerate the stage alone or with everything after it, and the topics that hold the stage's parameters, each opening its topic. The list SHALL keep "Run stale" and the auto-regeneration toggle. The stage details SHALL NOT show parameter controls.

#### Scenario: A stage's state at a glance

- **WHEN** auto-regeneration is off and a rivers parameter is changed
- **THEN** the Rivers row shows dirty while the Flow routing row shows valid

#### Scenario: Where a stage's parameters went

- **WHEN** the Elevation row is selected
- **THEN** its details list Plates & mountains, Volcanoes & islands, Terrain texture and Quality, and choosing one opens that topic

### Requirement: Detail in Map drawing

The Map drawing topic SHALL start with the Detail setting, the same setting as in the preferences, followed by the simplification and smoothing parameters it sets. Changing it in either place SHALL show in both.

#### Scenario: One setting, two places

- **WHEN** Detail is set to coarse in the Map drawing topic
- **THEN** the preferences show coarse, and the coast simplification shows the coarse preset's value
