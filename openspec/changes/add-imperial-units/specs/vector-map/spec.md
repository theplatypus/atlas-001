# Spec Delta

## MODIFIED Requirements

### Requirement: Contour lines are a view

Contour lines SHALL NOT be a pipeline stage nor stored in the world. The map SHALL trace them from the height field when shown - at close zoom from generalised elevation, the detailed relief two levels of detail coarser than the relief map's but locked to the same detailed coast - at one interval on land and at sea alike (chosen among 50, 100, 250, 500 and 1000 m, default 250, or in imperial units among 200, 500, 1,000, 2,000 and 5,000 ft, default 1,000), every fourth an index line, leaving sea level to the coastline, coarsening the interval rather than drawing more than 200 levels, and retracing only when the field, interval, detail or level of detail changes. Contours SHALL NOT be drawn across a lake: at far zoom inside its stored outline, past the stored scale inside its detailed outline, leaving its shore to the lake. Contours SHALL be drawn in one of two styles: plain, or illuminated, where a line is light where the slope it runs along faces the light, dark where it turns away, and wider the more squarely it faces or turns away. The light SHALL come from the north-west on the flat map, and from the top-left of the screen in 3D relief, following the map's bearing once a turn ends. Changing the style, or turning the map, SHALL NOT retrace the lines.

#### Scenario: Changing the interval runs nothing

- **WHEN** the contour interval is changed
- **THEN** the lines are redrawn at the new interval, on land and at sea, and no stage runs

#### Scenario: Lines stay in the world

- **WHEN** contours are traced on a planet
- **THEN** every vertex lies inside the extent

#### Scenario: Contours follow the detailed relief

- **WHEN** the map is zoomed past the stored scale with contours on
- **THEN** the contours are traced from generalised elevation, two levels of detail coarser than the relief map, and never cross the detailed coast

#### Scenario: No contours across a lake

- **WHEN** contours are traced over a lake at far zoom and at level 6
- **THEN** no contour vertex lies inside the lake's stored outline further than one stored cell from its shore at far zoom, and none lies inside its detailed outline at level 6

#### Scenario: Illuminated contours

- **WHEN** the contour style is illuminated on the flat map
- **THEN** lines on slopes facing north-west are light, lines on slopes facing south-east are dark, and lines are widest where the slope faces the light or turns away from it most squarely

#### Scenario: Illuminated contours on a turned map

- **WHEN** the contour style is illuminated, 3D relief is on and the map has been turned to a bearing of 90 degrees and has come to rest
- **THEN** lines on slopes facing north-east, towards the top-left of the screen, are light and lines on slopes facing south-west are dark

#### Scenario: Changing the style retraces nothing

- **WHEN** the contour style is switched between plain and illuminated, or the map is turned
- **THEN** the same lines are restyled, at far and close zoom, without tracing them again

#### Scenario: Contours in feet

- **WHEN** contours are shown every 250 m and units become imperial
- **THEN** they are drawn every 1,000 ft, at far and close zoom, and no stage runs

#### Scenario: Back to metres

- **WHEN** units then become metric again
- **THEN** contours are every 250 m again

### Requirement: Contour heights

While contours are shown and "Contour heights" is on, every index contour SHALL be labelled with its height in metres, or in feet when units are imperial, as a plain number - depths below the sea as positive numbers - set along the line, upright, repeated along long lines, in the contour's colour (brown on land, blue at sea) with a light halo, and never overlapping another label. Labels SHALL be placed on whole index lines, not on the stretches lines are split into for the illuminated style, so a long line carries its label in either style. They SHALL be drawn at far and close zoom alike, over any map, flat, on the globe and in 3D relief. "Contour heights" SHALL be on by default, and turning it off or on SHALL NOT retrace the contours. The fonts labels need SHALL be served by the app itself, so labels show offline and the map asks no other origin for them.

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

#### Scenario: Heights in feet

- **WHEN** units are imperial and contours are shown every 1,000 ft
- **THEN** every label is a multiple of 4,000, with no decimals, at far and close zoom
