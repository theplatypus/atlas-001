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
- name the world;
- add, change, move and remove a label;
- set a stage parameter.

#### Scenario: An edit is recorded

- **WHEN** a control point is dragged to a new position
- **THEN** the edit log gains one move operation for that point and the edit count increases by one

#### Scenario: Names in a recipe

- **WHEN** a world is named, two places are labelled and one label is moved, and the world is saved as a recipe and opened again
- **THEN** it has its name and both labels, the moved one where it was moved to

#### Scenario: An edit on a label that is gone

- **WHEN** the log holds a change to a label that an earlier edit removed
- **THEN** the change does nothing, and the world opens without error
