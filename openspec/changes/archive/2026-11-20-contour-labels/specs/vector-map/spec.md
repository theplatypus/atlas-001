# Spec Delta

## ADDED Requirements

### Requirement: Contour heights

While contours are shown and "Contour heights" is on, every index contour SHALL be labelled with its height in metres as a plain number - depths below the sea as positive numbers - set along the line, upright, repeated along long lines, in the contour's colour (brown on land, blue at sea) with a light halo, and never overlapping another label. Labels SHALL be placed on whole index lines, not on the stretches lines are split into for the illuminated style, so a long line carries its label in either style. They SHALL be drawn at far and close zoom alike, over any map, flat, on the globe and in 3D relief. "Contour heights" SHALL be on by default, and turning it off or on SHALL NOT retrace the contours. The fonts labels need SHALL be served by the app itself, so labels show offline and the map asks no other origin for them.

#### Scenario: Index contours show their height

- **WHEN** the relief map is shown with contours and "Contour heights" on, at far zoom and past the stored scale
- **THEN** labels appear along index contours, each reading that line's height, and none along the lines between them

#### Scenario: Depths read as depths

- **WHEN** an index contour at sea is labelled
- **THEN** its label is the depth as a positive number, in the sea contours' blue

#### Scenario: Turning heights off

- **WHEN** "Contour heights" is unchecked
- **THEN** the labels disappear, the contour lines stay as they were, and nothing is retraced

#### Scenario: Labels in either style

- **WHEN** the contour style is switched between plain and illuminated
- **THEN** the same index lines carry labels in both

#### Scenario: Fonts come from the app

- **WHEN** the map draws contour labels
- **THEN** every font request goes to the app's own origin, and none to another
