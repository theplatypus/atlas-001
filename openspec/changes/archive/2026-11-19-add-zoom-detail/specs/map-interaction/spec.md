## MODIFIED Requirements

### Requirement: Selection

Clicking a plate arrow, a control point, a river node, a river or, with borders on, a region SHALL select it, preferring thin features over the region beneath; clicking what is selected, clicking empty ground, or pressing Escape SHALL let it go. Hovering a region with borders on SHALL outline it. A click SHALL select the region whose border, at the current zoom's level of detail, contains the click - the region the user sees the click in.

#### Scenario: Clicking a selected region again

- **WHEN** a selected region is clicked again
- **THEN** nothing is selected

#### Scenario: Clicking inside a detailed bulge of a border

- **WHEN** at close zoom a click falls inside a wiggle of region A's detailed border that bulges past the stored border into region B
- **THEN** region A is selected

### Requirement: Draggable place pin

Right-clicking the map SHALL drop a pin with the details of the place - coordinates, elevation, biome, temperature and seasons, rainfall, growing season; the region and its averages; the landmass or water body; the lake (kind, area, depth, outlet) or the water flow in m³/s; the plate, its motion and uplift. Land or sea, elevation and the region SHALL be read from the detail model at the current zoom's level of detail, so the pin reports what the map shows. Dragging the pin SHALL update the details as it moves; the details SHALL follow regenerations and changes of zoom; clicking the map SHALL leave the pin; closing the details or pressing Escape SHALL remove it.

#### Scenario: Dragging the pin

- **WHEN** the pin is dragged elsewhere
- **THEN** the details show the new place

#### Scenario: A pin in a cove only visible close up

- **WHEN** at zoom 14 the pin is dropped in a cove that the detailed coast shows as sea, where the stored world is land
- **THEN** the details say sea, with a depth below 0 m

#### Scenario: The same place at far zoom

- **WHEN** the map is then zoomed out to where the cove is not drawn
- **THEN** the details say land, as the map now shows
