## ADDED Requirements

### Requirement: Shapes traced on the sphere

On a planet, the coastline, the relief bands, the biome shapes and contour lines SHALL be traced from the planet's grid as one surface, with no seam, gap or overlap at the antimeridian or between faces of the grid. A shape containing a pole SHALL be stored as a ring that runs once round the pole and is closed along the pole's latitude, so it covers the pole and nothing else. Every vertex SHALL lie within -180 to 180 degrees of longitude, extended only as far as a ring crossing the antimeridian needs to stay continuous, and within -90 to 90 degrees of latitude.

#### Scenario: Land and water tile the planet

- **WHEN** the coastline of a planet is traced
- **THEN** the land and water polygons' surface areas add up to the sphere's area within 0.1%, and every cell centre lies in the polygon of its own kind, land or water

#### Scenario: A polar landmass

- **WHEN** the coastline of a planet with land over the north pole is traced
- **THEN** one land polygon contains the north pole, its shoreline is one closed line round the pole, and it has no edge along a meridian

#### Scenario: No seam at a face edge

- **WHEN** a contour line of a planet crosses an edge between two faces of the grid
- **THEN** its two pieces on either side are one line, with no gap and no repeated point
