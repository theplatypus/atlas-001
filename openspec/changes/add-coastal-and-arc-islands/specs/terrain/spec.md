## ADDED Requirements

### Requirement: Coastal islands from drowned relief

With "Coastal islands" above 0 (from 0 to 1, default 0.5), the sea floor near a coast SHALL carry drowned relief: the terrain's own relief, shaped by the province as it is on land, scaled by "Coastal islands", lowered more the farther it lies from the shore, and fading to nothing at the outer edge of an island band covering the inner half of the shelf. Where the sea floor plus that relief rises above sea level, those cells SHALL be coastal islands, standing above sea level, their height coming from that same relief. So a rough province or an active belt meeting the sea SHALL break up into islands, and a calm plains coast SHALL have few or none.

No coastal island cell SHALL be one of the eight neighbours of a land mask cell: drowned relief that would rise there SHALL stay below sea level, so the land mask's coast never moves and every coastal island is separated from the mainland by sea. A coastal island covering fewer than two height cells SHALL stay a shoal just below sea level. Drowned relief SHALL only raise the sea floor and SHALL NOT change any land cell. At 0 the elevation SHALL be exactly what it is without coastal islands. The relief SHALL be defined per unit of world, so changing the resolution draws the same islands more or less finely.

#### Scenario: Rugged coasts break up

- **WHEN** a world with tectonic influence is generated with "Coastal islands" at 1
- **THEN** the stretches of coast in the roughest third of provinces hold more coastal island cells per unit of coast length than those in the calmest third

#### Scenario: A channel to the mainland

- **WHEN** a world is generated with coastal islands
- **THEN** no coastal island cell is one of the eight neighbours of a land mask cell, and every land mask cell is land as without coastal islands

#### Scenario: Islands stay near the coast

- **WHEN** a world is generated with "Coastal islands" at 1
- **THEN** every coastal island cell lies within the inner half of the shelf, and the sea floor beyond the island band is as without coastal islands

#### Scenario: More islands with a higher amount

- **WHEN** "Coastal islands" is raised from 0.25 to 1 on the same world
- **THEN** there are more coastal island cells

#### Scenario: None at zero

- **WHEN** "Coastal islands" is 0
- **THEN** the elevation is identical to the terrain without coastal islands and no cell is a coastal island

#### Scenario: The same islands at a finer resolution

- **WHEN** the same world is generated at resolutions 256 and 512
- **THEN** at least two thirds of the coastal island cells at 256 lie over coastal island land at 512

### Requirement: Islands and their origin

The height stage SHALL output where the islands are, at the height resolution, each island cell marked with its origin: hotspot, arc or coastal. Where more than one kind of relief raises a cell above the sea, its origin SHALL be the one adding the most height there. Every island, whatever its origin, SHALL stand above sea level and be land for every stage after the height.

#### Scenario: Every island has an origin

- **WHEN** a world is generated with hotspot, arc and coastal islands
- **THEN** every island cell is marked with exactly one origin among hotspot, arc and coastal, and every cell marked with an origin is above sea level

#### Scenario: Origins follow their relief

- **WHEN** a cell is an island only because of drowned relief
- **THEN** its origin is coastal

## MODIFIED Requirements

### Requirement: Sea floor

Sea depth SHALL rise from the shore over a continental shelf to basins. Ridges, arcs, arc volcanoes, seamounts along hotspot tracks and drowned relief near the coast SHALL make it shallower, and trenches from the uplift field SHALL make it deeper. A sea cell SHALL never reach sea level unless it rises above it as a volcanic island, with "Volcanic islands" on, or as a coastal island.

#### Scenario: Trenches deepen the sea

- **WHEN** a subduction trench lies offshore
- **THEN** the sea floor there is deeper than the surrounding basin

#### Scenario: Seamounts stay below the sea

- **WHEN** a hotspot track crosses the open sea, away from every island band, with "Volcanic islands" off
- **THEN** the sea floor along it is shallower than without hotspot relief, and every sea cell is still below sea level

#### Scenario: Arc volcanoes shallow the sea

- **WHEN** an ocean-ocean convergent boundary has arc volcanoes, with "Volcanic islands" off
- **THEN** the sea floor over them is shallower than with "Arc volcanoes" at 0, and every sea cell there is still below sea level

### Requirement: Volcanic islands

