# regions Specification

## Purpose

Defines the control points and the regions grown from them: the unit of the map, with curved organic borders shared exactly by neighbours and an adjacency graph used by every later stage.

## Requirements

### Requirement: Well-spread control points

The control points stage SHALL place a deterministic, well-spread set of points inside the world, keeping a border margin, with the count and spacing derived from the extent by default. A `sampler` parameter SHALL choose how: `poisson`, the default for new worlds, or `dart`, minimum-distance dart throwing as before. The Poisson-disc sampler SHALL keep adding points around those already placed until no more are found to fit at the spacing, then keep a seeded subset of `count` points if it placed more. It SHALL place `count` points whatever the size of the world, unless a minimum spacing larger than the default leaves no room for them; a smaller minimum spacing SHALL change nothing. On a planet, points SHALL be spread up to the poles, with no margin there, latitudes SHALL be drawn by their sine and distances measured along the surface, so points spread evenly over the sphere, and the default spacing SHALL follow from the sphere's area rather than the extent's area in square degrees. A world saved without the `sampler` parameter SHALL load with `dart`, so its control points, its regions and every edit naming a point stay as they were when it regenerates. A "Latitude limit" setting (default 90) SHALL bound how far from the equator a planet's points are placed, with the border margin kept at any limit below 90. A planet saved before planets reached the poles SHALL load with the latitude it stopped at, for the same reason.

#### Scenario: Points keep their distance

- **WHEN** control points are generated
- **THEN** no two are closer than the minimum spacing and all lie inside the extent less the margin

#### Scenario: The count asked for

- **WHEN** the region, continent and planet presets are generated with the default sampler from seeds `bench-1`, `bench-2` and `bench-3`
- **THEN** each has exactly the count its preset asks for: 180, 720 and 4,000 points

#### Scenario: Custom sizes and tight spacings

- **WHEN** worlds from 5 by 5 to 359 by 170 degrees ask for 4 to 2,000 points, and a planet asks for a minimum spacing of 0.1
- **THEN** each has exactly the count it asks for, and the planet is placed as with no minimum spacing

#### Scenario: No large gaps

- **WHEN** control points are generated with the default sampler at the default spacing
- **THEN** every place in the extent less the margin lies within twice the spacing of a control point

#### Scenario: Even over the sphere

- **WHEN** a planet's control points are generated with the default sampler
- **THEN** each of six latitude bands of equal surface area holds between 15% and 18.5% of the points

#### Scenario: A world saved before the Poisson-disc sampler

- **WHEN** a world saved without the `sampler` parameter, with a moved control point, is loaded and its control points regenerated
- **THEN** it has the same control point identifiers and positions as when it was saved, and the moved point is where it was moved

#### Scenario: A planet's points reach the poles

- **WHEN** a planet's control points are generated with default parameters
- **THEN** the share of points above 80 degrees north, and the share below 80 degrees south, are each within 30% of that band's share of the sphere's area (0.76%)

#### Scenario: A planet saved before it reached the poles

- **WHEN** a planet saved with an extent of 85 degrees north and south is loaded and its control points regenerated, with either sampler
- **THEN** it has the same control point identifiers and positions as when it was saved

### Requirement: One region per control point

The regions stage SHALL build one region per control point, clipped to the world. On a bounded world, a region SHALL be a Voronoi cell computed in the Mercator plane, so cells keep their shape on the ground at every latitude. On a planet, a region SHALL be a cell of the spherical Voronoi diagram of the control points: its straight borders lie on the great-circle bisector between its site and each neighbour, two regions are neighbours when their cells touch, across the antimeridian and over a pole too, and the cell holding a pole contains it. Optional Lloyd relaxation SHALL move generating sites, towards the cell's centroid on the sphere on a planet, so later stages map positions to regions by polygon rather than by control point.

#### Scenario: Cells at high latitude are not stretched

- **WHEN** a planet's regions are built
- **THEN** cells near the poles are about as wide as they are tall on the ground

#### Scenario: Borders on the great-circle bisector

- **WHEN** a planet's regions are built with curvature and border noise at 0
- **THEN** every point of a border between two regions is equidistant along the surface from their two sites, to within 0.001 degrees

#### Scenario: The planet is tiled once

- **WHEN** a planet's regions are built at the default curvature and border noise
- **THEN** the regions' surface areas add up to the sphere's area, to within 0.1%, and no stored cell lies in two regions or in none

#### Scenario: A region round a pole

- **WHEN** a planet's regions are built
- **THEN** exactly one region holds each pole, and its polygon runs once round the planet and is closed along the pole's latitude

#### Scenario: Bounded worlds keep their regions

- **WHEN** a region or a continent is generated
- **THEN** its regions are the cells of the Voronoi diagram in the Mercator plane

### Requirement: Region adjacency graph

Regions SHALL be linked by an undirected adjacency graph with stable edge keys, each edge carrying the shared border.

#### Scenario: Neighbours are known

- **WHEN** a region is selected
- **THEN** its neighbours are listed from the adjacency graph

### Requirement: Curved, noisy, shared borders

Each border between two regions SHALL be a curve (by "curvature", default 0.45) with an irregular wiggle (by "border noise", default 0.35), drawn with a configurable number of points. A border SHALL be a function of the two regions alone, so both neighbours share exactly the same line, and no border SHALL cross itself or another, at any curvature or noise.

#### Scenario: Neighbours share their border exactly

- **WHEN** two adjacent regions' polygons are compared
- **THEN** the run of points they share is identical, on a region and on a planet

#### Scenario: No crossings at full settings

- **WHEN** regions are built at curvature 0.9 and border noise 1
- **THEN** no region polygon has crossing segments

#### Scenario: Straight cells at zero

- **WHEN** curvature and border noise are 0
- **THEN** the regions are the straight Voronoi cells

### Requirement: Region attributes

Each region SHALL carry its site, centroid, planar area, spherical surface area, source control point and, once later stages have run, land state, elevation statistics, mean climate, plate and biome.

#### Scenario: Areas are reported

- **WHEN** a region is inspected
- **THEN** its area in square degrees and its surface area are both available

### Requirement: Ground counted in its own region

On a planet, a region's elevation statistics and mean climate SHALL be taken over the stored cells whose nearest site, along the surface, is that region's, at every latitude, poles included, and across the antimeridian, each cell counting by its area.

#### Scenario: Statistics match the ground

- **WHEN** a planet's heights and climate are generated
- **THEN** each region's minimum, mean and maximum elevation, and its mean temperature and rainfall, equal those worked out afresh from the stored cells nearest to its site along the surface, weighted by area

#### Scenario: Across the antimeridian

- **WHEN** a stored cell just west of the antimeridian is nearest to a site just east of it
- **THEN** it is counted in that site's region
