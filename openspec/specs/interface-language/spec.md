# interface-language Specification

## Purpose

Defines the languages the interface can be used in, how one is chosen, what is translated and what is not, and how numbers and units are written and read in each.

## Requirements

### Requirement: Choosing the language

The interface SHALL be available in English and in French. It SHALL start in English until another language is chosen. A menu on the welcome card and one in the preferences SHALL offer the languages, each named in itself with its flag. A choice SHALL apply at once to everything shown, without reloading the page, and SHALL be kept in the browser for later visits. It SHALL change neither the world, its edit log, the selection nor the view.

#### Scenario: English at first

- **WHEN** the editor is opened for the first time in a browser that prefers French
- **THEN** it is in English, and the welcome card offers "Français"

#### Scenario: Changing language

- **WHEN** a pin is dropped, a region is selected and French is chosen
- **THEN** the panels, the map's buttons and the pin's details are in French, the region is still selected, the view has not moved and no stage has run

#### Scenario: Remembered

- **WHEN** French is chosen and the page is reloaded
- **THEN** the welcome card is in French

### Requirement: Preferences

A preferences menu SHALL open from a button beside the layers menu's. It SHALL hold the language and the map detail (fine, standard or coarse). Escape or a press anywhere outside it SHALL close it. The detail chosen there SHALL apply to the world shown and SHALL be kept in the browser for the worlds generated from then on, which start with it and with no edit logged. A world opened from a file SHALL keep the detail it was made with. Choosing a detail before there is a world SHALL NOT make one.

#### Scenario: Detail kept for new worlds

- **WHEN** the detail is set to coarse, the page is reloaded and a world is generated
- **THEN** it is drawn at the coarse detail, and it has no manual edit

#### Scenario: An opened world keeps its detail

- **WHEN** the preferred detail is coarse and a file made at the standard detail is opened
- **THEN** the preferences show standard, and the next world generated is coarse again

### Requirement: Everything in the interface is translated

Every text of the interface SHALL be in the chosen language, including tooltips, texts read by screen readers, parameters, stages, biomes, place details, status messages, and the errors a user can cause. The page SHALL declare its language. Seeds, ids, the names of worlds and places, the notes stages save with a world, and the technical cause of an unexpected error SHALL stay as they are. A build in which a text lacks one of the languages SHALL fail its checks.

#### Scenario: Place details in French

- **WHEN** French is chosen and a pin is dropped on a temperate forest
- **THEN** its details name the biome in French, and every heading, row and unit is in French

#### Scenario: A status message about a parameter

- **WHEN** French is chosen, auto-regeneration is off and the axial tilt is changed
- **THEN** the status line names the stage and the parameter by their French labels, with the value written as French writes it

#### Scenario: A status message about an id

- **WHEN** French is chosen and a hotspot is moved
- **THEN** the status line is in French and names the hotspot by the same id as in English

#### Scenario: Not a world file

- **WHEN** French is chosen and an image is imported as a world
- **THEN** the status line says in French that it is not a world file

### Requirement: Numbers and units follow the language

Numbers, dates and lists SHALL be written as the chosen language writes them, with its decimal sign, its grouping of thousands and its form of each unit. Coordinates and directions SHALL use the letters of its compass. Quantities SHALL be metric in every language. The same kind of quantity SHALL be written the same way wherever it is shown.

#### Scenario: A distance

- **WHEN** a distance of 12,345 km is measured with the ruler, in each language
- **THEN** it reads "12,345 km" in English and "12 345 km" in French

#### Scenario: A longitude to the west

- **WHEN** a pin is dropped at 12.3 degrees west, in each language
- **THEN** its longitude ends in W in English and in O in French, with a decimal comma in French

### Requirement: Worlds have no language

The chosen language SHALL change nothing that is generated or saved. A world made or edited in one language SHALL open the same in the other.

#### Scenario: The same file

- **WHEN** a world is generated from one seed in English and again in French, with the same edit in each, and both are exported
- **THEN** every artifact has the same hash in both files, and their parameters and edits are the same
