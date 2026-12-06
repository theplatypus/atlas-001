# Spec Delta

## MODIFIED Requirements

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
- hotspots, their tracks and sutures over the relief, with plate boundaries and motion arrows;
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

- **WHEN** the intra-plate stage is opened
- **THEN** the map shows the relief with hotspots, their tracks and sutures, plate boundaries and motion arrows, without rivers, lakes or contours
