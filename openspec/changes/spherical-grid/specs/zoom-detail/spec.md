## ADDED Requirements

### Requirement: Detail on the planet's grid

On a planet, detailed land, sea and elevation SHALL be interpolated from the planet's grid smoothly across the antimeridian, the edges between faces of the grid and the poles, and the level of detail SHALL follow the grid's nominal cell size, a quarter of a degree of arc at the default resolution. At level 0 the rules for bounded worlds SHALL hold at every stored cell centre of the planet.

#### Scenario: No seam at a face edge

- **WHEN** detailed elevation is sampled at level 6 along a line crossing an edge between two faces of a planet's grid, every 100 m
- **THEN** no step between consecutive samples is more than twice the largest step within 5 km either side of the edge

#### Scenario: Level 0 at the poles

- **WHEN** land and sea are evaluated at level 0 at every stored cell centre within 5 degrees of a pole
- **THEN** they match the stored land mask plus the islands everywhere
