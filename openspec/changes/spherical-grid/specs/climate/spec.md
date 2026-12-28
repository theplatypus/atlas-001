## ADDED Requirements

### Requirement: Climate over the whole planet

On a planet, temperature, the seasons, the growing season and rainfall SHALL be computed up to both poles and written to every cell of the planet's grid, with no seam at the antimeridian or between faces of the grid. Sea-level temperature at a pole SHALL be the pole temperature the stage reports.

#### Scenario: The poles have a climate

- **WHEN** a planet is generated with an axial tilt of 23.5 degrees
- **THEN** the cells within 2 degrees of each pole have a mean sea-level temperature within 1 °C of the reported pole temperature

#### Scenario: No seam between faces

- **WHEN** temperature and rainfall are compared across every edge between two faces of a planet's grid
- **THEN** the difference between neighbouring cells across an edge is no larger than the largest difference between neighbouring cells within a face at the same latitude, plus 1%

#### Scenario: No seam where the wind starts its walk

- **WHEN** a planet has a continent lying across the antimeridian
- **THEN** the seasons, the rainfall and the distance inland differ no more between neighbouring land cells on either side of it than between neighbouring land cells at the same latitude, plus 1%
