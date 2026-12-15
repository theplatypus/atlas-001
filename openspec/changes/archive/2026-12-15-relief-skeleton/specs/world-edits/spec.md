# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
