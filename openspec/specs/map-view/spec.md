# map-view Specification

## Purpose

Defines what the map shows and how the user chooses it: a layers menu on the map, a default view for new worlds, and views that follow the pipeline stage being worked on.

## Requirements

### Requirement: Layers menu on the map

A layers menu SHALL open from a button on the map showing the current map, and offer, in order: the map (relief, biomes, temperature with annual, warmest and coldest month, moisture, growing season, tectonic uplift, blank) with hillshade; regions (a tint - none, land and sea, plates, debug colours - and "Borders and selection"); what is drawn on top (coastline, rivers, lakes, contours with their interval and their style - plain or illuminated -, sea ice, plate boundaries, adjacency links); handles; and display (flat map or globe, Detail). Escape or a press anywhere outside the menu SHALL close it.

#### Scenario: Clicking the map closes the menu

- **WHEN** the menu is open and the map is clicked
- **THEN** the menu closes

#### Scenario: The contour style is next to the interval

- **WHEN** the layers menu is open with contours shown
- **THEN** a style choice of plain or illuminated is offered beside the contour interval

### Requirement: Region tint and borders are independent

A region tint SHALL show whether or not region borders are shown. "Borders and selection" SHALL turn on region borders, which stay over every map and fade as the map zooms out, the hover outline, and selection of regions by clicking.

#### Scenario: A tint without borders

- **WHEN** borders are off and the tint is set to land and sea
- **THEN** the tint is drawn, no borders are drawn, and clicking the map selects no region

### Requirement: Overlays over any map

Rivers (intermittent reaches dashed), lakes by kind (freshwater, saline, salt flat), sea ice and contour lines SHALL be drawable over any map, the field raster included. In the biome map, region-following biomes SHALL be drawn as the region polygons cut by the coast.

#### Scenario: Sea ice over temperature

- **WHEN** the temperature map is shown with sea ice on
- **THEN** sea ice is drawn above the field and the region tint, beneath the region borders

### Requirement: Default view

A new world SHALL open on the default view: relief with hillshade, contours, coastline, rivers, lakes and sea ice shown; no region tint, no region borders, no plate boundaries and no handles; the inspector on the region graph.

#### Scenario: Generating returns to the default view

- **WHEN** a new world is generated after layers were changed
- **THEN** the map shows the default view

### Requirement: Views follow the pipeline stage

Opening a stage in the pipeline SHALL switch the map to what that stage is about - control points and regions with borders and control point handles, the regions in debug colours, land and sea, plates with boundaries and motion arrows, the uplift field, the relief without water, temperature, moisture with rivers and lakes, rivers with node handles and the river inspector, biomes - as changes from the default view. Moving between stages SHALL keep the view from before the first was opened, and closing the stage SHALL restore it.

#### Scenario: Opening and closing a stage

- **WHEN** the plates stage is opened, then the rivers stage, then the rivers stage is closed
- **THEN** the map first shows plates and their arrows, then river node handles, then returns to the view from before the plates stage was opened

### Requirement: Flat map or globe

The map SHALL switch between a flat map and a globe, framing a planet whole rather than fitting its bounds, and refitting only when the world's size or shape changes.

#### Scenario: A planet on a globe

- **WHEN** a planet is shown on the globe
- **THEN** the whole planet is in view

### Requirement: Relief drawn from elevation tiles

The relief map SHALL be drawn from tiles of elevation - stored elevation at far zoom, detailed elevation at close zoom - coloured by height with the same elevation colours as before and hillshaded cartographically: slope taken in metres of rise per metre of ground, a vertical exaggeration that decreases as one zooms in, exaggerated slopes compressed so that the steepest stay short of vertical, light from several weighted directions around the north-west, and gentle darkening of steep slopes. Flat ground SHALL keep its elevation colour exactly, slopes turned away from the main light SHALL stay readable rather than black, and steep slopes facing the light SHALL stay about as bright as flat ground. "Shade the relief" SHALL turn the shading on and off. Neighbouring tiles SHALL show no seam in colour or shading, and nothing SHALL be drawn outside a bounded world. Other field maps (temperature, moisture, growing season, tectonic uplift) SHALL be drawn as before.

#### Scenario: The relief sharpens as one zooms

- **WHEN** the relief map is zoomed from level 6 to level 14
- **THEN** the colours and shading show finer relief at each step, with no blocky cells

#### Scenario: Shading can be turned off

- **WHEN** "Shade the relief" is unchecked on the relief map
- **THEN** the relief keeps its colours and loses its shading

#### Scenario: No seams between tiles

- **WHEN** the relief map is drawn from many tiles
- **THEN** the colour and shading of a pixel do not depend on which tile it falls in

#### Scenario: Flat ground keeps its colour

- **WHEN** shaded relief is drawn over flat land
- **THEN** each pixel has exactly its elevation colour

#### Scenario: Exaggeration eases off up close

- **WHEN** the same gentle or moderate slope (up to a 5% grade) is shaded at zoom 7 and at zoom 13
- **THEN** it is shaded less strongly at zoom 13: less contrast between it facing the light and facing away

#### Scenario: Sunlit mountainsides are not dulled

- **WHEN** a steep slope faces the main light, at any zoom
- **THEN** it is at least nine tenths as bright as flat ground

#### Scenario: Slopes away from the light stay readable

- **WHEN** a steep slope faces south-east, away from the main light
- **THEN** it is darker than flat ground but keeps a visible share of its colour
