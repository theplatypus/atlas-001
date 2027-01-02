# device-adaptation Specification

## Purpose

Lets a planet be made on devices that cannot hold a full one: the grid of a new world is set beside its seed, starting from a value that suits the device.

## Requirements

### Requirement: Grid beside the seed

The World panel SHALL show, with the size, the grid of the next world: its number of cells along the longer side. The grid SHALL be changed with two buttons, to the next coarser or finer of 32, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536 and 2048, and SHALL NOT be typed. A button with nothing further to offer SHALL be disabled. A grid that is not among these, suggested for a custom size or brought by a world, SHALL be shown and used as it is.

The welcome card SHALL NOT show the grid. Its world SHALL be made on the grid of the World panel, which is the suggested one unless changed there.

Every new world SHALL be made on that grid, whether from the seed field, the dice or the welcome card. The grid SHALL be the world's ordinary grid resolution parameter, and setting it for a new world SHALL NOT count as an edit. The same seed, size and grid SHALL give the same world on every device.

The value SHALL follow the grid of the world on the map, however that world got there and whenever its grid resolution is changed. Selecting a size, or entering another custom size, SHALL put the suggested grid back.

#### Scenario: A grid of one's own

- **WHEN** Planet is selected, the grid lowered to 512 and a world generated
- **THEN** the planet's grid resolution is 512 and its edit log is empty

#### Scenario: Another size

- **WHEN** the grid of a region is lowered to 128 and Continent is then selected
- **THEN** the grid shown is the one suggested for a continent, 512

#### Scenario: The dice keeps the grid

- **WHEN** the map shows a planet made on 768 cells and the dice is pressed
- **THEN** the new planet is made on 768 cells

#### Scenario: A world from elsewhere

- **WHEN** a recipe of a planet made on 1536 cells is imported where 768 is suggested
- **THEN** the planet is made on 1536 cells, no stage is reported as different, and the World panel shows 1536

#### Scenario: A grid between two steps

- **WHEN** the map shows a world made on 160 cells and the finer button is pressed
- **THEN** the grid shown is 192

#### Scenario: The welcome card

- **WHEN** a planet is generated from the welcome card on a weak device
- **THEN** the card shows no grid, and the planet is made on 768 cells

### Requirement: Suggested grid

The suggested grid SHALL be the usual one for the size. It SHALL be at most 768 on a weak device, and after a crash as noticed below. Where it is lowered, a note beneath it in the World panel SHALL give the reason, the device or a crash, and the usual grid, in the language of the editor, for as long as the lowered value is shown.

#### Scenario: An ordinary device

- **WHEN** Planet is selected on a device that is not weak, with no crash noticed
- **THEN** the grid shown is 1536, without a note

#### Scenario: A weak device

- **WHEN** Planet is selected on a weak device
- **THEN** the grid shown is 768, and a note says that it suits the device and that 1536 is usual

#### Scenario: A region on a weak device

- **WHEN** a region is generated on a weak device
- **THEN** it is identical to the one made from the same seed on any other

### Requirement: Weak devices

A device SHALL count as weak when its browser reports 2 GB of memory or less, or when its main pointer is a finger and its browser reports at most two processor cores. What a browser does not report SHALL NOT count against the device.

#### Scenario: A phone that reports nothing about memory

- **WHEN** a phone reports four cores and no amount of memory
- **THEN** it is not weak, and 1536 is suggested for a planet

#### Scenario: A phone with little memory

- **WHEN** a phone reports 2 GB of memory
- **THEN** 768 is suggested for a planet

#### Scenario: A desktop that hides its cores

- **WHEN** a desktop browser reports two cores and no amount of memory
- **THEN** it is not weak

### Requirement: Noticing a crash

When the browser closed the page while a world of 768 cells or more along its longer side was being made, regenerated or drawn for the first time, the editor SHALL notice it the next time it is opened in that browser, and the welcome card SHALL say so. Leaving, reloading or closing the page, having it closed while out of sight, and a run still under way in another tab SHALL NOT count as a crash. Where the browser cannot tell a crash from another tab's run, none SHALL be reported.

After a crash on a grid finer than 768, at most 768 SHALL be suggested in that browser, until a world on a finer grid has been made and drawn there. After a crash on 768 cells the card SHALL advise a smaller world instead.

#### Scenario: Crashing while the planet is drawn

- **WHEN** the browser closes the page as the map first draws a planet of 1536 cells, and the editor is opened again
- **THEN** the welcome card reports it, and the grid shown for a planet is 768

#### Scenario: Leaving during a run

- **WHEN** the page is reloaded while a planet is being generated
- **THEN** no crash is reported, and the grid shown for a planet is 1536

#### Scenario: Another tab at work

- **WHEN** a second tab is opened while the first is generating a planet
- **THEN** the second reports no crash

#### Scenario: Crashing on the lowered grid

- **WHEN** the browser closes the page while a planet of 768 cells is being made, and the editor is opened again
- **THEN** the welcome card reports it and advises a smaller world

#### Scenario: It works after all

- **WHEN** the grid is raised to 1536 after a crash, and the planet is made and drawn
- **THEN** 1536 is suggested for the next planet, unless the device is weak
