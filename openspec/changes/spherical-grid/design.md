# Design

## Context

See proposal.md for the motivation. This is what the code does today, read from the source.

**The planet's grid.**

- `GLOBE_EXTENT` in `model/world.ts` is ±180 × ±85. `defaultResolutionFor` caps the resolution at 1536, so a planet's fields are 1536 × 725 = 1,113,600 cells of 0.234°.
- A cell is 26 km wide at the equator and 2.3 km at 85°. Its height is 26 km everywhere, so the cell area varies 11.5 times.
- `spansGlobe(extent)` (width ≥ 360°) is the only test for "planet". It is derived, never stored.

**The field container.**

- `ScalarField` (`fields/scalarField.ts`) is `width`, `height`, `extent` and a `Float32Array` in row-major order.
- `sample(x, y)` is bilinear on cell centres and clamps at the edges: it does not wrap in longitude. `sampleNormalized` is the nearest cell.
- `FieldStore` is a map from id to `ScalarField`.
- `serializer.ts` saves each field as a compressed chunk of a version 2 `.world` file, with `width`, `height` and `extent` in the `info` of its entry in the chunk table. Version 1 JSON is still read. A recipe holds no field at all: only the metadata, extent included, the parameters and the edits. `migrate.ts` fills in what an older world was saved without, whichever format it came in.

**Who assumes a lon/lat raster.** Grepping for `ScalarField`, `gridGeometry`, `cellWidth`, `wrapX`, `wrapColumn`, `row * width` and `mercator` gives this list.

- _Geometry helpers:_
  - `generation/gridGeometry.ts`: `fieldDimensions`, and `gridGeometry` with its per-row `cellWidth` from `lonScale`;
  - `model/types.ts`: `lonScale`, clamped at 1e-3 near the poles, `wrapLongitude` and `clampInsideExtent`.
- _Raster kernels:_
  - `distanceField.ts`: `chamferDistance`, `chamferNearest` and `signedCoastDistance`, two-pass sweeps with `cellWidth` per row and `wrapX`;
  - `vector/smooth.ts`: `gaussianBlur`, separable by rows and columns with `wrapX`;
  - `skeleton/blur.ts`: `boxBlur`;
  - `resample.ts`: `resampleNearest` and `resampleBilinear`;
  - `regionRaster.ts`: `rasterizeRegions` scans lon/lat rings row by row, and `warpedSourceRows` offsets cells by noise in degrees.
- _Stages over the raster:_
  - `landMask.ts`: `landMaskRows`, `edgeRegions` and `createContinentSampler`;
  - `land.ts`: `landFromElevation` and `signedLand`;
  - `tectonics.ts`: three Gaussian blurs at σ ≈ 8.7 cells plus `chamferNearest`;
  - `intraplate.ts`: `chamferNearest` and `relax`;
  - `height/computeHeight.ts` and `height/landTerrain.ts`: `prepareTerrainGrid` and `fieldDimensions`;
  - `flow/computeFlow.ts`: D8 tables `DIRECTION_COL`, `stepLength` per row and `wrapColumn`. `priorityFlood` seeds the top and bottom rows as outlets on a planet: "only the poles can act as an edge outlet";
  - `water/computeWater.ts`;
  - `climate/computeClimate.ts`: `climateAir` walks each row along the zonal wind, `blurRows` mixes across latitudes, and latitude is read from the row;
  - `biomes.ts` and `biomeMap.ts`.
- _Vector tracing:_
  - `vector/contour.ts`: `traceLattice` (marching squares on the cell-centre lattice), `assemble` and `ringIndex` by latitude band;
  - `coastline.ts` (`signedLandField`), `relief.ts`, `biomeMap.ts` and `rendering/contours.ts`.
- _Ids:_
  - `rivers.ts` names river nodes `rv_r<row>c<col>`, and `water.ts` names lakes `lk_r<row>c<col>`;
  - `rivers.ts` has `unwrapPath` for the antimeridian, and converts "min catchment" from square degrees to cells using the mean cell area.
