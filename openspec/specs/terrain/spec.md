# terrain Specification

## Purpose

Defines the elevation field: modest uplands from noise, mountains from the plates alone up to a ceiling, micro-relief that breaks up plains, and the sea floor, plus per-region elevation statistics.

## Requirements

### Requirement: Land above the sea, sea below it

The height stage SHALL produce an elevation field in metres at the world's resolution with every land cell above sea level and every sea cell below it, within the maximum elevation and maximum depth.

#### Scenario: Limits are respected

- **WHEN** a world is generated
- **THEN** no elevation exceeds the maximum elevation and no depth exceeds the maximum depth

### Requirement: Uplands from noise, independent of the peaks

Hills, uplands and plateaus SHALL come from noise - provinces deciding where ground is calm or rough, fractal relief blended towards ridges, redistribution, terracing and domain warping - and SHALL stay within "upland relief" (default 1600 m) whatever the maximum elevation is.

#### Scenario: Raising the peaks does not lift the plains

- **WHEN** the maximum elevation is raised from 7000 m to 10000 m
- **THEN** the median land elevation changes by only a few percent

### Requirement: Mountains from tectonics only

Mountains SHALL rise only from the plates. Most SHALL rise where the uplift field is positive, highest at the core of the hardest collisions, where they reach "max elevation" (default 7000 m), which SHALL also be a ceiling. Lesser heights SHALL rise at hotspots and along sutures, as "Intra-plate relief" sets out. On land, all of them SHALL be built through the relief skeleton, whose valleys wear the highest peaks down by at most a tenth of the height the terrain reaches without them. "Tectonic influence" SHALL set how much the plates decide; at 0 there SHALL be no mountains, from boundaries, hotspots or sutures. Rifts SHALL sink the ground without taking it below sea level.

#### Scenario: No plates, no mountains

- **WHEN** tectonic influence is 0
- **THEN** no land rises above the upland relief plus micro-relief

#### Scenario: The highest peaks survive erosion

- **WHEN** a world is generated with erosion and glaciation at their defaults
- **THEN** its highest peak on the elevation function is within 10% of the highest the terrain reaches without the skeleton, no stored cell is above the maximum elevation, and no peak is either

### Requirement: Micro-relief on plains

Low rises a few cells across ("micro-relief size", default 1 world unit) and a few tens of metres high ("micro-relief", default 30 m) SHALL be laid over the land, strongest on plains, never below the ramp and fading to nothing at the shore, so water on a plain gathers into valleys.

#### Scenario: Plains stop draining in combs

- **WHEN** micro-relief is on rather than 0
- **THEN** the share of river cells running side by side in the same direction falls markedly

### Requirement: Sea floor

Sea depth SHALL rise from the shore over a continental shelf to basins. Ridges, arcs and seamounts along hotspot tracks SHALL make it shallower, and trenches from the uplift field SHALL make it deeper. A seamount SHALL never reach sea level unless "Volcanic islands" is on and it rises above it as an island.

#### Scenario: Trenches deepen the sea

- **WHEN** a subduction trench lies offshore
- **THEN** the sea floor there is deeper than the surrounding basin

#### Scenario: Seamounts stay below the sea

- **WHEN** a hotspot track crosses the open sea with "Volcanic islands" off
- **THEN** the sea floor along it is shallower than without hotspot relief, and every sea cell is still below sea level

### Requirement: Region elevation statistics

The height stage SHALL record each region's minimum, mean and maximum elevation.

#### Scenario: Ordered statistics

- **WHEN** heights are computed
- **THEN** every region has min, mean and max with min ≤ mean ≤ max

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
- **THEN** every cell of the land mask is land in both, and every other land cell with intra-plate relief on is a volcanic island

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

### Requirement: Stored mountains from the skeleton

Inside the relief skeleton's domain, the stored elevation SHALL be the skeleton's elevation averaged over each stored cell, not sampled at its centre, so valleys narrower than a cell lower it in proportion to the ground they cover. Outside the domain the stored elevation SHALL be the upland noise, micro-relief and plate rules alone. The two SHALL meet without a step. The height stage SHALL NOT erode the stored elevation itself. Every land cell SHALL stay above sea level, the sea floor SHALL be unaffected by the skeleton, and the coast SHALL NOT move. Region elevation statistics SHALL be taken from the stored elevation.

#### Scenario: Land stays land

- **WHEN** a world with a skeleton is generated
- **THEN** every land cell is above sea level, every sea cell is as it is without a skeleton, and the coast is unchanged

#### Scenario: Rivers run in valleys

- **WHEN** the skeleton's valleys draining 20 or more stored cells are sampled with the elevation function the stored grid averages, at their anchors on ground above 1000 m, and compared with the ground a floor's half-width and a wall's width away on either side across the curve
- **THEN** at least 80% of the anchors lie lower than the ground on both sides

#### Scenario: Plains stay plains

- **WHEN** a lowland plain below 200 m, away from ranges, is generated with and without a skeleton elsewhere in the world
- **THEN** no cell of it changes by more than 30 m

#### Scenario: No seam at the foot of a range

- **WHEN** the stored elevation is compared across the edge of the skeleton domain
- **THEN** no step between neighbouring cells there is larger than the largest step between neighbouring cells within two cells of the edge on the plains side, plus a tenth of the local relief
