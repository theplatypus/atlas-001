## RENAMED Requirements

- FROM: `### Requirement: Volcanic islands join the land`
- TO: `### Requirement: Islands join the land`

## MODIFIED Requirements

### Requirement: Islands join the land

Every stage after the height SHALL treat a cell as land where the land mask says land or the height stage marks an island, whatever its origin (hotspot, arc or coastal), and as sea otherwise. This SHALL include the coastline, flow routing, climate, lakes and discharge, rivers, biomes and the biome map. The regions, their land state and the land mask SHALL be unchanged by islands: an island lies in a sea region, and a region's land override never removes an island.

#### Scenario: An island is land downstream

- **WHEN** a world has hotspot, arc and coastal islands
- **THEN** each island has a coastline, a biome other than ocean, a climate computed as land, and any river on it ends at its own shore

#### Scenario: Regions stay as they were

- **WHEN** a world is generated with "Volcanic islands" on and off, and with "Coastal islands" at 0 and at 1
- **THEN** every region has the same land state and the land mask is identical
