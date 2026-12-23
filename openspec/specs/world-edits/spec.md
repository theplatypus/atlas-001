# world-edits Specification

## Purpose

Defines manual edits as semantic, replayable operations recorded in the world's edit log, so hand changes survive regeneration without generation code knowing anything about editing.

## Requirements

### Requirement: Edits are semantic and logged

Every manual change SHALL be recorded as a semantic operation in the world's edit log, naming its target artifact. The operations SHALL be:

- move, add and remove a control point;
- lock or unlock a control point;
- override a region's land or sea state;
- move a river node;
- set a plate's motion;
- move, add and remove a hotspot;
- move a relief skeleton anchor;
- remove a valley;
- set a stage parameter.

#### Scenario: An edit is recorded

- **WHEN** a control point is dragged to a new position
- **THEN** the edit log gains one move operation for that point and the edit count increases by one

### Requirement: Edits are replayed after their stage

When a stage regenerates an artifact, the pipeline SHALL replay every logged edit targeting that artifact on top of the fresh result, in order. Generation stages SHALL NOT read the edit log.

#### Scenario: An override survives regeneration

- **WHEN** a region is set to land by hand and the land mask is regenerated
- **THEN** the region is still land and marked as overridden

### Requirement: Applying an edit invalidates only what follows

Recording an edit SHALL apply it to its target in place and mark only downstream artifacts dirty; the edited artifact itself SHALL stay valid.

#### Scenario: Moving a river node

- **WHEN** a river node is moved
- **THEN** the reaches meeting it bend to follow it, eased so their far ends stay put, their lengths and slopes are updated, and nothing else is regenerated

#### Scenario: Setting a plate's motion

- **WHEN** a plate's speed and heading are set
- **THEN** the plates stay valid, the plate is marked as edited, and tectonics, height and everything after them become dirty

#### Scenario: Editing a hotspot

- **WHEN** a hotspot is moved, added or removed
- **THEN** the hotspots stay valid with the edit applied, the intra-plate relief, the height and everything after them become dirty, and the plates and tectonics stay valid

#### Scenario: Editing the relief skeleton

- **WHEN** a skeleton anchor is moved or a valley removed
- **THEN** the skeleton stays valid with the edit applied, the height and everything after it become dirty, and the intra-plate relief and everything before it stay valid

### Requirement: Edits stay inside the world

A position given by an edit outside the world SHALL be clamped just inside the extent, never exactly onto its border. A plate speed SHALL be clamped to at most 20 cm/yr and a heading wrapped to 0-360 degrees.

#### Scenario: A point dropped outside the world

- **WHEN** a control point is released beyond the map edge
- **THEN** it is placed just inside the extent and the regions regenerate without error

### Requirement: Region land overrides shape the mask

Overriding a region's land state SHALL set the region's land state and stamp that region's own polygon into the land mask, on the elevation's grid, including for regions the stage itself would force to sea. The plates and tectonics SHALL treat a region overridden to land as continental crust and one overridden to sea as oceanic crust. The override SHALL reach the elevation only through the stages after the land mask regenerating around the stamped coast: it SHALL NOT write the elevation field directly.

#### Scenario: Overriding an edge region

- **WHEN** a region on the frame of a bounded world, made sea by closed edges, is set to land by hand
- **THEN** it becomes land and the mask holds land on the frame

#### Scenario: An override makes continental crust

- **WHEN** a sea region is set to land by hand and the world regenerates
- **THEN** the plates and tectonics treat it as continental crust, the mask holds land over its polygon except where a continental island's strait keeps sea, and every such land cell is above 0 m in the regenerated elevation

#### Scenario: An override sinks land

- **WHEN** a land region is set to sea by hand and the world regenerates
- **THEN** the plates and tectonics treat it as oceanic crust, the mask holds sea over its polygon, and every cell of its polygon is at or below 0 m in the regenerated elevation except island cells and delta lobes

### Requirement: Hotspot edits

The edit log SHALL hold three hotspot edits, each targeting the hotspots:

- move a hotspot to a position;
- add a hotspot at a position, with a new hand-added identifier;
- remove a hotspot.

Each SHALL be replayed after the hotspots stage. A move or removal naming a hotspot that is not there SHALL change nothing. Positions SHALL be clamped inside the world like every other edit position.

#### Scenario: Hotspot edits replay after regeneration

- **WHEN** a hotspot is moved, one added and one removed, and the hotspots stage then regenerates
- **THEN** the hotspots are as edited and each edit is in the log once

#### Scenario: A hotspot dropped outside the world

- **WHEN** a hotspot is released beyond the map edge
- **THEN** it is placed just inside the extent and the intra-plate relief regenerates without error

### Requirement: Relief skeleton edits

The edit log SHALL hold two relief skeleton edits, each targeting the skeleton:

- move an anchor of a ridge or a valley to a position. Moving an anchor where tributaries join SHALL move the mouth of every tributary joining there with it. A valley's or a ridge's other anchors SHALL keep their positions. The anchor SHALL keep its elevation.
- remove a valley, together with every valley that joins it upstream. The ridges SHALL be kept.

Each SHALL be replayed after the skeleton stage. An edit naming an anchor or valley that is not there SHALL change nothing. Positions SHALL be clamped inside the world like every other edit position. A trunk's outlet anchor SHALL NOT be moved off its outlet: a move that would take it there SHALL leave it where it is.

#### Scenario: Skeleton edits replay after regeneration

- **WHEN** a valley anchor and a ridge anchor are moved and a valley removed, and the skeleton stage then regenerates with the same inputs
- **THEN** the skeleton is as edited and each edit is in the log once

#### Scenario: The terrain follows a moved valley

- **WHEN** a valley anchor is moved 10 km across its valley and the world regenerates
- **THEN** the lowest ground across the valley at that anchor has moved with it, and the river down that valley follows the new line

#### Scenario: A removed valley leaves high ground

- **WHEN** a valley is removed
- **THEN** its tributaries are gone too, and the ground where it ran stands at the height of the high ground around it

#### Scenario: Edits on a changed skeleton

- **WHEN** the plates are edited so that the skeleton regenerates differently
- **THEN** edits naming anchors that no longer exist do nothing, and the stage completes without error
