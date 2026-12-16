## ADDED Requirements

### Requirement: Land and sea reach the poles

On a planet, the land mask, the land potential and the region land states SHALL be decided at the poles as everywhere else, from the continent field sampled on the sphere, with no band of latitude forced to land or sea and no seam at the antimeridian or between faces of the planet's grid.

#### Scenario: A polar continent

- **WHEN** a planet is generated with a seed whose continent field is above sea level at the north pole
- **THEN** the cells within 5 degrees of the north pole are land, and the coast round them is a closed line

#### Scenario: No seam between faces

- **WHEN** the land potential is compared on either side of every edge between two faces of a planet's grid
- **THEN** the difference between neighbouring cells across an edge is no larger than the largest difference between neighbouring cells within a face
