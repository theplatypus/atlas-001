# editor-session Specification

## Purpose

Defines the editor around the map: welcoming a visitor with a world, seeds and sizes, regeneration modes, saving and loading worlds, and panels that give way to the map.

## Requirements

### Requirement: Welcome with a random world

Until there is a world, generated or imported, the map SHALL show a welcome card offering the world size and "Generate a world", which generates a world from a random seed. When worlds are saved in the browser, the card SHALL first offer to continue the last one, and list the other recent worlds. No saved world SHALL be loaded before it is chosen. The card SHALL disappear once there is a world. Until the world is there to be drawn, a bare globe SHALL stand in place of the map, turning slowly unless reduced motion is asked for, and no relief SHALL be drawn.

#### Scenario: A first visit

- **WHEN** the editor is opened and "Generate a world" is used
- **THEN** the card disappears, a world is generated, and the seed field shows the seed picked

#### Scenario: Coming back

- **WHEN** a world is generated and edited, the editor is closed and opened again, and "Continue" is used
- **THEN** the same world is on the map, every artifact with the hash it had, and nothing is regenerated

### Requirement: Readable random seeds

A random seed SHALL be two geographic words and a number from 0 to 99, like `cobalt-fjord-42`. Picking it SHALL be the only random choice outside generation; everything after SHALL follow from the seed.

#### Scenario: Seeds vary and read well

- **WHEN** many random seeds are drawn
- **THEN** each matches words-words-number, and nearly all differ

### Requirement: Seed field and generation

The seed field SHALL show the seed of the world on the map however it got there, without overwriting a seed being typed. "Generate new world" SHALL replace the current world, which stays among the recent worlds, and run the whole pipeline on the seed in the field at the chosen size, and a dice button SHALL generate a world from a new random seed.

#### Scenario: The dice

- **WHEN** the dice is pressed
- **THEN** a new world is generated and the seed field shows a different seed

#### Scenario: A slip of the dice

- **WHEN** the dice is pressed on a world with edits, and the way back offered in the status line is used
- **THEN** the world from before is on the map again with its edits, without being regenerated

### Requirement: Auto-regeneration

"Auto-regenerate after edits" (on by default) SHALL re-run stale stages when an edit lands, on drag end; turned off, edits SHALL only mark stages dirty, and the map SHALL dim region fills, dash their borders and show a banner with a regenerate button while regions are out of date.

#### Scenario: Manual regeneration

- **WHEN** auto-regeneration is off and a control point is moved
- **THEN** the regions are dirty, the stale banner shows, and "Run stale" makes them valid again

### Requirement: Generation progress

While stages run, the editor SHALL show over the map the name of the stage under way and roughly how much of the run is behind it, weighing each stage by how long it usually takes. The share SHALL never go back during a run. It SHALL be gone once the run ends, and a run too short to follow SHALL NOT show it.

#### Scenario: Making a planet

- **WHEN** a planet is being generated
- **THEN** the stages are named one after another with a growing percentage, until the planet is drawn

### Requirement: Export and import

Export SHALL download the whole world, edit log included, as a binary file named `<world id>.world`. "Export recipe" SHALL download the world's recipe as `<world id>.recipe.world`. Import SHALL load a `.world` file, a `.recipe.world` file or a `.world.json` file exported by an earlier build, recognising which it is from the file's first bytes rather than its name. A recipe SHALL be regenerated once it is loaded, and any stage whose output differs from the saved recipe SHALL be named in the status line. A failed import SHALL report the failure without losing the current world. A world SHALL only be exported between runs, never half made.

#### Scenario: Reloading an exported world

- **WHEN** a world is exported, the editor reloaded and the file imported
- **THEN** the same regions, geometries and edits are back

#### Scenario: Reloading an older JSON export

- **WHEN** a `.world.json` file exported by the previous build is imported
- **THEN** the same regions, geometries and edits are back

#### Scenario: Reloading a recipe

- **WHEN** a world with a moved control point is exported as a recipe, the editor reloaded in the same browser and the recipe imported
- **THEN** the world is regenerated with the control point where it was moved, the same regions as before, and no stage reported as different

#### Scenario: A file that is not a world

- **WHEN** a truncated `.world` file or a text file that is neither a world nor JSON is imported
- **THEN** the status line reports that the import failed and the world on the map is unchanged

### Requirement: Panels give way to the map

Both side panels SHALL collapse with handles at the edges of the map and SHALL start collapsed when the window is too narrow for three columns.

#### Scenario: A narrow window

- **WHEN** the editor opens in a window narrower than 1100 px
- **THEN** both panels start collapsed and the map keeps the width

### Requirement: Choosing the world size

The size control, in the World panel and on the welcome card alike, SHALL offer the Region, Continent and Planet presets and a Custom option. Choosing Custom SHALL show inputs for width and height in degrees and centre latitude and longitude, starting from the footprint of the size selected before, and SHALL show the footprint that will actually be used once limits are applied. The same size choice SHALL be shared by both places. "Generate new world", the dice and "Generate a world" SHALL build the world at the chosen size. A world whose extent matches no preset - generated at a custom size or imported - SHALL show its footprint in the size control.

#### Scenario: Generating at a custom size

- **WHEN** Custom is chosen in the World panel, width 90 and height 30 entered, and "Generate new world" used
- **THEN** the new world's extent is 90 by 30 degrees around the entered centre

#### Scenario: Custom from the welcome card

- **WHEN** a visitor chooses Custom on the welcome card, enters a size and uses "Generate a world"
- **THEN** a world is generated from a random seed at that size, and the World panel shows the same custom size

#### Scenario: Custom starts from the previous size

- **WHEN** Continent is selected and then Custom
- **THEN** the inputs show width 120, height 80 and a centre at 0 degrees east and 30 degrees north

#### Scenario: Limits are shown, not hidden

- **WHEN** a centre latitude of 80 is entered with height 40
- **THEN** the control shows that the world will span 45 to 85 degrees north

#### Scenario: An imported world of another size

- **WHEN** a world saved at a custom size is imported
- **THEN** the size control shows Custom with that world's footprint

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