- _The skeleton:_
  - `points.ts`: a lattice in degrees scaled by cos(latitude), with ids `sk_v<level>_<i>_<j>`;
  - `domain.ts`: `cellAt` and `sampleGrid` on a lon/lat grid;
  - `fields.ts`: `targetGrid` and `strikeField`;
  - `burn.ts`: supercover rasterisation of valleys;
  - `graph.ts` and `extract.ts`;
  - `evaluate.ts`: a bucket index in degrees scaled by cos(latitude).
- _The regions:_
  - `steps/regions.ts` builds the Voronoi diagram with `d3-delaunay` in a plane of longitude and `mercatorY(latitude)`, clamped at ±89.5°;
  - it replicates the sites three times across the antimeridian, keeps the middle copy, and curves the borders in that plane (`curveBorders`, `wiggle`).
- _Sampling:_ `sampling.ts` `sampleSpacedPoints` places a planet's points inside the extent less a margin, with either sampler: `poisson` fills the surface by distance along it, and `dart`, kept for older worlds, draws latitudes by their sine.
- _Detail and tiles:_
  - `detail/bicubic.ts`: `sampleBilinear` and `sampleBSplines` wrap columns and clamp rows;
  - `detail/snapshot.ts`: `DetailField` is `{width, height, extent, data}`;
  - `detail/detail.ts` and `detail/valleys.ts`;
  - `rendering/tiles/tileGrid.ts`: the Web Mercator lattice, `latticeLat`;
  - `demTile.ts`, `reliefTile.ts` and `vectorTile.ts`.
- _Rendering:_
  - `rendering/fieldImage.ts` resamples each Mercator row from the lon/lat raster for an `image` source;
  - `MapView.svelte` switches `setProjection('globe' | 'mercator')`.
- _Edits:_ `model/applyEdit.ts` clamps positions with `clampInsideExtent`.

**Already spherical:**

- `surfaceNoise.ts` samples 3D noise on a sphere of radius 180/π for a planet;
- `arcDistance`, region `surfaceArea`, plate rotations about Euler poles (`plates.ts`, `hotspots.ts`) and the climate's insolation by latitude.

**The view.** MapLibre (6.17) draws both the flat map and the globe from Web Mercator tiles, which stop at ±85.0511°. On the globe it fills the area above that with a flat colour. This is to be confirmed in task 1.3.

**Budgets.**

- The planet takes 7.7 s inline and 5.8 s on 10 threads (commit `44b6a6a`), against 5 s. Before that commit, per-cell stages made up most of the time (docs/relief-skeleton/performance.md): height 2.0 s, land mask 1.0–1.35 s, tectonics 0.9 s, climate 0.6 s, flow 0.6 s, biome map 0.5 s, relief 0.37 s, intra-plate 0.3 s.
- Tiles have a median budget per kind, checked by `tests/e2e/terrain3d.spec.ts`: 300 ms for relief and DEM tiles, 120 ms for vector tiles (about 210 ms and 70 ms measured today).

## Goals / Non-Goals

**Goals:**

- One field interface that every stage walks, measures and samples through, with two implementations: today's lon/lat raster, bit for bit, and the cube-sphere.
- Bounded worlds unchanged: every stage hash identical, checked by `npm run hashes`.
- A working app after every phase, with the cube-sphere behind a switch until every stage is ported.
- A planet that is no slower than today's 7.7 s inline, and tiles within their budgets (300 ms relief and DEM, 120 ms vector).

**Non-Goals:**

- Meeting the 5 s planet budget. That is the performance change that follows.
- A spherical grid for bounded worlds. A custom footprint up to 359 × 170° keeps the lon/lat raster and its distortion.
- An exact spherical port of every kernel. Where a kernel only needs local neighbourhoods, it runs per face on padded faces (§3). Where it needs global latitude rows (climate), it keeps a lon/lat raster (§7).

