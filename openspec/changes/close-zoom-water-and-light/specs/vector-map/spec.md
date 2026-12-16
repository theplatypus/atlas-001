# Spec Delta

## MODIFIED Requirements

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
