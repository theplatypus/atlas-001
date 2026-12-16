## MODIFIED Requirements

### Requirement: Well-spread control points

The control points stage SHALL place a deterministic, well-spread set of points (minimum-distance dart throwing) inside the world, keeping a border margin, with the count and spacing derived from the extent by default. On a planet, points SHALL be spread over the whole sphere, poles included, with latitudes drawn by their sine so points spread evenly over the surface, distances measured along great circles and no border margin.

#### Scenario: Points keep their distance

- **WHEN** control points are generated
- **THEN** no two are closer than the minimum spacing and all lie inside the extent less the margin

#### Scenario: A planet's points reach the poles

- **WHEN** a planet's control points are generated with default parameters
- **THEN** the share of points above 80 degrees north, and the share below 80 degrees south, are each within 30% of that band's share of the sphere's area (0.76%)

### Requirement: One region per control point

The regions stage SHALL build one region per control point. On a bounded world, a region SHALL be a Voronoi cell computed in the Mercator plane, so cells keep their shape on the ground at every latitude, clipped to the world. On a planet, a region SHALL be a cell of the spherical Voronoi diagram of the control points: its straight borders lie on the great-circle bisector between its site and each neighbour, cells cover the sphere exactly once, cells at the antimeridian are bounded by their true neighbours across it, and the cell holding a pole contains it. Optional Lloyd relaxation SHALL move generating sites, towards the cell's centroid on the sphere on a planet, so later stages map positions to regions by polygon rather than by control point.

#### Scenario: Cells at high latitude are not stretched

- **WHEN** a planet's regions are built
- **THEN** cells near the poles are about as wide as they are tall on the ground

#### Scenario: Borders on the great-circle bisector

- **WHEN** a planet's regions are built with curvature and border noise at 0
- **THEN** every border vertex is equidistant along great circles from the two sites either side of it, to within 0.001 degrees

#### Scenario: The poles belong to a region

- **WHEN** a planet's regions are built
- **THEN** exactly one region contains each pole, and the regions' surface areas add up to the sphere's area within 0.1%
