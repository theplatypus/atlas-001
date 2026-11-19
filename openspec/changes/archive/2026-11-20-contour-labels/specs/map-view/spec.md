# Spec Delta

## MODIFIED Requirements

### Requirement: Layers menu on the map

A layers menu SHALL open from a button on the map showing the current map, and offer, in order: the map (relief, biomes, temperature with annual, warmest and coldest month, moisture, growing season, tectonic uplift, blank) with hillshade; regions (a tint - none, land and sea, plates, debug colours - and "Borders and selection"); what is drawn on top (coastline, rivers, lakes, contours with their interval, their style - plain or illuminated - and "Contour heights", sea ice, plate boundaries, adjacency links); handles; and display (flat map or globe, 3D relief with its exaggeration, Detail). Escape or a press anywhere outside the menu SHALL close it.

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
- **THEN** the display section offers "3D relief" after flat map or globe, and its exaggeration only while it is on
