## MODIFIED Requirements

### Requirement: Contour lines are a view

Contour lines SHALL NOT be a pipeline stage nor stored in the world. The map SHALL trace them from the height field when shown - at close zoom from generalised elevation, the detailed relief two levels of detail coarser than the relief map's but locked to the same detailed coast - at one interval on land and at sea alike (chosen among 50, 100, 250, 500 and 1000 m, default 250), every fourth an index line, leaving sea level to the coastline, coarsening the interval rather than drawing more than 200 levels, and retracing only when the field, interval, detail or level of detail changes. Contours SHALL be drawn in one of two styles: plain, or illuminated, where a line is light where the slope it runs along faces the light (north-west), dark where it turns away, and wider the more squarely it faces or turns away. Changing the style SHALL NOT retrace the lines.

#### Scenario: Changing the interval runs nothing

- **WHEN** the contour interval is changed
- **THEN** the lines are redrawn at the new interval, on land and at sea, and no stage runs

#### Scenario: Lines stay in the world

- **WHEN** contours are traced on a planet
- **THEN** every vertex lies inside the extent

#### Scenario: Contours follow the detailed relief

- **WHEN** the map is zoomed past the stored scale with contours on
- **THEN** the contours are traced from generalised elevation, two levels of detail coarser than the relief map, and never cross the detailed coast

#### Scenario: Illuminated contours

- **WHEN** the contour style is illuminated
- **THEN** lines on slopes facing north-west are light, lines on slopes facing south-east are dark, and lines are widest where the slope faces the light or turns away from it most squarely

#### Scenario: Changing the style retraces nothing

- **WHEN** the contour style is switched between plain and illuminated
- **THEN** the same lines are restyled, at far and close zoom, without tracing them again
