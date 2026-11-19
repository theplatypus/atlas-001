## MODIFIED Requirements

### Requirement: Layers menu on the map

A layers menu SHALL open from a button on the map showing the current map, and offer, in order: the map (relief, biomes, temperature with annual, warmest and coldest month, moisture, growing season, tectonic uplift, blank) with hillshade; regions (a tint - none, land and sea, plates, debug colours - and "Borders and selection"); what is drawn on top (coastline, rivers, lakes, contours with their interval and their style - plain or illuminated -, sea ice, plate boundaries, adjacency links); handles; and display (flat map or globe, Detail). Escape or a press anywhere outside the menu SHALL close it.

#### Scenario: Clicking the map closes the menu

- **WHEN** the menu is open and the map is clicked
- **THEN** the menu closes

#### Scenario: The contour style is next to the interval

- **WHEN** the layers menu is open with contours shown
- **THEN** a style choice of plain or illuminated is offered beside the contour interval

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
