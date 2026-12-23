# map-interaction Specification

## Purpose

Defines what the user can do on the map itself: select things, drag one kind of handle at a time, pin a place to read everything known about it, and measure distances.

## Requirements

### Requirement: Selection

Clicking a plate arrow, a control point, a river node, a river or, with borders on, a region SHALL select it, preferring thin features over the region beneath; clicking what is selected, clicking empty ground, or pressing Escape SHALL let it go. Hovering a region with borders on SHALL outline it. A click SHALL select the region whose border, at the current zoom's level of detail, contains the click - the region the user sees the click in.

#### Scenario: Clicking a selected region again

- **WHEN** a selected region is clicked again
- **THEN** nothing is selected

#### Scenario: Clicking inside a detailed bulge of a border

- **WHEN** at close zoom a click falls inside a wiggle of region A's detailed border that bulges past the stored border into region B
- **THEN** region A is selected

### Requirement: One kind of handle at a time

The handles setting SHALL offer region control points, river nodes, plate motion arrows, hotspots, relief skeleton or none, showing only that kind. Relief skeleton handles SHALL draw the ridges in orange and the valleys in blue, as their curves, with a handle on each anchor and larger handles where tributaries join. Only the anchors of valleys and ridges big enough to see at the current zoom SHALL get handles, never more than about 2,000 at once.

Dragging a control point SHALL move it, dragging a river node SHALL bend the rivers meeting it, dragging a plate arrow's tip SHALL set the plate's speed and heading, dragging a hotspot SHALL move it, and dragging a skeleton anchor SHALL move it. While a skeleton anchor is dragged, its curves and those of the tributaries joining at it SHALL follow, over the terrain as it was. Each drag SHALL record an edit on release, never mid-drag, tracked on the window so releasing over a panel still ends it. A press and release in place SHALL be a click, not an edit, and clicking a hotspot, a valley or a ridge SHALL select it. Shift-click SHALL add a hotspot while the handles are hotspots, nothing while they are the relief skeleton, and a control point otherwise.

#### Scenario: Switching handles

- **WHEN** handles change from regions to rivers to plates to hotspots to relief skeleton to none
- **THEN** only control points, then only river nodes, then only plate arrows, then only hotspots, then only ridges and valleys with their anchors are shown as handles, then none, while plate boundaries stay their own choice

#### Scenario: A drag released over a panel

- **WHEN** a control point drag is released over the side panel
- **THEN** the edit is recorded, map panning is restored and every point lies in its own cell

#### Scenario: Dragging and adding hotspots

- **WHEN** the handles are hotspots, a hotspot is dragged to a new place, and the map is shift-clicked elsewhere
- **THEN** the hotspot moves there with its track regenerated, a new hotspot appears where the map was shift-clicked, and no control point is added

#### Scenario: Dragging a confluence

- **WHEN** the handles are the relief skeleton and the anchor where two tributaries join a trunk is dragged and released
- **THEN** during the drag the trunk and both tributaries follow it, and after release one edit is logged and the terrain and rivers regenerate with the valleys there

### Requirement: Draggable place pin

Right-clicking the map SHALL drop a pin with the details of the place - coordinates, elevation, biome, temperature and seasons, rainfall, growing season; the region and its averages; the landmass or water body; the lake (kind, area, depth, outlet) or the water flow in m³/s; the plate, its motion and uplift. Land or sea, whether it is in a lake, elevation and the region SHALL be read from the detail model at the current zoom's level of detail, so the pin reports what the map shows. In a lake, the elevation SHALL be the lake's water level, with the depth of water at the pin beside it. Dragging the pin SHALL update the details as it moves; the details SHALL follow regenerations and changes of zoom; clicking the map SHALL leave the pin; closing the details or pressing Escape SHALL remove it.

#### Scenario: Dragging the pin

- **WHEN** the pin is dragged elsewhere
- **THEN** the details show the new place

#### Scenario: A pin in a cove only visible close up

- **WHEN** at zoom 14 the pin is dropped in a cove that the detailed coast shows as sea, where the stored world is land
- **THEN** the details say sea, with a depth below 0 m

#### Scenario: The same place at far zoom

- **WHEN** the map is then zoomed out to where the cove is not drawn
- **THEN** the details say land, as the map now shows

#### Scenario: A pin on a lake

- **WHEN** at zoom 12 the pin is dropped inside a lake's detailed outline
- **THEN** the details name the lake, give its water level as the elevation, and give the depth of water there as the water level less the detailed bed, at least 1 m

### Requirement: Ruler

A ruler button beside the zoom buttons SHALL, while on, measure instead of select: the first click sets a start, the distance follows the cursor, the second click fixes the end and a third starts a new measure. It SHALL show the great-circle distance on an Earth-sized world (metres below 1 km, one decimal below 100 km, whole kilometres above) and draw the great-circle arc, continuous across the antimeridian, with both ends marked. Handles SHALL not drag while it is on, and Escape or the button SHALL put it away.

#### Scenario: Measuring

- **WHEN** two points are clicked with the ruler on
- **THEN** the label shows their great-circle distance within 1%, both ends are marked, and nothing is selected

### Requirement: Interaction on raised, tilted ground

With 3D relief on, the following SHALL act on the point of raised ground under the cursor, the place the user sees, not the point of the flat map beneath it:

- clicking and hovering;
- dragging handles;
- dropping and dragging the pin;
- the ruler.

Everything else about them SHALL be as on the flat map, at any tilt and rotation. If the cursor is over sky beyond the horizon, a click SHALL select nothing and leave the pin and the ruler as they were.

#### Scenario: Selecting a region on a mountainside

- **WHEN** with 3D relief on and the map tilted, a region on a raised mountainside is clicked
- **THEN** that region is selected, not the region of the flat point behind it

#### Scenario: A pin on a summit

- **WHEN** with 3D relief on the pin is dropped on a raised summit
- **THEN** the details describe the summit, with the elevation of the ground under the cursor

#### Scenario: Dragging a control point on tilted ground

- **WHEN** with 3D relief on and the map tilted, a control point is dragged and released
- **THEN** the point lands where it was released on the ground, and one edit is recorded

#### Scenario: Measuring across a valley

- **WHEN** with 3D relief on two points either side of a valley are clicked with the ruler
- **THEN** the label shows their great-circle distance, as it would on the flat map

#### Scenario: Clicking the sky

- **WHEN** with the map tilted far enough to show the sky, the sky is clicked, then right-clicked
- **THEN** nothing is selected and no pin is dropped
