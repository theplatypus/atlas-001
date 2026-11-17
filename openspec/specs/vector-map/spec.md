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

The relief stage SHALL trace elevation bands at fixed levels from -4000 m to 10000 m, coloured from the same ramp as the elevation raster (through bare rock to snow at the top), drawn higher over lower.

#### Scenario: High ranges keep their shape

- **WHEN** mountains reach 8000 m
- **THEN** separate bands are drawn up to their peaks

### Requirement: Biome shapes

The biome map stage SHALL trace each land biome as smoothed shapes meeting their neighbours without gaps, running a little out to sea so the water drawn over them cuts them at the coast, and sea ice cut along the coast field.

#### Scenario: Sea ice never on land

- **WHEN** biome shapes are traced
- **THEN** no sea ice shape covers land

### Requirement: Contour lines are a view

Contour lines SHALL NOT be a pipeline stage nor stored in the world. The map SHALL trace them from the height field when shown, at one interval on land and at sea alike (chosen among 50, 100, 250, 500 and 1000 m, default 250), every fourth an index line, leaving sea level to the coastline, coarsening the interval rather than drawing more than 200 levels, and retracing only when the field, interval or detail changes.

#### Scenario: Changing the interval runs nothing

- **WHEN** the contour interval is changed
- **THEN** the lines are redrawn at the new interval, on land and at sea, and no stage runs

#### Scenario: Lines stay in the world

- **WHEN** contours are traced on a planet
- **THEN** every vertex lies inside the extent

### Requirement: One Detail control

A single Detail setting (fine, standard, coarse; "custom" when stage parameters match none) SHALL set the simplification of coast, relief, biome shapes and rivers, river smoothing passes, region border points and contour simplification, as ordinary stage parameters where they belong to stages, then regenerate once.

#### Scenario: Coarser is lighter

- **WHEN** Detail changes from standard to coarse
- **THEN** the shoreline has fewer vertices
