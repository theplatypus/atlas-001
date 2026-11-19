# editor-session Specification

## Purpose

Defines the editor around the map: welcoming a visitor with a world, seeds and sizes, regeneration modes, saving and loading worlds, and panels that give way to the map.

## Requirements

### Requirement: Welcome with a random world

Until there is a world, generated or imported, the map SHALL show a welcome card offering the world size and "Generate a world", which generates a world from a random seed. The card SHALL disappear once there is a world.

#### Scenario: A first visit

- **WHEN** the editor is opened and "Generate a world" is used
- **THEN** the card disappears, a world is generated, and the seed field shows the seed picked

### Requirement: Readable random seeds

A random seed SHALL be two geographic words and a number from 0 to 99, like `cobalt-fjord-42`. Picking it SHALL be the only random choice outside generation; everything after SHALL follow from the seed.

#### Scenario: Seeds vary and read well

- **WHEN** many random seeds are drawn
- **THEN** each matches words-words-number, and nearly all differ

### Requirement: Seed field and generation

The seed field SHALL show the seed of the world on the map however it got there, without overwriting a seed being typed. "Generate new world" SHALL discard the current world and run the whole pipeline on the seed in the field at the chosen size, and a dice button SHALL generate a world from a new random seed.

#### Scenario: The dice

- **WHEN** the dice is pressed
- **THEN** a new world is generated and the seed field shows a different seed

### Requirement: Auto-regeneration

"Auto-regenerate after edits" (on by default) SHALL re-run stale stages when an edit lands, on drag end; turned off, edits SHALL only mark stages dirty, and the map SHALL dim region fills, dash their borders and show a banner with a regenerate button while regions are out of date.

#### Scenario: Manual regeneration

- **WHEN** auto-regeneration is off and a control point is moved
- **THEN** the regions are dirty, the stale banner shows, and "Run stale" makes them valid again

### Requirement: Export and import

Export SHALL download the whole world as JSON, edit log included, and import SHALL load such a file, reporting a failure without losing the current world.

#### Scenario: Reloading an exported world

- **WHEN** a world is exported, the editor reloaded and the file imported
- **THEN** the same regions, geometries and edits are back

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
