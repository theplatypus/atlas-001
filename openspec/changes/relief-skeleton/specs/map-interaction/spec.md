# Spec Delta

## MODIFIED Requirements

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
