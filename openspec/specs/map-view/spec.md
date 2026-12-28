# map-view Specification

## Purpose

Defines what the map shows and how the user chooses it: a layers menu on the map, a default view for new worlds, and views that follow the pipeline stage being worked on.

## Requirements

### Requirement: Layers menu on the map

A layers menu SHALL open from a button on the map showing the current map. It SHALL offer, in order:

- the map (relief, biomes, temperature with annual, warmest and coldest month, moisture, growing season, tectonic uplift, blank) with hillshade;
- regions (a tint - none, land and sea, plates, debug colours - and "Borders and selection");
- what is drawn on top (coastline, rivers, lakes, contours with their interval, their style - plain or illuminated - and "Contour heights", sea ice, plate boundaries, hotspots and sutures, adjacency links);
- handles;
- display (flat map or globe, 3D relief, Detail).

Escape or a press anywhere outside the menu SHALL close it.

#### Scenario: Clicking the map closes the menu

- **WHEN** the menu is open and the map is clicked
- **THEN** the menu closes

#### Scenario: The contour style is next to the interval

- **WHEN** the layers menu is open with contours shown
- **THEN** a style choice of plain or illuminated is offered beside the contour interval

#### Scenario: Contour heights beside the contour style

- **WHEN** the layers menu is open with contours shown
- **THEN** "Contour heights" is offered, checked by default, beside the contour interval and style, and not at all while contours are hidden

#### Scenario: 3D relief is a display choice

- **WHEN** the layers menu is open
- **THEN** the display section offers "3D relief" after flat map or globe, with no exaggeration to set, on or off

#### Scenario: Hotspots and sutures over the map

- **WHEN** "Hotspots and sutures" is turned on
- **THEN** the map draws each hotspot as a point, its track as a line running from it, and the sutures as lines, over whichever map is shown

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

A new world SHALL open on the default view: relief with hillshade, contours, coastline, rivers, lakes and sea ice shown; no region tint, no region borders, no plate boundaries, no hotspots and sutures, and no handles; the inspector on the region graph.

#### Scenario: Generating returns to the default view

- **WHEN** a new world is generated after layers were changed
- **THEN** the map shows the default view

### Requirement: Views follow the pipeline stage

Opening a stage in the pipeline SHALL switch the map to what that stage is about, as changes from the default view:

- control points and regions with borders and control point handles;
- the regions in debug colours;
- land and sea;
- plates with boundaries and motion arrows;
- the uplift field;
- for the hotspots stage and the intra-plate stage, hotspots, their tracks and sutures over the relief, with plate boundaries, motion arrows and hotspot handles;
- for the relief skeleton stage, the relief with hillshade and relief skeleton handles, without contours;
- the relief without water;
- temperature;
- moisture with rivers and lakes;
- rivers with node handles and the river inspector;
- biomes.

Moving between stages SHALL keep the view from before the first was opened, and closing the stage SHALL restore it.

#### Scenario: Opening and closing a stage

- **WHEN** the plates stage is opened, then the rivers stage, then the rivers stage is closed
- **THEN** the map first shows plates and their arrows, then river node handles, then returns to the view from before the plates stage was opened

#### Scenario: Opening the intra-plate stage

- **WHEN** the hotspots stage or the intra-plate stage is opened
- **THEN** the map shows the relief with hotspots, their tracks and sutures, plate boundaries and motion arrows, with hotspot handles, without rivers, lakes or contours

#### Scenario: Opening the relief skeleton stage

- **WHEN** the relief skeleton stage is opened
- **THEN** the map shows the relief with hillshade and the ridges and valleys with their handles, without contours

### Requirement: Flat map or globe

The map SHALL switch between a flat map and a globe, framing a planet whole rather than fitting its bounds, and refitting only when the world's size or shape changes. Going from a bounded world to a planet, generated or imported, SHALL switch to the globe, and from a planet to a bounded world, to the flat map; between two worlds of the same kind the shape chosen SHALL be kept. The flat map SHALL use the Web Mercator projection and show a planet up to ±85.05 degrees of latitude. The globe SHALL show the whole planet: above 85.05 degrees it SHALL draw the same fields, shapes and rivers, in the same colours and shading as the map beside them. Labels, handles and picking MAY stop at 85.05 degrees.