With "Volcanic islands" on (the default for a new world), a hotspot volcano or an arc volcano at sea SHALL rise above sea level wherever the sea floor plus its relief is above it, and those cells SHALL be volcanic islands, standing above sea level, whose height comes from that same relief. "Arc volcanoes" (default 4000 m) SHALL set the height of the arc volcanoes, scaled by tectonic influence as the ranges are; at 0 there SHALL be none. An island covering fewer than two height cells SHALL stay a shoal just below sea level. Erosion and glaciation SHALL treat islands as land. With it off, every hotspot and arc volcano at sea SHALL stay below sea level. A world saved without the switch SHALL treat it as off.

#### Scenario: Shallow seas get islands, deep oceans seamounts

- **WHEN** hotspot tracks cross a shallow basin and a deep one with "Volcanic islands" on
- **THEN** the volcanoes over the shallow basin rise into islands, and those over the deep basin, where the floor plus the relief stays below sea level, stay seamounts

#### Scenario: The young end of a chain emerges first

- **WHEN** an oceanic hotspot track forms islands
- **THEN** the island nearest the hotspot is the highest, and volcanoes far enough along the track sink back below sea level

#### Scenario: Arcs rise into chains of islands

- **WHEN** two oceanic plates converge quickly over a shallow enough floor, with "Volcanic islands" on and "Arc volcanoes" at its default
- **THEN** separate arc islands stand on the side of the boundary that does not sink, with sea between them, and none on the side that sinks

#### Scenario: Off is the terrain without islands

- **WHEN** "Volcanic islands" is off, or a world saved before the switch existed is regenerated
- **THEN** no cell is a volcanic island, every hotspot and arc volcano at sea stays below sea level, and with "Coastal islands" at 0 no cell is an island at all

#### Scenario: Only hotspots make islands

- **WHEN** a world is generated with "Volcanic islands" on and off, with "Arc volcanoes" and "Coastal islands" both at 0
- **THEN** every cell that is land with it on and sea with it off lies within the hotspot relief of a hotspot or its track

#### Scenario: Only volcanoes make volcanic islands

- **WHEN** a world is generated with "Volcanic islands" on and off, and "Coastal islands" at 0
- **THEN** every cell that is land with it on and sea with it off lies within the hotspot relief of a hotspot or its track, or within the arc relief

### Requirement: Intra-plate relief

The height stage SHALL raise the land and the sea floor by the intra-plate stage's fields, with two heights of their own:

- "Hotspot relief" (default 3000 m): a volcano at each hotspot under land with a broad swell around it, lower volcanoes along its track, and seamounts at sea.
- "Ancient ranges" (default 1500 m): broad, rounded ranges along sutures, with crests already worn rather than sharp.

On land, both SHALL be raised through the relief skeleton like the collision ranges, so volcanoes and old ranges get their own valleys. Both SHALL be independent of the maximum elevation, which SHALL stay a ceiling. Both SHALL be scaled by tectonic influence as the ranges are: none at 0, in full from half influence up. Intra-plate relief SHALL only raise ground before valleys are carved into it. It SHALL leave every land cell of the land mask above sea level, and SHALL NOT move the coast of the land mask; at sea it SHALL leave every cell below sea level except the volcanic islands. A world saved without these parameters SHALL treat both as 0, and at 0 the elevation SHALL be exactly what it is without intra-plate relief.

#### Scenario: No intra-plate relief is today's terrain

- **WHEN** hotspot relief and ancient ranges are both 0, or a world saved before the parameters existed is regenerated
- **THEN** the elevation is identical to the terrain without intra-plate relief

#### Scenario: A volcano stands on a plain

- **WHEN** a hotspot lies under land away from every active belt, with erosion and glaciation at 0
- **THEN** the ground at the hotspot stands at least half the hotspot relief above the ground beyond its swell

#### Scenario: Old ranges cross a continent

- **WHEN** land cells on a kept suture are compared with ancient ranges on and at 0
- **THEN** they are raised by a median of at least a third of the ancient ranges height

#### Scenario: Raising the peaks does not lift old ranges

- **WHEN** the maximum elevation is raised from 7000 m to 10000 m
- **THEN** the elevation along sutures and around hotspots away from active belts changes by only a few percent

#### Scenario: The coast stays where it is

- **WHEN** a world is generated with intra-plate relief on and at 0
- **THEN** every cell of the land mask is land in both, and every other land cell with intra-plate relief on is a volcanic island or an island of another origin that is land at 0 as well
