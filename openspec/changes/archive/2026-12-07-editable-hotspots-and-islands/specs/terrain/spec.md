# Spec Delta

## MODIFIED Requirements

### Requirement: Sea floor

Sea depth SHALL rise from the shore over a continental shelf to basins. Ridges, arcs and seamounts along hotspot tracks SHALL make it shallower, and trenches from the uplift field SHALL make it deeper. A seamount SHALL never reach sea level unless "Volcanic islands" is on and it rises above it as an island.

#### Scenario: Trenches deepen the sea

- **WHEN** a subduction trench lies offshore
- **THEN** the sea floor there is deeper than the surrounding basin

#### Scenario: Seamounts stay below the sea

- **WHEN** a hotspot track crosses the open sea with "Volcanic islands" off
- **THEN** the sea floor along it is shallower than without hotspot relief, and every sea cell is still below sea level

### Requirement: Intra-plate relief

The height stage SHALL raise the land and the sea floor by the intra-plate stage's fields, with two heights of their own:

- "Hotspot relief" (default 3000 m): a volcano at each hotspot under land with a broad swell around it, lower volcanoes along its track, and seamounts at sea.
- "Ancient ranges" (default 1500 m): broad, rounded ranges along sutures, with crests already worn rather than sharp.

Both SHALL be independent of the maximum elevation, which SHALL stay a ceiling. Both SHALL be scaled by tectonic influence as the ranges are: none at 0, in full from half influence up. Intra-plate relief SHALL only raise ground. It SHALL leave every land cell of the land mask above sea level, and SHALL NOT move the coast of the land mask; at sea it SHALL leave every cell below sea level except the volcanic islands. A world saved without these parameters SHALL treat both as 0, and at 0 the elevation SHALL be exactly what it is without intra-plate relief.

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
- **THEN** every cell of the land mask is land in both, and every other land cell with intra-plate relief on is a volcanic island

## ADDED Requirements

### Requirement: Volcanic islands

With "Volcanic islands" on (the default for a new world), a hotspot volcano at sea SHALL rise above sea level wherever the sea floor plus its hotspot relief is above it, and those cells SHALL be volcanic islands, standing above sea level, whose height comes from that same relief. An island covering fewer than two height cells SHALL stay a shoal just below sea level. The height stage SHALL output where the islands are. Erosion and glaciation SHALL treat islands as land. With it off, seamounts SHALL be exactly as without this switch. A world saved without the switch SHALL treat it as off.

#### Scenario: Shallow seas get islands, deep oceans seamounts

- **WHEN** hotspot tracks cross a shallow basin and a deep one with "Volcanic islands" on
- **THEN** the volcanoes over the shallow basin rise into islands, and those over the deep basin, where the floor plus the relief stays below sea level, stay seamounts

#### Scenario: The young end of a chain emerges first

- **WHEN** an oceanic hotspot track forms islands
- **THEN** the island nearest the hotspot is the highest, and volcanoes far enough along the track sink back below sea level

#### Scenario: Off is the terrain without islands

- **WHEN** "Volcanic islands" is off, or a world saved before the switch existed is regenerated
- **THEN** the elevation is identical to the terrain without the switch and no cell is an island

#### Scenario: Only hotspots make islands

- **WHEN** a world is generated with "Volcanic islands" on and off
- **THEN** every cell that is land with it on and sea with it off lies within the hotspot relief of a hotspot or its track
