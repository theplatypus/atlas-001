## ADDED Requirements

### Requirement: Biomes over the whole planet

On a planet, every cell of the biome field, the poles included, SHALL have a biome from the same classification as everywhere else, and every region, including one containing a pole, SHALL carry a biome.

#### Scenario: Ice at the poles

- **WHEN** a planet is generated whose reported pole temperature is below -15 °C
- **THEN** every land cell within 3 degrees of a pole is ice sheet or tundra, and every sea cell there is sea ice

#### Scenario: A polar region has a biome

- **WHEN** the region containing a pole is inspected
- **THEN** it carries a biome
