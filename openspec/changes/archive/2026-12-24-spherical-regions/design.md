# Design

## Context

See proposal.md for the motivation and the measured errors. What the code does today:

- **The diagram.** `steps/regions.ts` maps sites to a plane of longitude and `mercatorY(latitude)`, copies them one world to the left and right on a planet, and builds a `d3-delaunay` Voronoi clipped to the extent less "Clip margin". The middle copy is kept.
- **Curved borders.** `curveBorders` replaces each edge with `borderCurve`, a cubic with a `wiggle`. The curve is a function of the edge's ends, the two sites and a random stream keyed by the two regions, built in an order fixed by the region ids. It finds the region across an edge by comparing distances at the edge's midpoint.
- **What is stored.** Rings have continuous longitudes, so one that crosses the antimeridian runs past ±180. Coordinates are rounded to 5 decimals. A region has a `site`, a `centroid`, `area` (planar) and `surfaceArea` (on the sphere).
- **Who reads the shapes.** `rasterizeRegions` (land mask, biomes) scans the rings in lon/lat. `sharedBorder` (tectonics) matches the vertices two rings have in common, with a turn of 360° at the antimeridian. Tectonics already accepts neighbours with no common border, because today's clipping makes some.
- **Who looks for the nearest site.** `heightRows` and the climate's surface rows each build `new Delaunay(sites)` in plain lon/lat and call `find(x, y, hint)` per cell. Neither copies sites across the antimeridian. The result feeds each region's elevation, temperature and rainfall, and `biomes.ts` classifies a region with no land from that climate.
- **Threads.** The height and climate row kernels run on workers, so whatever they share must be plain, cloneable data.
- **Old worlds.** `migrateLoaded` fills in the settings a world was saved without, so that it regenerates as it was made. `sampler: 'dart'` is the model to follow.

## Goals / Non-Goals

**Goals:**

- One module that knows the spherical diagram, usable later by the skeleton's point graph and by a planet that reaches the poles.
- No change of a single bit for a bounded world, or for a saved planet.

**Non-Goals:**

- Regions above 85°. The latitude limit is the extent's, whatever it is, so `spherical-grid` only has to move it.
- A border drawn as an exact great circle at every point. It is stored as points joined by straight lines in lon/lat, as today.

## Decisions

### 1. The triangulation goes through a stereographic projection

- `sphericalDelaunay(sites)` takes unit vectors:
  - it projects every site but the first from that first site onto a plane;
  - it triangulates the plane with `d3-delaunay`;
  - it joins each edge of the convex hull to the first site.
- Circles stay circles in this projection, so the result is the sphere's Delaunay triangulation.
- A triangle's circumcentre is the normal of the plane through its three corners. The hull's triangles must be wound the other way from `d3-delaunay`'s, or their circumcentres land on the far side of the sphere.
- The prototype checked 4, 10, 1,000 and 4,000 sites: 2n − 4 triangles, every circumcircle empty, and cell areas adding up to 4π to 12 digits, in about 7 ms for 4,000.
- The result is plain typed arrays: triangles, circumcentres, and neighbours in compact form with the two circumcentres of each shared edge.
- **Edge cases.**
  - The preset sites are never closer than their spacing, but points moved by hand can coincide. Of two sites closer than 1e-9 radians the later gets no cell, as `d3-delaunay` does today.
  - Below 4 distinct sites there is no triangulation, and the regions stage uses the flat diagram. "Control point count" starts at 4, so only deleting points leads there.
- _Alternative: the `d3-geo-voronoi` package._ It does the same construction, but adds a dependency and returns GeoJSON to convert back.
- _Alternative: a 3D convex hull._ The same triangles, with a new algorithm to write and make robust.

### 2. Borders are curved in a plane of their own

- Each border is projected gnomonically about its midpoint, in degrees. Great circles are straight lines there, so `borderCurve` and `wiggle` run unchanged.
- The plane is a function of the border alone: its centre is worked out from the two ends in the order of the region ids, and its axes point east and north at that centre. Both regions therefore compute the same points.
- The region across each edge comes from the triangulation, not from comparing distances.
- A border with an end or a site more than 60° from its midpoint, possible only with a handful of points, stays a great circle.
- Whatever the curvature, points are added along a border's long pieces so that the straight lon/lat segments stay within 0.005° of the great circle, a fiftieth of a cell.

### 3. Cells are cut at the latitude limits after curving

- The limits are the extent's, less "Clip margin", as today.
- A border's crossing of a limit is worked out on the arc between two of its points, taken in the border's own order, so both neighbours get the same crossing. This happens on unit vectors: longitudes change too fast near a pole to interpolate them.
- Between two crossings a ring follows the parallel.
- A cell round a pole has a border that winds once round the planet. Its ring runs from one meridian to the same one 360° on, and back along the limit.
- _Alternative: clip first, then curve, as today._ A curve could then cross the limit again.

### 4. Lloyd relaxation, centroids and areas

- Relaxation moves each site to the centroid of its cell on the sphere: the normalised, area-weighted mean of its triangles' centroids.
- `centroid` is worked out the same way from the clipped ring, and falls inside the extent without wrapping.
- `area` and `surfaceArea` keep their meaning and their functions.

### 5. The nearest site is found by walking the triangulation

- From a hint, move to whichever neighbour is closer to the cell, until none is. On a Delaunay triangulation this always ends at the nearest site.
- "Closer" is the larger dot product of unit vectors, so there is no trigonometry per comparison. Walking along a row makes the last answer a good hint, as today.
- The height and climate kernels are given the neighbours and the sites' vectors as shared arrays, on a planet built on the sphere. Otherwise they keep today's `Delaunay.find`.
- _Alternative: read the land mask's region index per cell._ That raster follows the coast's warp, so it answers another question, and the climate stage would depend on it.

### 6. "Planet borders" keeps older planets as they were

- `regions.diagram` is `'sphere'` or `'mercator'`, shown as "Planet borders" with "On the sphere" and "On the flat map", behind the topic's More fold, next to "Point sampler".
- `migrateLoaded` sets `'mercator'` when the setting is absent. The height and climate stages read the same setting to choose their lookup, so one switch covers borders and statistics.
- `scripts/hashes.ts --saved` sets it too, so the saved-world baselines keep checking old planets.
- It is temporary. A planet on the cube-sphere has no Mercator plane to fall back on, and `spherical-grid` removes the setting.
- _Alternative: no setting, and saved planets change when regenerated._ That breaks the rule that a saved world regenerates as it was made, and drops edits that name rivers and valleys.

## Risks / Trade-offs

- [Every new planet changes from the regions onwards, so planet hashes, fixtures and screenshots move] → They are recorded again once, in one task, after checking that `--saved` still gives the old ones.
- [The visible gain is modest: in the prototype, a corner of today's cells is nearer another site than its own by a median of 3 km at 30–60°, and 15 km above 75°] → The statistics are the larger correction, and the module is needed by `spherical-grid`.
- [Two diagrams to maintain until `spherical-grid`] → The flat one is needed for bounded worlds anyway. Only the three copies across the antimeridian are extra.
- [Regions become neighbours over the pole with no common border on the map] → Tectonics already skips such pairs. Plates may now grow across the pole, which is right.

## Migration Plan

One branch, merged when done. To go back, revert it: a world saved with the setting still loads, because an unknown setting is ignored.
