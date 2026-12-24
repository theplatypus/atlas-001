## MODIFIED Requirements

### Requirement: One region per control point

The regions stage SHALL build one region per control point, clipped to the world. On a bounded world, a region SHALL be a Voronoi cell computed in the Mercator plane, so cells keep their shape on the ground at every latitude. On a planet, "Planet borders" SHALL choose the diagram. With "On the sphere" (the default for a new world), a region SHALL be a cell of the spherical Voronoi diagram of the control points: its straight borders lie on the great-circle bisector between its site and each neighbour, and two regions are neighbours when their cells touch on the sphere, across the antimeridian and over a pole too. With "On the flat map", it SHALL be a Voronoi cell computed in the Mercator plane, as on a bounded world, with cells at the antimeridian bounded by their true neighbours across it. The setting SHALL have no effect on a bounded world. Optional Lloyd relaxation SHALL move generating sites, towards the cell's centroid on the sphere for a spherical diagram, so later stages map positions to regions by polygon rather than by control point.

#### Scenario: Cells at high latitude are not stretched

- **WHEN** a planet's regions are built
- **THEN** cells near the poles are about as wide as they are tall on the ground

#### Scenario: Borders on the great-circle bisector

- **WHEN** a planet's regions are built on the sphere with curvature and border noise at 0
- **THEN** every point of a border between two regions, except on the planet's limits of latitude, is equidistant along the surface from their two sites, to within 0.001 degrees

#### Scenario: The planet is tiled once

- **WHEN** a planet's regions are built on the sphere at the default curvature and border noise
- **THEN** the regions' surface areas add up to the area between the planet's limits of latitude, to within 0.1%, and no stored cell lies in two regions or in none

#### Scenario: A region round a pole

- **WHEN** a planet has so few control points that one region surrounds a pole
- **THEN** that region's polygon runs once round the planet and is closed along the limit of latitude, and the planet is still tiled once

#### Scenario: Bounded worlds keep their regions

- **WHEN** a region or a continent is generated with "Planet borders" at either value
- **THEN** its regions, and every stage after them, are identical, bit for bit

## ADDED Requirements

### Requirement: Ground counted in its own region

On a planet whose regions are built on the sphere, a region's elevation statistics and mean climate SHALL be taken over the stored cells whose nearest site, along the surface, is that region's, at every latitude and across the antimeridian.

#### Scenario: Statistics match the ground

- **WHEN** a planet's heights and climate are generated
- **THEN** each region's minimum, mean and maximum elevation, and its mean temperature and rainfall, equal those worked out afresh from the stored cells nearest to its site along the surface

#### Scenario: Across the antimeridian

- **WHEN** a stored cell just west of the antimeridian is nearest to a site just east of it
- **THEN** it is counted in that site's region
