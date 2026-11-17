# map-interaction Specification

## Purpose

Defines what the user can do on the map itself: select things, drag one kind of handle at a time, pin a place to read everything known about it, and measure distances.

## Requirements

### Requirement: Selection

Clicking a plate arrow, a control point, a river node, a river or, with borders on, a region SHALL select it, preferring thin features over the region beneath; clicking what is selected, clicking empty ground, or pressing Escape SHALL let it go. Hovering a region with borders on SHALL outline it.

#### Scenario: Clicking a selected region again

- **WHEN** a selected region is clicked again
- **THEN** nothing is selected

### Requirement: One kind of handle at a time

The handles setting SHALL offer region control points, river nodes, plate motion arrows or none, showing only that kind. Dragging a control point SHALL move it, dragging a river node SHALL bend the rivers meeting it, and dragging a plate arrow's tip SHALL set the plate's speed and heading; each SHALL record an edit on release, never mid-drag, tracked on the window so releasing over a panel still ends it. A press and release in place SHALL be a click, not an edit. Shift-click SHALL add a control point.

#### Scenario: Switching handles

- **WHEN** handles change from regions to rivers to plates to none
- **THEN** only control points, then only river nodes, then only plate arrows are shown, then none, while plate boundaries stay their own choice

#### Scenario: A drag released over a panel

- **WHEN** a control point drag is released over the side panel
- **THEN** the edit is recorded, map panning is restored and every point lies in its own cell

### Requirement: Draggable place pin

Right-clicking the map SHALL drop a pin with the details of the place - coordinates, elevation, biome, temperature and seasons, rainfall, growing season; the region and its averages; the landmass or water body; the lake (kind, area, depth, outlet) or the water flow in m³/s; the plate, its motion and uplift. Dragging the pin SHALL update the details as it moves; the details SHALL follow regenerations; clicking the map SHALL leave the pin; closing the details or pressing Escape SHALL remove it.

#### Scenario: Dragging the pin

- **WHEN** the pin is dragged elsewhere
- **THEN** the details show the new place

### Requirement: Ruler

A ruler button beside the zoom buttons SHALL, while on, measure instead of select: the first click sets a start, the distance follows the cursor, the second click fixes the end and a third starts a new measure. It SHALL show the great-circle distance on an Earth-sized world (metres below 1 km, one decimal below 100 km, whole kilometres above) and draw the great-circle arc, continuous across the antimeridian, with both ends marked. Handles SHALL not drag while it is on, and Escape or the button SHALL put it away.

#### Scenario: Measuring

- **WHEN** two points are clicked with the ruler on
- **THEN** the label shows their great-circle distance within 1%, both ends are marked, and nothing is selected
