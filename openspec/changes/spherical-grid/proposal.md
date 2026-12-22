# Proposal

## Why

A planet is still a flat lon/lat raster bent round a sphere. The README lists what that costs ("What a planet still approximates"):

- nothing exists above 85°, so each pole is an unmapped cap of about 5° radius;
- the regions are a Voronoi diagram in the Mercator plane, so a border between sites at different latitudes sits off the great-circle bisector;
- flow treats the top and bottom rows as an outlet, so water drains off the edge of the map instead of across the pole.

The raster is also uneven: a planet cell is 26 km wide at the equator and 2.3 km at 85°, so a polar cell holds a twelfth of the ground of an equatorial one while costing the same. This change generates planets on the sphere: a cube-sphere field grid and a spherical Voronoi diagram. Bounded worlds keep today's raster.

## What Changes

- **A cube-sphere field grid for planets.**
  - Planet fields live on an equiangular cube-sphere: 6 faces of N × N cells, with N a quarter of the grid resolution (384 at the default planet resolution of 1536).
  - That is 884,736 cells against 1,113,600 today. Cells are 18 to 26 km across everywhere, and the largest cell holds at most 1.42 times the ground of the smallest, against 11.5 times today.
  - `ScalarField` and `FieldStore` hold both kinds, the lon/lat raster and the cube-sphere. A field carries its grid, and every stage measures, walks and samples it through one grid interface.
  - Bounded worlds (region, continent, custom footprints) keep the lon/lat raster, the Mercator-plane Voronoi diagram and their exact output today.
- **A planet covers the whole sphere.**
  - Its extent becomes ±90° of latitude. Control points, hotspots and skeleton points are spread up to the poles.
  - Noise, land, tectonics, relief, flow, climate and biomes all reach the poles.
- **Regions from a spherical Voronoi diagram.**
  - On a planet, regions come from a spherical Delaunay triangulation, built with the existing `d3-delaunay` through a stereographic projection.
  - Borders lie on the great-circle bisector before they are curved, and a region can contain a pole.
- **Flow across the poles.**
  - A planet has no border: every land cell drains to the sea, a lake or a closed basin, and a river can cross a pole or a cube face edge without a break.
- **Shapes traced on the sphere.**
  - Coast, relief bands and biome shapes are traced on a triangle mesh over the cell centres, so they have no seam at face edges and close round the poles.
  - Close-zoom detail and map tiles sample the cube-sphere fields with no seam at face edges.
- **Views.**
  - The flat map stays Web Mercator and stops at ±85.05°, as MapLibre does.
  - The globe shows the polar caps, drawn by a layer of its own above 85°.
- **Phased behind a planet-grid switch.** Stages move to the cube-sphere one at a time, with adapters resampling fields at the boundary between ported and unported stages. The switch keeps today's planet as the default until every stage is ported, then flips and is removed.
- **BREAKING:**
  - New planets differ everywhere, and so do the stored fields of a planet.
  - Saved planets load and regenerate on the new grid:
    - they keep their control points, parameters and edit log;
    - region, plate and generated control point ids stay;
    - coast, elevation and rivers change in detail;
    - river node, lake and skeleton anchor ids change, so `moveRiverNode`, `moveSkeletonAnchor` and `removeValley` edits on an old planet no longer find their target and are reported as dropped.
  - The world file stays at format version 2: a field's entry in the chunk table gains an optional `grid`, absent for lon/lat.
  - The control points stage gains a "Latitude limit" parameter, 90 by default. Saved planets load with the 85 they stopped at, so their control points stay put, from a recipe too.
- **Not in this change**, deliberately:
  - performance work: the planet budget of 5 s stays unmet, as today, and this change must not make it worse;
  - a spherical grid for bounded worlds;
  - picking or editing above 85° on the flat map;
  - advecting rainfall along true wind paths on the sphere (climate keeps its zonal kernel on an auxiliary lon/lat raster).

## Capabilities

### New Capabilities

None. The cube-sphere grid is part of `world-model`.

### Modified Capabilities

- `world-model`:
  - a planet spans the whole sphere;
  - fields live on a lon/lat raster or, for a planet, on a cube-sphere;
  - saved planets from earlier builds are upgraded.
