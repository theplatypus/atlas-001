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

### Requirement: Undoing and redoing edits

The last step taken in the session SHALL be undoable, and the ones before it in turn, back to the world as it was generated, imported or opened. A step is everything one action changed: one edit, or all the parameters it set. Undoing SHALL take the step's edits out of the edit log and leave every artifact as it was before them, once stale stages have run. Undoing a parameter SHALL bring back the value it had, whether or not that is the stage's default.

A step undone SHALL be redoable, with the same edits and identifiers, until a new edit is made. The history SHALL be emptied when the world is replaced, and SHALL NOT be saved with it.

Undoing and redoing SHALL follow the auto-regeneration setting as edits do: the edited artifact is brought up to date, and the stages after it regenerate at once or are marked stale. Asked for during a run, they SHALL wait for it to end.

#### Scenario: Back to the same world

- **WHEN** an edit of any kind is made on a region, the world regenerates, and the edit is undone
- **THEN** every artifact has the hash it had before the edit, and the edit log no longer holds the edit

#### Scenario: Redoing

- **WHEN** a hotspot is added, then moved, both are undone, and both redone
- **THEN** the hotspot is where it was moved to, with the identifier it had, and every artifact has the hash it had before the undo

#### Scenario: A topic reset is one step

- **WHEN** a topic with three changed parameters is reset and that is undone once
- **THEN** all three have their changed values again, and the world has regenerated once

#### Scenario: A new edit ends redo

- **WHEN** an edit is undone and another is made
- **THEN** nothing can be redone

#### Scenario: With auto-regeneration off

- **WHEN** auto-regeneration is off, a control point is moved and the move is undone
- **THEN** the control point is back where it was, the control points are valid, and the regions stay stale until they are run

#### Scenario: Exported after an undo

- **WHEN** a valley is removed, the removal is undone, and the world is exported as a recipe and opened again
- **THEN** the valley is there, and no stage is reported as different

### Requirement: Undo and redo controls

The map SHALL have an undo and a redo button, each naming the step it would act on, and disabled when there is none. Ctrl+Z, or Cmd+Z on a Mac, SHALL undo; the same with Shift, or Ctrl+Y, SHALL redo. The shortcuts SHALL do nothing to the world while a text or number field has the focus or a dialog is open. The status line SHALL say what was undone or redone.

#### Scenario: From the keyboard

- **WHEN** a control point is dragged and Ctrl+Z, or Cmd+Z on a Mac, is pressed
- **THEN** the point goes back, the world regenerates, and the status line says the move was undone

#### Scenario: Typing in a field

- **WHEN** the seed field has the focus and Ctrl+Z, or Cmd+Z on a Mac, is pressed after an edit
- **THEN** the edit stays
