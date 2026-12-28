# Spec Delta

## MODIFIED Requirements

### Requirement: Lakes in basins

Each filled basin SHALL keep a lake that spreads from its lowest cell, always to the lowest cell beside the water and to the nearest of those that are level, until its surface evaporates what reaches it. Every lake SHALL be one connected body of water: each of its cells SHALL be reachable from any other through cells of the lake that share a side. Where ground above the water parts a basin's water into several pools, each pool SHALL be a lake of its own, with its own surface level and outline; the water reaching the basin and leaving it SHALL be counted on one of them, and a river MAY leave any of them. A lake that fills to its rim SHALL overflow as a freshwater lake, its overflow cutting the rim by "sill erosion" (default 40 m) times the square root of the overflow relative to a reference, so the lake sits below the cut. A lake that evaporates everything first SHALL be saline with no outlet, and one too small to show SHALL become a salt flat. Lakes SHALL cover at least 3 cells, and a hollow shallower than 8 m SHALL keep no lake.

#### Scenario: All three kinds

- **WHEN** a continent with wet and dry basins is generated
- **THEN** it has freshwater lakes, saline lakes and salt flats, freshwater lakes with outflow, but for further pools of the same basin, and the others without

#### Scenario: Deeper cuts, fewer lakes

- **WHEN** sill erosion is raised
- **THEN** lakes cover less of the land

#### Scenario: One body of water

- **WHEN** the region, continent and planet presets are generated from seeds `bench-1`, `bench-2` and `bench-3`
- **THEN** every lake's cells are connected by their sides, and every lake has a single outline, cut only where it crosses the antimeridian

#### Scenario: A lake on level ground

- **WHEN** a closed basin's floor has been filled level by sediment and receives water for only part of it
- **THEN** its lake is one round patch of that floor, not cells scattered over it or a strip along its edge

#### Scenario: Two hollows, two lakes

- **WHEN** a basin that overflows has two hollows of at least 3 cells, parted by ground above the cut in its rim
- **THEN** it holds two lakes with different identifiers, each with its own level and outline
