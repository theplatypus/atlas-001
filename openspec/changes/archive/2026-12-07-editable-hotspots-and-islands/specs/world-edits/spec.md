# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
