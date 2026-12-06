# Spec Delta

## MODIFIED Requirements

### Requirement: Mountains from tectonics only

Mountains SHALL rise only from the plates. Most SHALL rise where the uplift field is positive, highest at the core of the hardest collisions, where they reach "max elevation" (default 7000 m), which SHALL also be a ceiling. Lesser heights SHALL rise at hotspots and along sutures, as "Intra-plate relief" sets out. Erosion SHALL wear the highest peaks down by at most a tenth of it. "Tectonic influence" SHALL set how much the plates decide; at 0 there SHALL be no mountains, from boundaries, hotspots or sutures. Rifts SHALL sink the ground without taking it below sea level.

#### Scenario: No plates, no mountains

- **WHEN** tectonic influence is 0
- **THEN** no land rises above the upland relief plus micro-relief

#### Scenario: The highest peaks survive erosion

- **WHEN** a world whose highest peak reaches the maximum elevation without erosion is generated with erosion on
- **THEN** its highest peak is within 10% of the maximum elevation, and never above it

### Requirement: Sea floor

Sea depth SHALL rise from the shore over a continental shelf to basins. Ridges, arcs and seamounts along hotspot tracks SHALL make it shallower, and trenches from the uplift field SHALL make it deeper. A seamount SHALL never reach sea level.

#### Scenario: Trenches deepen the sea

- **WHEN** a subduction trench lies offshore
- **THEN** the sea floor there is deeper than the surrounding basin

#### Scenario: Seamounts stay below the sea

- **WHEN** a hotspot track crosses the open sea
- **THEN** the sea floor along it is shallower than without hotspot relief, and every sea cell is still below sea level

## ADDED Requirements

### Requirement: Intra-plate relief

The height stage SHALL raise the land and the sea floor by the intra-plate stage's fields, with two heights of their own:

- "Hotspot relief" (default 3000 m): a volcano at each hotspot under land with a broad swell around it, lower volcanoes along its track, and seamounts at sea.
- "Ancient ranges" (default 1500 m): broad, rounded ranges along sutures, with crests already worn rather than sharp.

Both SHALL be independent of the maximum elevation, which SHALL stay a ceiling. Both SHALL be scaled by tectonic influence as the ranges are: none at 0, in full from half influence up. Intra-plate relief SHALL only raise ground. It SHALL leave every land cell above sea level and every sea cell below it, and SHALL NOT move the coast. A world saved without these parameters SHALL treat both as 0, and at 0 the elevation SHALL be exactly what it is without intra-plate relief.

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
- **THEN** the same cells are land in both
