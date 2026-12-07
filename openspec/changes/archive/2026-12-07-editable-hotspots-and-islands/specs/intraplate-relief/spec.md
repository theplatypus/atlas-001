# Spec Delta

## MODIFIED Requirements

### Requirement: Hotspots spread over the world

A hotspots stage, run before the intra-plate stage, SHALL place a number of hotspots, "Hotspots" (by default derived from the world's size: about 3 for a region, 18 for a planet), at points spread over the world, none closer to another than a fixed share of the world's size allows. The generated hotspots SHALL be fixed beneath the plates and chosen from the world's seed alone: the plates and their motion SHALL NOT move them, and they SHALL be the hotspots the intra-plate stage placed before the hotspots stage existed. Hand edits SHALL be replayed on top of them. The intra-plate stage SHALL read the hotspots and record, for each, the plate it lies under and whether it lies under land or sea.

#### Scenario: The count follows the parameter

- **WHEN** the hotspots stage runs with "Hotspots" set to 5 and no hotspot edits
- **THEN** it outputs exactly 5 hotspots, each lying inside the world and under exactly one plate

#### Scenario: Plates do not move hotspots

- **WHEN** a plate's motion is edited and the stages run again
- **THEN** every hotspot keeps its position

#### Scenario: No hotspots

- **WHEN** "Hotspots" is 0 and no hotspot was added by hand
- **THEN** there is no hotspot and no track, and the hotspot relief is zero everywhere

#### Scenario: The same hotspots as before

- **WHEN** a world is generated from the same seed and parameters as by the build before the hotspots stage
- **THEN** its hotspots have the same identifiers and positions

### Requirement: Intra-plate outputs

The intra-plate stage SHALL output the hotspot and suture relief fields at the land mask's resolution, the tracks as lines, the sutures as lines, and for each hotspot its plate, whether it lies under land, its track's length and its number of volcanoes. The hotspots stage SHALL output the hotspots as points. Their output SHALL depend only on the world's seed, the parameters, the hotspot edits, the regions, the land mask, the plates and the uplift field, so the same world always gives the same hotspots, tracks and sutures.

#### Scenario: Same seed, same hotspots and sutures

- **WHEN** the same world is generated twice from the same seed, parameters and edits
- **THEN** both have the same hotspots, tracks, sutures and relief fields

#### Scenario: Shapes for the map

- **WHEN** the hotspots and intra-plate stages have run on a world with hotspots and sutures
- **THEN** the world holds a point for each hotspot, a line for each track and lines for the sutures

## ADDED Requirements

### Requirement: Editable hotspots

A hotspot SHALL be movable to another position, a hotspot SHALL be addable at any position inside the world, and any hotspot SHALL be removable. Each SHALL be a logged edit replayed onto the hotspots whenever they regenerate. A moved or added hotspot SHALL trace its track, raise its volcanoes and, at sea, its seamounts or islands exactly as a generated hotspot at that position would. An edit naming a generated hotspot the stage no longer produces, for example after lowering "Hotspots", SHALL be skipped without error.

#### Scenario: Moving a hotspot

- **WHEN** a hotspot is moved from the open sea onto a continent and the stages run
- **THEN** its track starts at the new position, a volcano stands there, and the seamounts along its old track are gone

#### Scenario: Adding and removing hotspots

- **WHEN** a hotspot is added and another removed, and the world regenerates from the same seed
- **THEN** the added hotspot is present with its track and the removed one is absent, its track and relief gone

#### Scenario: Edits survive a new count

- **WHEN** a hotspot is added by hand and "Hotspots" is then changed
- **THEN** the added hotspot is still present, and a generated hotspot that was moved keeps its edited position if the stage still produces it
