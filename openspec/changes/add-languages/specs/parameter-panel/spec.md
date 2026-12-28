# Spec Delta

## MODIFIED Requirements

### Requirement: Detail in Map drawing

The Map drawing topic SHALL start with the Detail setting, the same setting as in the preferences, followed by the simplification and smoothing parameters it sets. Changing it in either place SHALL show in both.

#### Scenario: One setting, two places

- **WHEN** Detail is set to coarse in the Map drawing topic
- **THEN** the preferences show coarse, and the coast simplification shows the coarse preset's value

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