## Decisions

### 1. The grid: an equiangular cube-sphere

Four grids were compared on what the stages need. The figures are for the default planet, at a nominal 0.234° cell.

| Criterion                     | Lon/lat today                         | Equiangular cube-sphere                                            | HEALPix                                  | Icosahedral hex         | Fibonacci + spherical Voronoi |
| ----------------------------- | ------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------- | ----------------------- | ----------------------------- |
| Area, largest / smallest cell | 11.5 (to 85°)                         | 1.41                                                               | 1.00                                     | about 1.2               | about 1.0                     |
| Neighbours                    | 8, wrap in x, none past the edge rows | 8 everywhere; 7 for the 24 cells at the 8 cube corners             | 8; 7 at 8 points per base pixel boundary | 6; 5 at 12 pentagons    | 5 to 7, irregular             |
| D8-like flow and blurs        | as today                              | D8 per face; edges line up cell for cell; separable blurs per face | diamond cells; no row structure          | D6; graph blurs only    | graph only                    |
| Point → cell                  | 2 divisions                           | pick face from the largest axis, 2 `atan`                          | closed form, fiddly at polar caps        | face, then hex rounding | spatial index search          |
| Raster for MapLibre tiles     | direct                                | bilinear within a face, with a halo                                | awkward: no 2D layout                    | triangle interpolation  | nearest site, or a mesh       |
| Reuse of existing row kernels | —                                     | yes, per face with a halo                                          | little                                   | none                    | none                          |
| Cells at default resolution   | 1,113,600                             | 884,736 (N = 384)                                                  | 786,432 (N_side = 256)                   | about 885 k             | any                           |
| Memory per Float32 field      | 4.45 MB                               | 3.54 MB                                                            | 3.15 MB                                  | 3.54 MB                 | —                             |

**Chosen: the equiangular gnomonic cube-sphere**, the same projection as S2's "tan" mapping.

- A cell `(face f, row j, col i)` with `α = −π/4 + (i + ½)·(π/2)/N` (and β from j) has the direction `normalize(n_f + tan α · u_f + tan β · v_f)`.
- Cells are 18–26 km across. Their area is 0.707 to 1.0 of a face-centre cell, and the 24 corner cells are rhombi with 60° and 120° angles.
- Along each edge between two faces, both faces split the great circle the same way, so across an edge the orthogonal neighbours match one for one. Only the diagonal neighbours at the 8 corners are missing.
- Its decisive advantages:
  - every face is an N × N raster, so the existing row-based kernels (blur, chamfer, marching squares, the row pool) run per face almost unchanged;
  - the lookup from a point to a cell is two `atan` calls.
- **N = resolution / 4**, so 384 at the default. Then 90°/N = 0.234° is today's cell, and `usableOctaves`, the level of detail and the skeleton spacing keep their meaning.

**Alternatives:**

