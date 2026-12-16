# Spec Delta

## MODIFIED Requirements

### Requirement: Volcanic islands join the land

Every stage after the height SHALL treat a cell as land where the land mask says land, or the height stage marks a volcanic island or a delta lobe, and as sea otherwise. This SHALL include the coastline, flow routing, climate, lakes and discharge, rivers, biomes and the biome map. The regions, their land state and the land mask SHALL be unchanged by islands and lobes: an island or a lobe lies in a sea region, and a region's land override never removes one.

#### Scenario: An island is land downstream

- **WHEN** a world has volcanic islands
- **THEN** each island has a coastline, a biome other than ocean, a climate computed as land, and any river on it ends at its own shore

#### Scenario: Regions stay as they were

- **WHEN** a world is generated with "Volcanic islands" on and off
- **THEN** every region has the same land state and the land mask is identical

#### Scenario: A delta lobe is land downstream

- **WHEN** a world has delta lobes
- **THEN** each lobe lies inside the coastline drawn for its land, has a biome other than ocean, and the river that built it reaches the sea at the lobe's shore, not at the former coast

#### Scenario: Lobes leave the regions alone

- **WHEN** a world is generated with deposition at 1 and at 0
- **THEN** every region has the same land state and the land mask is identical
