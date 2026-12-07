# intraplate-relief Specification

## Purpose

Defines the relief plates carry away from their boundaries: hotspots, whose tracks follow from the plates' rotations, and sutures, where the plates of an earlier cycle collided, as fields and shapes the terrain and the map are built from.

## Requirements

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

### Requirement: Tracks follow the plate's rotation

Each hotspot SHALL have a track: the points its plate has carried away from it over the last "Track age" (default 80 million years), as the plate rotates about its Euler pole. Every point of a track SHALL lie on the small circle about the plate's pole through the hotspot, the track SHALL leave the hotspot in the direction its plate moves there, and its length SHALL be the plate's speed at the hotspot times the track age. A track SHALL end early where it leaves the plate it started on. The tracks SHALL follow the plates' motions as edited.

#### Scenario: A track runs the way its plate moves

- **WHEN** a hotspot lies under a plate moving at 5 cm/yr heading east
- **THEN** its track leaves the hotspot heading east, within a few degrees, and is about 4,000 km long where it stays on the plate

#### Scenario: Faster plates draw longer tracks

- **WHEN** the plate over a hotspot is set to twice its speed, keeping its heading
- **THEN** the hotspot's track is twice as long, unless it reaches the plate's edge

#### Scenario: A track stops at its plate's edge

- **WHEN** a track would run past the boundary of the plate it started on
- **THEN** it ends at that boundary

#### Scenario: Editing a plate bends its tracks

- **WHEN** a plate's heading is changed and the stage runs again
- **THEN** the tracks of the hotspots under it turn with the new heading, and no other track changes

### Requirement: Hotspot relief

The intra-plate stage SHALL output a hotspot relief field from 0 to 1. It SHALL be highest at each hotspot and have a broad swell around it. Along the track it SHALL rise into separate volcanoes, spaced irregularly, each lower the older it is, as an extinct volcano sinks and wears down. Away from hotspots and tracks it SHALL be zero.

#### Scenario: The active end is highest

- **WHEN** a hotspot's track runs across its plate
- **THEN** the hotspot relief is highest within a cell or two of the hotspot

#### Scenario: Older volcanoes are lower

- **WHEN** the peaks of the hotspot relief along a track are compared
- **THEN** those on the oldest third of the track are lower, on average, than those on the youngest third

#### Scenario: Nothing away from hotspots

- **WHEN** a cell lies farther from every hotspot and track than the swell reaches
- **THEN** its hotspot relief is 0

### Requirement: Sutures from an earlier cycle of plates

The intra-plate stage SHALL group the regions into a second set of plates, "Older plates" (by default the same number as the plates), grown with a seed of their own and with no preference for following coasts, so that they cut across today's continents. Their boundaries SHALL be the sutures where the plates of that earlier cycle collided. Only the stretches lying on land SHALL be kept, fading to nothing where an active plate boundary raises or sinks the ground, and broken along their length into separate massifs and gaps. With fewer than 2 older plates there SHALL be no sutures.

#### Scenario: Sutures lie on land only

- **WHEN** the intra-plate stage runs on a world with land and sea
- **THEN** the suture relief is 0 on every sea cell

#### Scenario: Sutures keep out of active belts

- **WHEN** a cell lies where the uplift field's magnitude is strong
- **THEN** its suture relief is 0

#### Scenario: Sutures are not today's boundaries

- **WHEN** the intra-plate stage runs with the default parameters on a world with land
- **THEN** sutures cross the interiors of continents, and most of their length lies away from today's plate boundaries

#### Scenario: One older plate, no sutures

- **WHEN** "Older plates" is 1
- **THEN** the stage outputs no sutures, and the suture relief is zero everywhere

### Requirement: Suture relief

The intra-plate stage SHALL output a suture relief field from 0 to 1. It SHALL be highest along a suture and fall away smoothly over "Suture width" (default 1.5 region spacings), wider than an active belt. Its height SHALL vary along the suture, so that a suture rises into separate ranges rather than one even wall.

#### Scenario: Broad ranges along sutures

- **WHEN** the suture relief across a kept suture is examined
- **THEN** it peaks on the suture and is still above half that peak half a "Suture width" away from it

#### Scenario: Ranges, not a wall

- **WHEN** the suture relief along a long suture is examined
- **THEN** it has separate stretches that are high and stretches near zero

### Requirement: Intra-plate outputs

The intra-plate stage SHALL output the hotspot and suture relief fields at the land mask's resolution, the tracks as lines, the sutures as lines, and for each hotspot its plate, whether it lies under land, its track's length and its number of volcanoes. The hotspots stage SHALL output the hotspots as points. Their output SHALL depend only on the world's seed, the parameters, the hotspot edits, the regions, the land mask, the plates and the uplift field, so the same world always gives the same hotspots, tracks and sutures.

#### Scenario: Same seed, same hotspots and sutures

- **WHEN** the same world is generated twice from the same seed, parameters and edits
- **THEN** both have the same hotspots, tracks, sutures and relief fields

#### Scenario: Shapes for the map

- **WHEN** the hotspots and intra-plate stages have run on a world with hotspots and sutures
- **THEN** the world holds a point for each hotspot, a line for each track and lines for the sutures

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