#### Scenario: A planet on a globe

- **WHEN** a planet is shown on the globe
- **THEN** the whole planet is in view

#### Scenario: Generating a planet

- **WHEN** a planet is generated while a bounded world, or none, is on the map
- **THEN** the map switches to the globe

#### Scenario: A planet kept flat

- **WHEN** the flat map is chosen for a planet and another planet is generated
- **THEN** the map stays flat

#### Scenario: The poles on the globe

- **WHEN** the globe is turned so that a pole faces the viewer, on the relief map and on the biome map
- **THEN** the cap above 85.05 degrees shows the planet's own colours, coast, sea ice and rivers, with no visible edge at 85.05 degrees and no streaks towards the pole

#### Scenario: The flat map stops at its limit

- **WHEN** a planet is shown on the flat map
- **THEN** the map shows latitudes up to ±85.05 degrees, and nothing above them

### Requirement: Relief drawn from elevation tiles

The relief map SHALL be drawn from tiles of elevation - stored elevation at far zoom, detailed elevation at close zoom - coloured and hillshaded cartographically. Below 1,200 m the colours SHALL be the elevation colours as before. Above that, ground SHALL turn to bare rock tones where the warmest month at the detailed elevation is cool enough to be above the treeline, and snow SHALL lie only where the warmest month stays below freezing at the detailed elevation - the world's stored summer temperature corrected by the lapse rate for the difference between detailed and stored elevation, or a latitude-based snowline when the world has no climate - and only on slopes gentle enough to hold it, steep faces staying rock, with no hard edge between snow and rock. The hillshading SHALL take slope in metres of rise per metre of ground, with a vertical exaggeration that decreases as one zooms in and is no more than 20× at any zoom, exaggerated slopes compressed so that the steepest stay short of vertical, light from several weighted directions around the north-west, and gentle darkening of steep slopes. Flat ground SHALL keep its unshaded colour exactly, slopes turned away from the main light SHALL stay readable rather than black, and steep slopes facing the light SHALL stay about as bright as flat ground. Inside a lake - its stored outline at far zoom, its detailed outline past the stored scale - the relief SHALL keep the colour of the lake bed, as the sea keeps the colour of its depth, and SHALL NOT be shaded. In 3D relief this shading SHALL give way to the light that follows the view (see `terrain-3d`). "Shade the relief" SHALL turn the shading on and off. Neighbouring tiles SHALL show no seam in colour or shading, and nothing SHALL be drawn outside a bounded world. Other field maps (temperature, moisture, growing season, tectonic uplift) SHALL be drawn as before.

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
- **THEN** each pixel has exactly its unshaded colour

#### Scenario: Lakes are not shaded

- **WHEN** shaded relief is drawn over a lake whose bed slopes, at far zoom and at level 6
- **THEN** each pixel inside the lake has exactly the unshaded colour of its bed

#### Scenario: Lowland colours are unchanged

- **WHEN** relief is drawn on ground below 1,200 m
- **THEN** its unshaded colour is the elevation colour it had before this change

#### Scenario: Snow follows the climate

- **WHEN** two summits of the same height are drawn, one where the warmest month at that height stays below freezing and one where it does not
- **THEN** the first is snow-covered on its gentle slopes and the second is bare rock

#### Scenario: Steep faces stay rock

- **WHEN** a slope steeper than about 40 degrees lies above the snowline
- **THEN** it is drawn in rock tones, not snow

#### Scenario: Exaggeration eases off up close

- **WHEN** the same gentle or moderate slope (up to a 5% grade) is shaded at zoom 7 and at zoom 13
- **THEN** it is shaded less strongly at zoom 13: less contrast between it facing the light and facing away

#### Scenario: Sunlit mountainsides are not dulled

- **WHEN** a steep slope faces the main light, at any zoom
- **THEN** it is at least nine tenths as bright as flat ground

#### Scenario: Slopes away from the light stay readable

- **WHEN** a steep slope faces south-east, away from the main light
- **THEN** it is darker than flat ground but keeps a visible share of its colour
