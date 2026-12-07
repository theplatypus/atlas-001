# Spec Delta

## MODIFIED Requirements

### Requirement: One kind of handle at a time

The handles setting SHALL offer region control points, river nodes, plate motion arrows, hotspots or none, showing only that kind. Dragging a control point SHALL move it, dragging a river node SHALL bend the rivers meeting it, dragging a plate arrow's tip SHALL set the plate's speed and heading, and dragging a hotspot SHALL move it; each SHALL record an edit on release, never mid-drag, tracked on the window so releasing over a panel still ends it. A press and release in place SHALL be a click, not an edit, and clicking a hotspot SHALL select it. Shift-click SHALL add a hotspot while the handles are hotspots, and a control point otherwise.

#### Scenario: Switching handles

- **WHEN** handles change from regions to rivers to plates to hotspots to none
- **THEN** only control points, then only river nodes, then only plate arrows, then only hotspots are shown as handles, then none, while plate boundaries stay their own choice

#### Scenario: A drag released over a panel

- **WHEN** a control point drag is released over the side panel
- **THEN** the edit is recorded, map panning is restored and every point lies in its own cell

#### Scenario: Dragging and adding hotspots

- **WHEN** the handles are hotspots, a hotspot is dragged to a new place, and the map is shift-clicked elsewhere
- **THEN** the hotspot moves there with its track regenerated, a new hotspot appears where the map was shift-clicked, and no control point is added
