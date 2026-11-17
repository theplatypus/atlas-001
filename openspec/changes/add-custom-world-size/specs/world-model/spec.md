## ADDED Requirements

### Requirement: Custom world footprints

Besides the presets, a world SHALL be creatable at a custom footprint given as a width and a height in degrees and a centre latitude and longitude. A custom footprint SHALL always be a bounded region: width from 5 to 359 degrees, height from 5 to 170 degrees, lying within ±180 degrees of longitude and ±85 degrees of latitude. A centre that would put the footprint past a limit SHALL be moved just far enough to bring it inside, keeping the width and height. Width and height outside their ranges SHALL be clamped to them. Detail defaults SHALL follow from a custom footprint exactly as from a preset.

#### Scenario: A long thin world

- **WHEN** a world is created at width 120, height 20, centred on 0 degrees east and 10 degrees north
- **THEN** its extent runs from 60 degrees west to 60 degrees east and from 0 to 20 degrees north, and it does not wrap

#### Scenario: A centre too close to the pole

- **WHEN** a custom footprint of height 40 is centred on 80 degrees north
- **THEN** the footprint keeps its height 40 and runs from 45 to 85 degrees north

#### Scenario: Out-of-range sizes

- **WHEN** a custom width of 400 and height of 2 are asked for
- **THEN** the footprint is 359 degrees wide and 5 degrees tall

#### Scenario: Detail follows the footprint

- **WHEN** a world is created at a custom footprint twice the area of the region preset
- **THEN** it has about twice the control points of a region world, within the same caps
