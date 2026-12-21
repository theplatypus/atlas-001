# Spec Delta

## ADDED Requirements

### Requirement: Land is ground above the sea

Every stage after the height SHALL treat a cell as land where its elevation is above sea level (0 m), and as sea otherwise. This SHALL include the coastline, flow routing, climate, lakes and discharge, rivers, biomes, the biome map and close-zoom detail. Islands of every origin (hotspot, arc or coastal) SHALL be land because the height raises them above the sea, with no separate rule for them. No stage after the height SHALL read the land mask to decide land or sea. The regions, their land state and the land mask SHALL be unchanged by islands: an island lies in a sea region, and a region's land override never removes an island.

#### Scenario: An island is land downstream

- **WHEN** a world has hotspot, arc and coastal islands
- **THEN** each island has a coastline, a biome other than ocean, a climate computed as land, and any river on it ends at its own shore

#### Scenario: Land is exactly the ground above the sea

- **WHEN** the stages after the height run on a default region, continent and planet world, with "Volcanic islands" on and off and "Coastal islands" at 0 and at 1
- **THEN** every cell the flow, climate, lakes, rivers and biomes treat as land has an elevation above 0 m, and every cell they treat as sea has an elevation at or below 0 m

#### Scenario: Regions stay as they were

- **WHEN** a world is generated with "Volcanic islands" on and off, and with "Coastal islands" at 0 and at 1
- **THEN** every region has the same land state and the land mask is identical

### Requirement: The land mask is the plan for the coast

The land mask, the land potential and the region index of each cell SHALL be drawn on the elevation's grid, at the height stage's resolution, so that each mask cell is one elevation cell. The land mask stage SHALL have no resolution of its own: changing the height stage's resolution SHALL regenerate the land mask and every stage after it. The land mask SHALL be read only by the stages up to and including the height, as the coast the land is planned to have. Region land states SHALL be what the plates and tectonics treat as continental crust.

#### Scenario: One grid

- **WHEN** a world is generated at resolution 512
- **THEN** the land mask, the land potential, the region index of each cell and the elevation all have the same width and height

#### Scenario: Changing the resolution redraws the mask

- **WHEN** the height stage's resolution is changed from 256 to 512
- **THEN** the land mask is regenerated at 512, and so is every stage after it

#### Scenario: The mask is land in the elevation

- **WHEN** a world is generated
- **THEN** every land cell of the land mask has an elevation above 0 m

## REMOVED Requirements

### Requirement: Islands join the land

**Reason**: Land after the height now comes from the elevation, which already holds the islands. The rule that merged the land mask with the islands is replaced by "Land is ground above the sea".
**Migration**: Stages after the height read land from the elevation. The islands field keeps only each island's origin, for the place details.