- `regions`:
  - control points spread up to the poles on a planet, within a latitude limit that saved planets keep at 85;
  - spherical Voronoi regions on a planet, which may contain a pole.
- `land-and-sea`: land and sea reach the poles.
- `plate-tectonics`: plates, boundaries and the uplift field are continuous across the poles and face edges.
- `relief-skeleton`: the skeleton's points and domain cover the whole planet.
- `hydrology`: on a planet, flow has no border and routes across poles and face edges.
- `rivers`: rivers are continuous across the poles and face edges.
- `climate`: temperature and rainfall reach the poles without a seam.
- `biomes`: every cell of a planet has a biome, the poles included.
- `vector-map`: coast, relief bands and biome shapes traced on the sphere, closing round the poles.
- `zoom-detail`: detail sampled from the cube-sphere without seams.
- `map-view`: the flat map stops at ±85.05°, and the globe shows the polar caps.

`generation-pipeline` has no requirement change: the stages, their order and the time budgets stay as they are.

## Impact

- **New code:**
  - `src/lib/world/fields/grid.ts`: the grid interface, the lon/lat raster and the cube-sphere, with neighbours, cell centres, areas, step lengths and point-to-cell lookup;
  - `src/lib/world/fields/cubeSphere.ts`: face geometry, padded faces with halos, and the neighbour table;
  - `src/lib/world/fields/adapters.ts`: resampling between the two grids during the migration;
  - `src/lib/world/geometry/sphericalVoronoi.ts`: the spherical Delaunay and Voronoi;
  - `src/lib/world/generation/vector/meshContour.ts`: marching triangles over cell centres;
  - a polar cap layer in `src/lib/rendering/`.
- **Changed code:** every module that assumes a lon/lat raster:
  - `ScalarField`, `gridGeometry.ts`, `resample.ts`, `distanceField.ts`, `regionRaster.ts`, `land.ts`, `surfaceNoise.ts`, `sampling.ts`, `vector/smooth.ts`, `vector/contour.ts`;
  - `parallel/rows.ts` (bands over stacked faces);
  - the `regions`, `landMask`, `tectonics`, `intraplate`, `hotspots`, `controlPoints`, `skeleton`, `height`, `coastline`, `relief`, `flow`, `water`, `rivers`, `climate`, `biomes` and `biomeMap` steps;
  - the kernels `height/computeHeight.ts`, `height/landTerrain.ts`, `flow/computeFlow.ts`, `water/computeWater.ts` and `climate/computeClimate.ts`;
  - `skeleton/points.ts`, `domain.ts`, `fields.ts`, `blur.ts`, `burn.ts`, `graph.ts`, `extract.ts` and `evaluate.ts`;
  - `detail/bicubic.ts`, `detail/detail.ts`, `detail/snapshot.ts` and `detail/valleys.ts`;
  - `rendering/fieldImage.ts`, `rendering/contours.ts` and `rendering/tiles/*`;
  - `model/world.ts` (`GLOBE_EXTENT`), `model/types.ts`, and `serialization/serializer.ts` and `migrate.ts`;
  - `editor/describe.ts` and `MapView.svelte`.
- **Files:** a planet's fields shrink by about a fifth: 3.5 MB per field in memory instead of 4.5 MB. Fields are 34 of the 44 MB of a planet's `.world` file today, so the file should lose about 7 MB.
- **Time:** expected neutral to slightly faster on the planet (design §9). Bounded worlds are unchanged, checked by `npm run hashes`.
- **Tests:**
  - the grid's geometry and neighbours;
  - the spherical Voronoi;
  - drainage and rivers across the poles and face edges;
  - seamless fields and shapes at face edges and the poles;
  - the saved-planet upgrade;
  - the stage hashes of bounded worlds;
  - the benchmark and tile budgets;
  - adapted `planet.test.ts` scenarios;
  - e2e checks on the globe's polar caps.
- **Coordination:** `binary-world-format` has landed: fields are saved in binary chunks, worlds can be saved as recipes, and control points come from a Poisson-disc sampler. `physical-processes` also modifies the "Whole-world serialization" and "Flow routing" requirements: whichever of the two is archived second starts from the other's text.