- _HEALPix._ It is exactly equal-area, but its pixels are diamonds whose shape changes with latitude. Neighbour finding and bilinear interpolation need ring or nested index arithmetic. No existing kernel carries over.
- _Icosahedral hex._ It is the most regular, but D6 flow, hex blurs, hex marching and hex tiles mean rewriting every kernel.
- _Fibonacci points with a spherical Voronoi._ Its cells are nearly equal-area, but it has no raster structure, and every lookup needs a spatial index. Too slow for tiles.
- _Equal-area cube mappings_ (the COBE quadrilateralised cube, Rančić's): they bring the area ratio to about 1, at the cost of skewed cells along the diagonals and a costly inverse. A ratio of 1.41 is good enough, because flow and accumulation are weighted by each cell's true area (§5).

### 2. Two field kinds behind one interface

- A `FieldGrid` interface lives in `fields/grid.ts`, with two classes:
  - `LonLatGrid {extent, width, height, wrapX}`;
  - `CubeSphereGrid {faceSize}`.
- The interface provides:
  - `cellCount`;
  - `rows` and `cols`, the storage layout;
  - `centre(i)`, as lon/lat and as a unit vector;
  - `area(i)`, in km²;
  - `neighbours(i, out)`, with the D8 code order kept for the lon/lat grid;
  - `step(i, k)`, in km on the ground;
  - `locate(lon, lat)`, returning a cell and bilinear weights;
  - `latitude(i)`.
- `ScalarField` gains a `grid`, and its `width` and `height` become the storage layout:
  - for the cube-sphere, faces are stacked vertically: `width = N` and `height = 6N`, with cell `i = (f·N + j)·N + i_col`;
  - `bandsFor(rows)` in `parallel/rows.ts`, `digest.ts` and `fieldImage` then keep working on the flat array;
  - row bands are cut at face boundaries, so a band never straddles two faces.
- `sample(x, y)` and `sampleNormalized` dispatch through `grid.locate`. The lon/lat `sample` gains wrapping in longitude on a planet, because today it clamps at the antimeridian.
- `extent` stays on the field for the lon/lat grid. A cube-sphere field's extent is the planet's.
- **Ids keep their format.** River nodes stay `rv_r<row>c<col>` and lakes `lk_r<row>c<col>`, with `row` running over the stacked faces (0 to 6N − 1). The world-model rule "river nodes from their grid cell" holds unchanged.
- _Alternative: a separate `CubeField` class._ It was rejected: every consumer would branch on the type, and `FieldStore`, the serializer and digests would need two code paths. One class whose geometry lives in its grid keeps them uniform.
- **Bounded worlds keep the lon/lat raster.** They lie within ±85°, where the distortion is a known and accepted property of a regional map. Changing them would change every region's output for no gain the user asked for.

### 3. Padded faces for neighbourhood kernels

- `cubeSphere.ts` provides `padFace(field, f, h)`. It returns an (N + 2h)² array for face f, whose halo cells are the face's own gnomonic plane extended past ±π/4.
- Each halo cell's direction is located on the sphere and read bilinearly from the face that holds it. This is valid for any h < N/2, and it handles the corners: a halo cell beyond a corner simply lands in the third face.
- Blurs (`gaussianBlur`, `boxBlur`), chamfer sweeps, gradients (the skeleton's `strikeField`, hillshading) and bicubic reads run on padded faces with today's row code. Only the interior is written back.
- Step lengths in a padded face come from a table of N per-column `tan α` values, the same for every face. Ground distances follow from the face geometry, without trigonometry per cell.
- **D8 flow uses exact neighbours, not padded faces.** A neighbour table of 8 × Int32 per cell (28 MB at N = 384), or computed on the fly, maps each D8 step to the cell across an edge. At a corner the missing diagonal is −1.
- _Alternative: a neighbour graph (CSR) for every kernel._ It is general, but blurs and chamfers would lose their separable row form and be 3–5 times slower. That is kept only for flow, where exactness matters.
- **Chamfer across faces.** A two-pass sweep per padded face is repeated until no distance changes, at most 3 rounds, because distances can enter a face from any side. Each round reads the neighbours' current values into the halo.

### 4. The regions: a spherical Voronoi from `d3-delaunay`

- `geometry/sphericalVoronoi.ts` builds the spherical Delaunay triangulation without a new dependency:
  - rotate the sites so one site is at the south pole;
  - project the others stereographically from it;
  - triangulate them with `d3-delaunay`;
  - add the triangles that join the convex hull to the removed site.
- This is the 3D convex hull of the sites, in O(n log n): about 10–20 ms for 4,000 sites. Cell vertices are the triangles' circumcentres on the sphere.
- **Borders are curved in a local plane.** `curveBorders` and `wiggle` work in a plane. Each border is projected gnomonically about its midpoint, which keeps great circles straight, curved there with the same keyed noise, and mapped back. A border stays a function of its two regions alone.
- **Lloyd relaxation** moves each site to its cell's centroid on the sphere: the normalised area-weighted mean of the triangle centroids.
- **Storage stays in lon/lat.** A ring that crosses the antimeridian keeps continuous longitudes, as today. A ring containing a pole runs once round it and closes along latitude ±90, which MapLibre clips at 85.05°.
  - `area`, the planar area in square degrees, is reported for that stored ring as before;
  - `surfaceArea` is computed on the sphere and is the value to use.
- **Rasterising regions** onto the cube-sphere (`regionRaster.ts`) projects each ring gnomonically onto each face it touches. The scanline runs in that plane, and the crossings become columns through `atan`. `warpedSourceRows` offsets cells by noise in km along the local east and north directions, not in degrees.
- _Alternative: keep the Mercator plane and add polar patches._ The borders would still sit off the bisector, and the poles would need special cases.
- _Alternative: the `d3-geo-voronoi` package._ It does the same stereographic construction, but it brings a new dependency and GeoJSON output that we would convert back.

### 5. Flow and rivers

- `computeFlow` takes the grid instead of `RoutingGrid {width, height, wrapX, cellWidth}`:
  - `steepestDescent`, `followRoute` and `priorityFlood` walk `neighbours(i)`;
  - `stepLength` becomes `grid.step(i, k)`;
  - on a planet, `priorityFlood` seeds only sea cells, or the lowest cell when there is no sea, and no longer seeds the top and bottom rows.
- Accumulation stays a cell count, as the hydrology spec says. "Min catchment" keeps its conversion from square degrees to cells by the mean cell area. On the cube-sphere the cells vary by 1.41 times at most rather than 11.5, so the conversion is more faithful than today.
- Burning valleys (`skeleton/burn.ts`) rasterises each valley onto the grid by stepping along it in steps of half a cell on the sphere and locating each step, instead of a lon/lat supercover line.
- `rivers.ts` builds reach lines from cell centres in lon/lat. `unwrapPath` already handles the antimeridian. A reach passing within one cell of a pole is split there and joined through a point on the pole, so its longitude jumps only at the pole itself.

### 6. Noise, land mask, tectonics, skeleton and height

- **Noise.** The cube-sphere gives each cell's unit vector directly. `SurfaceNoise` gains `rawAt(vx, vy, vz, f)` and `fbmAt`, which skip `project(lon, lat)` and its four trigonometric calls per sample. The values are the same as `fbm(lon, lat)` at that point.
- **Land mask and tectonics** port onto padded faces (§3). `edgeRegions` and "closed edges" stay bounded-only.
- **Skeleton points** use a lattice per face on a planet. A level-L lattice has `2^L` cells per side per face, stacked like the fields, so ids keep the `sk_v<level>_<i>_<j>` form with j running over the stacked faces. Spacing is on the ground, set by the face geometry, and does not shrink towards the poles.
- **The skeleton domain and fields** (`domain.ts`, `fields.ts`) read the grid through `locate`. `strikeField` takes its gradient on padded faces and turns it to local east and north.
- **The skeleton's evaluator** (`evaluate.ts`) keeps E(lon, lat). On a planet, its bucket index and its curve distances use unit vectors and chord lengths instead of degrees scaled by cos(latitude), which go singular at the pole.
- **Height.** `computeHeight` iterates cells of either grid. It takes the cell's direction for noise and its lon/lat for the skeleton.

### 7. Climate keeps a lon/lat kernel

- `climateAir` carries moisture along latitude rows with the zonal winds, and `blurRows` mixes across rows. On a cube face, rows are not parallels.
- On a planet, the climate step builds an auxiliary lon/lat raster covering ±90° at 4N × 2N, 1536 × 768:
  - it resamples height and land onto it;
  - it runs today's kernel, with row latitudes reaching ±89.9°;
  - it reads the results back onto the cube-sphere bilinearly, through `adapters.ts`.
- Rows within 2° of a pole have their along-row advection replaced by the mean over the whole row. At that point a row's 1536 cells span a few kilometres, and the walk would amount to averaging anyway.
- Cost: two resamplings of about 1.1 M samples, about 0.1 s.
- _Alternative: semi-Lagrangian advection along wind directions on the cube._ It is truer, but it is a new climate model whose rain shadows would have to be recalibrated. That is left for a later change.

### 8. Vector tracing: marching triangles over the cell centres

- `vector/meshContour.ts` builds one triangle mesh with the cell centres as vertices:
  - two triangles per quad inside each face;
  - the quads straddling each face edge, which match cell for cell;
  - one triangle at each of the 8 corners, where three corner cells meet.
- Marching triangles on it gives contour chains with no seam anywhere. Each crossing is placed by linear interpolation along a triangle edge, on the great circle, then converted to lon/lat.
- Rings are assembled on the sphere:
  - a ring's containment is tested on the sphere, replacing `ringIndex` by latitude band;
  - a ring circling a pole is closed along latitude ±90 (vector-map spec);
  - a "Land and water tile the world" check sums surface areas.
- The coastline, relief bands, biome shapes and `rendering/contours.ts` call it on a planet, and `traceLattice` on a bounded world.
- _Alternative: resample the planet to a lon/lat raster and trace as today._ It is cheap, but the coast would no longer agree cell for cell with the land, and the poles would stay unmapped.
- _Alternative: marching squares per face with seam stitching._ The 8 corners need special cases anyway, and the mesh handles them uniformly.

### 9. Detail, tiles and the view

- **Detail.** `DetailField` gains the grid. On a cube-sphere, `sampleBSplines` and `sampleBicubic` read a 4 × 4 stencil in the face's own (α, β) plane:
  - inside a face, from the face;
  - within two cells of an edge, from a padded copy of each face with a halo of 2 cells, built once per snapshot: 6 × 388² floats per field, 3.6 MB.
  - The same stencil code then serves both cases.
- **Level of detail** uses the nominal cell size, 90°/N.
- **Tiles.** Each lattice point of a tile is located once, giving a face, α and β, and the result is shared by height, potential and summer reads.
  - To keep the cost down, the location is computed exactly on a 17 × 17 sub-lattice per tile and interpolated between.
  - It is exact again near face edges, where the face changes.
- **Far zoom.** `fieldImage.ts` samples each Mercator pixel through `field.sample(lon, lat)` instead of indexing rows.
- **The polar caps on the globe.** A MapLibre custom layer, `rendering/polarCaps.ts`, is active only in globe projection:
  - it draws two spherical caps from 85.05° to 90° as a mesh of about 2,000 triangles each;
  - it is textured from an azimuthal raster rendered from the fields with the same ramp and hillshade as `fieldImage`, and the same raster also covers the overlays;
  - on the flat map nothing changes, and the Mercator view stops at 85.05°.
- _Fallback, if the custom layer cannot be placed under the globe's tiles:_ caps in the flat mean colour of the ring at 85°.

### 10. The planet-grid switch and adapters

- `fields/grid.ts` exports `setPlanetGrid('lonlat' | 'cube')`, following the pattern of `setRowPoolFactory`:
  - the bench and hashes scripts take `--grid cube`;
  - the editor takes `?grid=cube`;
  - the default stays `lonlat` until phase 9, then flips, and the switch is removed in phase 10.
- With the switch on, a stage that has been ported produces cube-sphere fields. A stage not yet ported gets its inputs converted by `adapters.ts`:
  - `toLonLat(field, extent, w, h)` and `toCube(field, N)`, bilinear for continuous fields and nearest for categories (biome, region index);
  - so every phase runs end to end, with some loss at the poles and seams until its stages are ported.
- With the switch off, nothing changes: `npm run hashes` matches for all three presets.
- _Alternative: a long-lived branch._ It was rejected: the work spans many weeks, and a branch would drift from `main` and the parallel changes.

### 11. Saved planets

- A saved field without `grid` is a lon/lat raster. The `grid` of a cube-sphere field goes in its chunk's `info`, beside `width`, `height` and `extent`. The format stays at version 2, and the version 1 JSON codec takes the same optional key.
- A planet whose extent stops short of ±90 was saved before this change. The extent tells, not the fields, because a recipe has none.
- On load, `migrateLoaded` in `migrate.ts`, which every format goes through:
  - sets the control points' "Latitude limit" to the latitude the extent stopped at, 85;
  - sets the extent to ±90;
  - keeps the metadata, the parameters, the edit log and the `controlPoints` artifact as saved, so control points keep their positions and ids;
  - marks every artifact from `regions` onwards as missing, so the pipeline regenerates them on the cube-sphere. In a recipe everything is missing already, and the control points come out the same because the limit is a parameter.
- **"Latitude limit"** (`controlPoints.maxLatitude`, default 90) bounds the points of a planet, less the border margin wherever it or the extent stops short of the poles. At 85 the bounds are those of today's extent, so both samplers draw the same points. Without it, an upgraded planet saved as a recipe would come back with its points redrawn over the whole sphere, and its edits on the wrong ones. It follows `sampler`, which keeps older worlds on dart throwing in the same way.
- A recipe saved before this change reports every stage from the regions onwards as different, which is true. The upgrade notice says why.
- After the regeneration, the world counts the edits that `applyEditToWorld` could not apply, and the editor shows one notice: "N edits no longer apply to this planet".
- What changes for a saved planet:

  | Kept                                                               | Changes                                                                        |
  | ------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
  | seed, parameters, edit log                                         | extent ±85 → ±90                                                               |
  | control point positions and ids (`cp_g`, `cp_m`)                   | region borders, on the true bisector; regions next to the poles grow over them |
  | region ids (`rg_*`), plate ids, plate motion edits, land overrides | coast, elevation, flow and climate in detail; new land or sea at the poles     |
  | hand-added and moved hotspots                                      | generated hotspots, redrawn over the whole sphere                              |
  |                                                                    | river node, lake and skeleton anchor ids, so those edits are dropped           |

- Control points redrawn later on a saved planet, for example after their count changes, stay within ±85 until "Latitude limit" is raised to 90.
- _Alternative: keep only the saved control points artifact, with no parameter._ It holds for a whole file, but a recipe has no artifacts.
- _Alternative: refuse old planets._ That would break the spec rule that older worlds load.
- _Alternative: keep old planets on lon/lat forever._ That would keep two planet pipelines.

### 12. Expected cost

- **Planet, inline.**
  - Per-cell work scales with the cell count, 0.79 times, which saves about 1.0–1.3 s of the per-cell stages.
  - Noise per cell loses `project`'s trigonometry, worth a few percent of noise time.
  - Additions:
    - halos and the repeated chamfer rounds, +0.2–0.4 s across tectonics, intra-plate, land mask and skeleton;
    - the neighbour lookups in flow, +0.05 s;
    - the climate's two resamplings, +0.1 s;
    - the spherical Delaunay, about +0.02 s;
    - marching triangles, about +0.1 s against marching squares, for 1.5 times more crossings.
  - **Estimate: 6.6–7.4 s against today's 7.7 s inline.** Neutral to slightly faster, still over 5 s. Task 10.3 checks that the planet is no slower than 7.7 s × 1.05.
- **Tiles.** Locating a lattice point costs about 100 ns exactly, or about 10 ns interpolated. That is about 1 ms per 256² tile, against medians of about 210 ms (relief) and 70 ms (vector), and the stencil reads are unchanged within a face. Task 9.4 re-runs the e2e tile budget.
- **Memory.**
  - A planet's fields shrink from 4.45 to 3.54 MB each in memory, and in its file in about the same proportion.
  - The face tables are small: N values of `tan α` and an N² area table of 0.6 MB.
  - The flow neighbour table (28 MB) exists only while flow runs. It can be replaced by on-the-fly lookup if memory matters.

## Risks / Trade-offs

- [The custom polar-cap layer may not compose with MapLibre's globe, terrain and fog] → A spike in phase 0 (task 1.3) before any port. The fallback is flat-coloured caps (§9).
- [Corner cells (24 of 884,736) are 60° rhombi with 7 neighbours, so flow or blur artefacts could gather at the 8 corners] → Tests at a corner: drainage, blur symmetry and no seam in the detail. The corners are placed where the seed's rotation of the cube puts them. Whether to rotate the cube per seed is an open question.
- [The interpolated halo (§3) makes blurs and chamfers not exactly symmetric across edges] → Errors stay below one cell of distance. The spec scenarios bound the seams as "no larger than within a face".
- [The skeleton evaluator (2,624 lines) carries cos(latitude) assumptions in many places] → Its unit-vector port is its own phase (5) with its own tests. Bounded worlds keep the degree path, guarded by the hashes.
- [The climate's auxiliary raster keeps a lon/lat kernel on a planet] → Accepted for this change and named in the README.
- [Old planets lose river, lake and skeleton edits] → Reported on load. The number is visible, and the edit log keeps them, so nothing is silently rewritten.
- [The switch doubles the configurations to test during the migration] → CI runs `npm test` once with the switch on from phase 2, and the hashes with it off.
- [A build from before phase 1 would read a cube-sphere field as a 384 × 2304 lon/lat raster, because the sizes still match] → No saved world carries `grid: cube` until phase 9, long after phase 1 ships the explicit error. The serializer also checks that a planet's field size matches its grid.
- [Time: per-cell gains could be eaten by halo overhead] → Phase 9 measures before flipping the default. A planet slower than 7.7 s × 1.05 blocks the flip.

## Migration Plan

The phases follow tasks.md. Each phase keeps the app working with the switch off, and with it on as far as it goes.

0. **Baseline.** Screenshots, hashes, the bench, and the MapLibre polar-cap spike.
1. **The field container.** `FieldGrid`, `LonLatGrid`, `ScalarField.grid`, the serializer's `grid` field, and every kernel moved onto the interface with the lon/lat grid. All hashes stay identical.
2. **The cube-sphere.** `CubeSphereGrid`, padded faces, the neighbour table, the adapters, `fieldImage` through `sample`, and the switch, with the GLOBE extent at ±90 when it is on.
3. **Noise, control points and the land mask.**
4. **The Voronoi diagram.** Spherical regions and region rasterising.
5. **Tectonics, intra-plate relief, hotspots, the skeleton and height.**
6. **Flow, water and rivers.**
7. **Climate, biomes and the biome map.**
8. **Vector tracing, detail and tiles,** with the polar caps on the globe.
9. **Flip the default.** The saved-planet upgrade, the benchmark, the tile budgets and after-screenshots.
10. **Remove the switch and the adapters' migration uses,** and update the README.

**Rollback.** Until phase 9, set the default back, or switch it off. After phase 9, revert the flip commit: the lon/lat path is still present until phase 10. Saved worlds from phase 9 onwards carry `grid: cube` fields, which an older build rejects with the explicit "unsupported field grid" error added in phase 1.

## Open Questions

- Should the cube's orientation be rotated per seed, so the 8 corners and 12 edges never fall in the same places on every planet? Fixed is simpler and keeps the poles at face centres. This can be decided in phase 2 without changing the plan.
- Should the planet's resolution parameter stay "cells along the longer axis", 4N, or become the face size N in the UI? The spec fixes N = resolution / 4, and the label can change later.
- Picking above 85.05° on the globe: MapLibre's `unproject` on the cap may return clamped latitudes. Inspection there can come with a later change.
