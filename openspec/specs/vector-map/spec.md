# vector-map Specification

## Purpose

Defines the vector shapes traced from the fields - coast, relief bands, biome shapes and contour lines - so the map is sharp at any zoom while the fields stay canonical, and the single Detail control over how finely they are drawn.

## Requirements

### Requirement: Coastline

The coastline stage SHALL trace land and water as polygons and the shoreline as lines from the continuous land potential and the islands of every origin. It SHALL agree cell for cell with the land as the elevation gives it (above 0 m), tile the world exactly once, never draw the edge of the world as coast, and join landmasses split by the antimeridian.

#### Scenario: Land and water tile the world

- **WHEN** the coastline is traced
- **THEN** land and water polygons cover the world once with no gaps or overlaps

#### Scenario: Islands have shores

- **WHEN** the coastline is traced for a world with hotspot, arc and coastal islands
- **THEN** each island is a land polygon of its own, surrounded by water, with a shoreline around it

#### Scenario: The coast follows the elevation

- **WHEN** the coastline is traced
- **THEN** every elevation cell centre above 0 m lies inside a land polygon, and every other cell centre lies inside a water polygon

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

Contour lines SHALL NOT be a pipeline stage nor stored in the world. The map SHALL trace them from the height field when shown - at close zoom from generalised elevation, the detailed relief two levels of detail coarser than the relief map's but locked to the same detailed coast - at one interval on land and at sea alike (chosen among 50, 100, 250, 500 and 1000 m, default 250), every fourth an index line, leaving sea level to the coastline, coarsening the interval rather than drawing more than 200 levels, and retracing only when the field, interval, detail or level of detail changes. Contours SHALL NOT be drawn across a lake: at far zoom inside its stored outline, past the stored scale inside its detailed outline, leaving its shore to the lake. Contours SHALL be drawn in one of two styles: plain, or illuminated, where a line is light where the slope it runs along faces the light, dark where it turns away, and wider the more squarely it faces or turns away. The light SHALL come from the north-west on the flat map, and from the top-left of the screen in 3D relief, following the map's bearing once a turn ends. Changing the style, or turning the map, SHALL NOT retrace the lines.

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

### Requirement: One Detail control

A single Detail setting (fine, standard, coarse; "custom" when stage parameters match none) SHALL set the simplification of coast, relief, biome shapes and rivers, river smoothing passes, region border points and contour simplification, as ordinary stage parameters where they belong to stages, then regenerate once.

#### Scenario: Coarser is lighter

- **WHEN** Detail changes from standard to coarse
- **THEN** the shoreline has fewer vertices

### Requirement: Close-zoom shapes as seamless tiles

Past the zoom where the stored world suffices, the coast, region borders, contour lines, rivers, lakes and sea ice SHALL be drawn per map tile from the detail model at that zoom's level of detail. A line crossing a tile edge SHALL meet its continuation in the neighbouring tile exactly. Rivers drawn from tiles SHALL keep their reach's identity, stream order and intermittence, so they are drawn, selected and highlighted as at far zoom. Lakes drawn from tiles SHALL keep their lake's identity and kind. Tiles SHALL be computed off the main thread and kept in a bounded in-memory cache, and SHALL be recomputed when the world changes.

#### Scenario: No seams

- **WHEN** the coast at close zoom crosses from one tile into the next
- **THEN** the two pieces meet end to end with no gap or overlap

#### Scenario: Rivers and lakes cross tiles without a seam

- **WHEN** a river and a lake shore at level 8 cross from one tile into the next
- **THEN** each pair of pieces meets end to end with no gap or overlap

#### Scenario: Selecting a river up close

- **WHEN** a river is clicked at zoom 12
- **THEN** its reach is selected and its path to the mouth is highlighted along its detailed line

#### Scenario: A regenerated world redraws its tiles

- **WHEN** a control point is moved while zoomed in
- **THEN** the close-zoom coast, borders, rivers, lakes and sea ice are redrawn for the new world, not served from the cache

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

### Requirement: Shapes traced on the sphere

On a planet, the coastline, the relief bands, the biome shapes and contour lines SHALL be traced from the planet's grid as one surface, with no seam, gap or overlap at the antimeridian or between faces of the grid. A shape containing a pole SHALL be stored as a ring that runs once round the pole and is closed along the pole's latitude, so it covers the pole and nothing else. Every vertex SHALL lie within -180 to 180 degrees of longitude, extended only as far as a ring crossing the antimeridian needs to stay continuous, and within -90 to 90 degrees of latitude.

#### Scenario: Land and water tile the planet

- **WHEN** the coastline of a planet is traced
- **THEN** the land and water polygons' surface areas add up to the sphere's area within 0.1%, and every cell centre lies in the polygon of its own kind, land or water

#### Scenario: A polar landmass

- **WHEN** the coastline of a planet with land over the north pole is traced
- **THEN** one land polygon contains the north pole, its shoreline is one closed line round the pole, and it has no edge along a meridian

#### Scenario: No seam at a face edge

- **WHEN** a contour line of a planet crosses an edge between two faces of the grid
- **THEN** its two pieces on either side are one line, with no gap and no repeated point
