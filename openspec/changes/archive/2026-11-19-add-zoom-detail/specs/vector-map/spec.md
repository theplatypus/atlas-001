## MODIFIED Requirements

### Requirement: Relief bands

The relief stage SHALL trace elevation bands at fixed levels from -4000 m to 10000 m, coloured from the same ramp as the elevation raster (through bare rock to snow at the top), higher over lower, as a derived artifact of the world that is exported with it. The map SHALL NOT draw them: the relief map is drawn from elevation tiles (see map-view).

#### Scenario: High ranges keep their shape

- **WHEN** mountains reach 8000 m
- **THEN** separate bands are traced up to their peaks

#### Scenario: The map draws relief from tiles, not bands

- **WHEN** the relief map is shown
- **THEN** no relief band is drawn on the map, and the bands are still in the world's derived artifacts

### Requirement: Contour lines are a view

Contour lines SHALL NOT be a pipeline stage nor stored in the world. The map SHALL trace them from the height field when shown - from the detailed elevation at close zoom, so they follow the relief as drawn - at one interval on land and at sea alike (chosen among 50, 100, 250, 500 and 1000 m, default 250), every fourth an index line, leaving sea level to the coastline, coarsening the interval rather than drawing more than 200 levels, and retracing only when the field, interval, detail or level of detail changes.

#### Scenario: Changing the interval runs nothing

- **WHEN** the contour interval is changed
- **THEN** the lines are redrawn at the new interval, on land and at sea, and no stage runs

#### Scenario: Lines stay in the world

- **WHEN** contours are traced on a planet
- **THEN** every vertex lies inside the extent

#### Scenario: Contours follow the detailed relief

- **WHEN** the map is zoomed past the stored scale with contours on
- **THEN** the contours are traced from the same detailed elevation the relief is drawn from, and never cross the detailed coast

## ADDED Requirements

### Requirement: Close-zoom shapes as seamless tiles

Past the zoom where the stored world suffices, the coast, region borders and contour lines SHALL be drawn per map tile from the detail model at that zoom's level of detail. A line crossing a tile edge SHALL meet its continuation in the neighbouring tile exactly. Tiles SHALL be computed off the main thread and kept in a bounded in-memory cache, and SHALL be recomputed when the world changes.

#### Scenario: No seams

- **WHEN** the coast at close zoom crosses from one tile into the next
- **THEN** the two pieces meet end to end with no gap or overlap

#### Scenario: A regenerated world redraws its tiles

- **WHEN** a control point is moved while zoomed in
- **THEN** the close-zoom coast and borders are redrawn for the new world, not served from the cache
