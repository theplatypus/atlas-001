# Spec Delta

## ADDED Requirements

### Requirement: Worlds are saved in the browser

The editor SHALL save the world on the map in the browser's own storage, without being asked, within a few seconds of the last edit or run. A world SHALL only be saved between runs, never half made, and SHALL be saved as it stands when stages are stale. What is saved SHALL be the whole world, as an exported file holds it, so that a later version of the app opens it unchanged. Saved worlds SHALL NOT leave the browser.

Two tabs SHALL NOT overwrite each other's worlds. A saved world that cannot be opened SHALL be reported in the status line, and SHALL stay in the list.

#### Scenario: An edit survives a reload

- **WHEN** a control point is moved, the world regenerates, five seconds pass and the page is reloaded
- **THEN** continuing the world shows the control point where it was moved, and the edit in its log

#### Scenario: A run is not saved half made

- **WHEN** the page is closed while a planet is regenerating after an edit
- **THEN** the world saved is the one from before that run, and it opens without error

#### Scenario: Two tabs

- **WHEN** two tabs each generate a world and both are closed
- **THEN** both worlds are among the recent worlds

### Requirement: Recent worlds

The World panel SHALL list the ten worlds last worked on, latest first, each with its seed, its size and when it was last changed. Choosing one SHALL put it on the map, and SHALL keep the world it replaces. Each SHALL be removable from the list, which removes it from the browser. The two latest SHALL open as they were saved; older ones MAY be regenerated from their recipe, and any stage that comes out different SHALL then be reported as for an imported recipe.

#### Scenario: An older world

- **WHEN** five worlds are generated in turn and the first is chosen from the list
- **THEN** it is on the map with its seed, its size and its edits, and the fifth is in the list

#### Scenario: Removing a world

- **WHEN** a world is removed from the list and the editor is reloaded
- **THEN** it is not in the list

### Requirement: Leaving with unsaved work

Closing or reloading the page SHALL ask for confirmation only while the world has changes that are not saved yet. When the browser cannot store worlds, or has no room left, the editor SHALL say so once in the session, and SHALL then ask for confirmation before the world is replaced or the page closed, if it has edits made since it was last exported.

#### Scenario: Leaving

- **WHEN** the page is closed right after an edit, before it is saved
- **THEN** the browser asks for confirmation; closed once the edit is saved, it does not

#### Scenario: A browser that stores nothing

- **WHEN** storage is unavailable, a world is edited and the dice is pressed
- **THEN** the editor asks before replacing the world, and declining leaves it and its edits as they were

## MODIFIED Requirements

### Requirement: Welcome with a random world

Until there is a world, generated or imported, the map SHALL show a welcome card offering the world size and "Generate a world", which generates a world from a random seed. When worlds are saved in the browser, the card SHALL first offer to continue the last one, and list the other recent worlds. No saved world SHALL be loaded before it is chosen. The card SHALL disappear once there is a world. Until the world is there to be drawn, a bare globe SHALL stand in place of the map, turning slowly unless reduced motion is asked for, and no relief SHALL be drawn.

#### Scenario: A first visit

- **WHEN** the editor is opened and "Generate a world" is used
- **THEN** the card disappears, a world is generated, and the seed field shows the seed picked

#### Scenario: Coming back

- **WHEN** a world is generated and edited, the editor is closed and opened again, and "Continue" is used
- **THEN** the same world is on the map, every artifact with the hash it had, and nothing is regenerated

### Requirement: Seed field and generation

The seed field SHALL show the seed of the world on the map however it got there, without overwriting a seed being typed. "Generate new world" SHALL replace the current world, which stays among the recent worlds, and run the whole pipeline on the seed in the field at the chosen size, and a dice button SHALL generate a world from a new random seed.

#### Scenario: The dice

- **WHEN** the dice is pressed
- **THEN** a new world is generated and the seed field shows a different seed

#### Scenario: A slip of the dice

- **WHEN** the dice is pressed on a world with edits, and the way back offered in the status line is used
- **THEN** the world from before is on the map again with its edits, without being regenerated
