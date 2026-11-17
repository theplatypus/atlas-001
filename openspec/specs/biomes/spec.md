# biomes Specification

## Purpose

Defines biome classification from the climate, per cell and per region, and the choice of whether biome borders follow the climate or the region borders.

## Requirements

### Requirement: Whittaker classification

Biomes SHALL be a deterministic lookup on temperature (mean, warmest and coldest month) and rainfall, without elevation, among: ocean, sea ice, ice sheet, tundra, cold desert, taiga, temperate forest, temperate rainforest, grassland, desert, savanna, tropical seasonal forest and tropical rainforest. Moisture and temperature biases SHALL shift every threshold.

#### Scenario: Retuning biomes does not recompute the climate

- **WHEN** a biomes parameter changes
- **THEN** only biomes and the biome map are recomputed

### Requirement: Region biomes

Each land region SHALL take the land biome covering most of its land, counted over the cells inside its polygon and weighted by ground area; a region with no land counted SHALL be classified from its mean climate. A sea region with land inside it SHALL still record that land biome.

#### Scenario: The region and the map agree

- **WHEN** a land region is inspected
- **THEN** its biome is the one most of its land shows on the map

### Requirement: Biome borders follow cells or regions

"Biome borders" SHALL be a parameter of the biome stage: "Cell by cell" (the default) classifies each cell from its own climate; "Follow regions" SHALL write each region's land biome into every land cell of the biome field, so biomes change only at region borders. Sea ice SHALL follow the cold either way.

#### Scenario: Cell by cell by default

- **WHEN** a world is generated with default parameters
- **THEN** some land cells have a biome other than their region's

#### Scenario: Following regions

- **WHEN** biome borders is set to follow regions
- **THEN** every land cell has its region's biome, and sea ice is unchanged
