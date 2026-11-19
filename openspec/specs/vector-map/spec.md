# vector-map Specification

## Purpose

Defines the vector shapes traced from the fields - coast, relief bands, biome shapes and contour lines - so the map is sharp at any zoom while the fields stay canonical, and the single Detail control over how finely they are drawn.

## Requirements

### Requirement: Coastline

The coastline stage SHALL trace land and water as polygons and the shoreline as lines from the continuous land potential, agreeing with the land mask cell for cell, tiling the world exactly once, never drawing the edge of the world as coast, and joining landmasses split by the antimeridian.

#### Scenario: Land and water tile the world

- **WHEN** the coastline is traced
- **THEN** land and water polygons cover the world once with no gaps or overlaps

### Requirement: Relief bands

The relief stage SHALL trace elevation bands at fixed levels from -4000 m to 10000 m, coloured from the same ramp as the elevation raster (through bare rock to snow at the top), higher over lower, as a derived artifact of the world that is exported with it. The map SHALL NOT draw them: the relief map is drawn from elevation tiles (see map-view).

#### Scenario: High ranges keep their shape

- **WHEN** mountains reach 8000 m
- **THEN** separate bands are traced up to their peaks

#### Scenario: The map draws relief from tiles, not bands

- **WHEN** the relief map is shown
- **THEN** no relief band is drawn on the map, and the bands are still in the world's derived artifacts

### Requirement: Biome shapes

The biome map stage SHALL trace each land biome as smoothed shapes meeting their neighbours without gaps, running a little out to sea so the water drawn over them cuts them at the coast, and sea ice cut along the coast field.

#### Scenario: Sea ice never on land

- **WHEN** biome shapes are traced
- **THEN** no sea ice shape covers land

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

### Requirement: One Detail control

A single Detail setting (fine, standard, coarse; "custom" when stage parameters match none) SHALL set the simplification of coast, relief, biome shapes and rivers, river smoothing passes, region border points and contour simplification, as ordinary stage parameters where they belong to stages, then regenerate once.

#### Scenario: Coarser is lighter

- **WHEN** Detail changes from standard to coarse
- **THEN** the shoreline has fewer vertices

### Requirement: Close-zoom shapes as seamless tiles

Past the zoom where the stored world suffices, the coast, region borders and contour lines SHALL be drawn per map tile from the detail model at that zoom's level of detail. A line crossing a tile edge SHALL meet its continuation in the neighbouring tile exactly. Tiles SHALL be computed off the main thread and kept in a bounded in-memory cache, and SHALL be recomputed when the world changes.

#### Scenario: No seams

- **WHEN** the coast at close zoom crosses from one tile into the next
- **THEN** the two pieces meet end to end with no gap or overlap

#### Scenario: A regenerated world redraws its tiles

- **WHEN** a control point is moved while zoomed in
- **THEN** the close-zoom coast and borders are redrawn for the new world, not served from the cache
