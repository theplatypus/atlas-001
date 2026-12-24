# Proposal

## Why

A planet's regions are not the regions of a sphere, in two ways:

- **Borders.** The Voronoi diagram is built in the Mercator plane, so a border between sites at different latitudes sits off the great-circle bisector.
- **Statistics.** The height and climate stages look for each cell's region with a second diagram, in plain longitude and latitude, that does not join up across the antimeridian. Many cells are counted in the wrong region, so a region's elevation and climate figures include its neighbours' ground.

A prototype measured both on 4,000 well-spread random sites, the planet's preset count, against the nearest site on the sphere:

| Latitude                      | Ground on the wrong side of a border | Cells counted in the wrong region |
| ----------------------------- | -----------------------------------: | --------------------------------: |
| 0–30°                         |                                0.4 % |                             1.4 % |
| 30–60°                        |                                1.3 % |                            10.7 % |
| 60–75°                        |                                3.0 % |                            27.3 % |
| 75–85°                        |                                5.8 % |                            48.1 % |
| Within 1° of the antimeridian |                                    — |                            35.5 % |
| All                           |                                    — |                             8.8 % |

This is the first of three changes that put planets on a sphere. It stands on its own, on today's grid. `planet-grid-interface` and `spherical-grid` follow.

## What Changes

- **Regions from a spherical Voronoi diagram, on a planet.**
  - Borders lie on the great-circle bisector between their two sites before they are curved.
  - Neighbours are true neighbours on the sphere, across the antimeridian and over a pole.
  - Lloyd relaxation and region centroids are worked out on the sphere.
  - The planet still stops at ±85°, so cells are cut there as today. `spherical-grid` takes them to the poles.
- **Region statistics count the right ground, on a planet.** The height and climate stages count each cell in the region whose site is nearest along the surface.
- **A "Planet borders" setting** on the regions stage: "On the sphere", the default for a new world, or "On the flat map", as before. A world saved without it opens with "On the flat map", so it regenerates as it was made.
- **BREAKING:** a new planet differs from the one the same seed gave before, from its regions onwards. Its control points are the same.
- Regions, continents and custom sizes are unchanged, to the bit.
- **Not in this change:**
  - anything above 85°, or a different field grid (`spherical-grid`);
  - the same lookup on a bounded world, which also measures in plain degrees. It is less wrong there, and correcting it would change every region's and continent's figures.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `regions`: on a planet, regions are cells of a spherical Voronoi diagram, and each cell's ground is counted in its own region.
- `world-model`: a planet saved before this change regenerates as it was made.

## Impact

- **New code:** `src/lib/world/geometry/sphericalVoronoi.ts`: the triangulation, the cells, clipping at a latitude, and the nearest-site walk. It uses the existing `d3-delaunay`; there is no new dependency.
- **Changed code:**
  - `generation/steps/regions.ts`: the diagram on a planet, and the new setting;
  - `generation/height/computeHeight.ts` and `generation/climate/computeClimate.ts`: the nearest-site lookup;
  - `generation/steps/height.ts` and `generation/steps/climate.ts`, which pass it the sites;
  - `serialization/migrate.ts`, `scripts/hashes.ts` (`--saved`);
  - `editor/paramLayout.ts` and `wiki/pages/land.md`, for the setting;
  - `README.md`.
- **Time:** the prototype triangulates 4,000 sites in about 7 ms. The nearest-site walk replaces a search of the same kind. No budget changes.
- **Saved worlds:** nothing changes until "Planet borders" is switched.
- **Tests:** the diagram on its own, region borders and statistics on a planet, a saved planet, and the hashes of bounded worlds.
