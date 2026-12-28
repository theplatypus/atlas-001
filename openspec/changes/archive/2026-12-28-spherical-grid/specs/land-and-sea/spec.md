## ADDED Requirements

### Requirement: Land and sea reach the poles

On a planet, the land mask, the land potential and the region land states SHALL be decided at the poles as everywhere else, from the continent field sampled on the sphere, with no band of latitude forced to land or sea and no seam at the antimeridian or between faces of the planet's grid.

#### Scenario: A polar continent

- **WHEN** a planet is generated with a seed whose continent field is above sea level at the north pole
- **THEN** the cells within 5 degrees of the north pole are land, and the coast round them is a closed line

#### Scenario: No seam between faces

- **WHEN** the land potential is compared on either side of every edge between two faces of a planet's grid
- **THEN** the difference between neighbouring cells across an edge is no larger than the largest difference between neighbouring cells within a face

### Requirement: Straits and islands of even width on a planet

On a planet, the straits that cut continental islands off, the clearance kept round coastal islands and the smallest island kept SHALL be measured on the ground, the same in every direction and at every latitude, and SHALL work across the poles, the antimeridian and the edges between faces of the planet's grid.

#### Scenario: A strait at high latitude

- **WHEN** a continental island is cut off by a strait above 70 degrees of latitude
- **THEN** the median width of the strait where it runs north-south is within 20% of its median width where it runs east-west

#### Scenario: Islands across a face's edge

- **WHEN** a coastal or volcanic island covers cells on two faces
- **THEN** it is one island, kept or drowned as a whole
