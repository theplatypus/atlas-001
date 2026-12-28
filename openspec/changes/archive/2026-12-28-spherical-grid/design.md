# Design

## Context

See proposal.md for the motivation. This change starts from `main` with `spherical-regions` and `planet-grid-interface` in it:

- **The grid.** Every field carries a `FieldGrid`, with one implementation, `LonLatGrid`. Neighbours are a constant offset except along a panel's edges, row kernels run over panels, and grids cross threads and files as a plain `GridSpec`.
- **The planet.** `GLOBE_EXTENT` is ±180 × ±85, at most 1536 cells across: 1536 × 725 = 1,113,600 cells. `spansGlobe(extent)` is the only test for a planet.
- **The regions.** `geometry/sphericalVoronoi.ts` gives a planet's Delaunay triangulation, its cells cut at the extent's latitudes, and a nearest-site walk.
- **Already spherical:** surface noise (3D noise on a sphere), plate motion about Euler poles, `arcDistance`, `surfaceArea`, and insolation by latitude.

**What still depends on parallels and degrees:**

- _Stage order against kernels._ The stages run control points, regions, land mask, plates, tectonics, hotspots, intra-plate, skeleton, height, coastline, relief, flow, climate, water, rivers, biomes, biome map. But early stages use the kernels of later ones:
  - the skeleton runs the climate kernel, on a grid four times coarser (`preclimate.ts`), before any valley is cut;
  - the height runs the flood, the steepest descent and the valley-following of the flow stage to lay sediment (`deposition.ts`);
  - the water stage splits discharge with the flow stage's splitter (`mfd.ts`).
- _Climate._ `climateAir` walks each parallel along the zonal wind, and `blurRows` mixes across them.
- _The skeleton._ `points.ts` is a lattice in degrees scaled by cos(latitude), with ids `sk_v<level>_<i>_<j>`. `graph.ts` triangulates the points in plain lon/lat, copying a 12° band across the antimeridian. `evaluate.ts` (3,238 lines) indexes curves in buckets of degrees scaled by cos(latitude).
- _Rivers._ `joinStems.ts`, `segmentGrid.ts`, `splitStems.ts` and `deltaBranch.ts` measure in the lon/lat plane, so a "cell" is shorter east to west away from the equator. `SegmentGrid.near` already hands each segment over in the caller's own frame, today by a turn of 360°.
- _Close zoom._ `detail/rivers.ts`, `lakes.ts` and `valleys.ts` measure in that plane too.
- _Volcanoes._ `Lattice.splat` draws each over a rectangle of rows and columns.

**The view.** MapLibre 6.17 draws the flat map and the globe from Web Mercator tiles, which stop at ±85.0511°. On the globe it stretches the last row of the tiles to the pole. Seen from above the north pole, today's planet shows streaks of its last row, inside a circle where sea ice, rivers and contours stop. A layer for the cap therefore has to cover something, not fill a hole.

**Budgets.** `docs/physical-processes/bench-final.txt` gives a planet 8.8 s on one thread, against a budget of 5 s: height 2.2 s, land mask 1.2, rivers 1.0, climate 0.9, skeleton 0.8, flow 0.5, biome map 0.4, tectonics 0.4, water 0.3, relief 0.3. Tiles have medians of 300 ms for relief and elevation and 120 ms for vectors, checked by `terrain3d.spec.ts`.

## Goals / Non-Goals

**Goals:**

- A second `FieldGrid`, the cube-sphere, on which a whole planet generates, poles included.
- Bounded worlds unchanged: every stage's hash identical.
- A working app after every phase, with the cube-sphere behind a switch until every stage has moved.
- A planet no slower than it is when this change starts, and tiles within their budgets.

**Non-Goals:**

- Meeting the 5 s planet budget.
- A spherical grid for bounded worlds. A custom footprint up to 359 × 170° keeps its raster and its distortion.
- An exact spherical version of every kernel. One that needs only its surroundings runs per face on padded faces (§2). The climate, which needs parallels, keeps a raster of its own (§4).

## Decisions

### 1. The grid: an equiangular cube-sphere

Figures for the default planet, at a nominal cell of 0.234°:

| Criterion                | Lon/lat, ±85°     | Lon/lat, ±90°, joined over the poles | Equiangular cube-sphere               | HEALPix           | Icosahedral hexagons |
| ------------------------ | ----------------- | ------------------------------------ | ------------------------------------- | ----------------- | -------------------- |
| Largest / smallest cell  | 11.5              | about 490                            | 1.41                                  | 1.00              | about 1.2            |
| Cells                    | 1,113,600         | 1,179,648                            | 884,736                               | 786,432           | about 885,000        |
| Neighbours               | 8, none past ±85° | 8                                    | 8, or 7 for 24 cells at the 8 corners | 8, or 7 at a few  | 6, or 5 at 12 cells  |
| Existing row kernels     | as they are       | as they are, but for the pole rows   | per face, with a margin               | few               | none                 |
| From a place to its cell | 2 divisions       | 2 divisions                          | largest axis, then 2 `atan`           | fiddly near poles | face, then rounding  |

**Chosen: the equiangular cube-sphere.**

- The cell at face f, row j, column i has the direction `normalize(n + tan α · u + tan β · v)`, with α and β evenly spaced from −π/4 to π/4.
- Cells are 18 to 26 km across.
- Along an edge, both faces divide the great circle alike, so cells match one for one. Only the diagonal neighbour is missing at each corner.
- Every face is a raster, so blurs, distance sweeps and the row pool carry over.
- N is a quarter of the resolution. 90°/N is then today's cell at the equator, so noise octaves, level of detail and skeleton spacing keep their meaning. The resolution setting stays "cells round the planet".
- The poles sit at the centres of two faces, the same for every seed. The corners are then at 35° of latitude, always in the same places.
- _Alternative: today's grid stretched to ±90° and joined over the pole._ It is much the least work, and it closes the caps and the false border. But cells near a pole shrink to about 50 m wide, blurs in cells stay squeezed, steepest descent is distorted there, and there are 6% more cells. The unevenness starts well below the poles, so it would remain.
- _Alternative: HEALPix._ Equal areas, but diamond cells with no rows, so no kernel carries over.
- _Alternative: hexagons._ The most even, but every kernel would be rewritten.

### 2. Faces, margins and edges

- **Storage.** Faces are stacked: `columns = N`, `rows = 6N`. The row pool, digests and files then work on the flat array as they are. Ids keep their form, `rv_r<row>c<col>` with rows running over the stack.
- **Neighbours.** A table holds the eight neighbours of the cells along the edges only: 24 × (N − 1), or 9,192 cells. The others use constant offsets, as on the raster. The missing diagonal is −1.
- **Steps and areas** come from one N × N table per direction, the same for every face.
- **Panels.** `CubeSphereGrid.panels(h)` gives six padded faces of (N + 2h)² cells, whose margin continues the face's own plane. A margin cell is read bilinearly from the face it falls on, corners included. Blurs, distance sweeps, gradients and smooth interpolation run on these, and only the inside is written back.
- A panel's cell width varies along a row as well as between rows. Blurs therefore take their width in degrees on the ground and pick σ per row and column from the step tables, to the nearest tenth of a cell.
- **Distance sweeps** repeat over the six faces until nothing changes, at most three times, because a distance can enter a face from any side.
- **Bands** for the row pool are cut at faces, so none straddles two.
- _Alternative: exact neighbours for blurs too, as a graph._ They would lose their row form, and take three to five times longer.

### 3. Shared kernels move before the stages that use them

Stages cannot simply move in the order they run, because early ones use later ones' kernels (Context). So:

1. the grid, its margins, the adapters and the switch;
2. **the shared kernels, each with its own tests on a synthetic planet:** blurs and sweeps, the region raster, routing (flood, descent, valley-following, accumulation and splitting), and the climate on its raster;
3. the stages, in the order they run;
4. detail, tiles and the poles on the globe.

- **The switch.** `setPlanetGrid('lonlat' | 'cube')`, set by `--grid cube` in the scripts and `?grid=cube` in the editor. The default is `lonlat` until the last stage has moved.
- **Adapters.** With the switch on, a stage that has not moved yet is given its fields converted to a raster, and its results are converted back: bilinear for quantities, nearest for categories. Every phase runs end to end, with some loss at the poles until the last one.
- With the switch off, the hashes of all three presets match throughout.
- _Alternative: a long-lived branch._ It would drift from `main`, as this plan itself did in a week.

### 4. The climate runs on a raster of its own

- `climateOnSphere(grid, ground, land, params)` serves both callers: the climate stage at N, and the skeleton's preliminary climate at N/4.
  - It converts the ground and the land to a raster of 4N × 2N over ±90°.
  - It runs the kernel, whose second lap round a planet starts from the first one's end: with the highest ground crossed and the distance from the sea, and not only the moisture. Without them, land across the antimeridian had a seam there, as it does on today's planets.
  - It converts the results back.
- The preliminary climate's ground is averaged over blocks of 4 × 4 cells, which are exact within a face, as today. Its runoff is a field on the cube-sphere of N/4.
- Within 2° of a pole, the walk along a parallel becomes the mean of the row. A row there is under 1,400 km round, and the wind has no meaningful east. So does a row that never leaves land: the wind has no coast to start from there.
- However far it has blown along a parallel, the air counts as no further from the sea than that circle is wide. Near a pole the circles are small, and a lap round one would otherwise make its middle as continental as Siberia, with summers warm enough for trees.
- Region means are taken on the cube-sphere, not on the raster, weighted by area.
- Cost: this raster has 6% more cells than today's, and the two conversions add about 0.1 s.
- _Alternative: carry moisture along wind paths on the faces._ It is truer, but it is a new climate model, whose rain shadows and water budget would need calibrating again.

### 5. Routing, water and sediment

- **Flow.** The flood starts from sea cells only, or from the lowest cell on a planet with no sea. "Drain at border" has no effect on a planet.
- **Diffuse flow.** Slopes use each cell's steps on the ground. The contour lengths water crosses are worked out from the cell's own widths, as today per row. At a corner the missing neighbour takes no share.
- **Areas in square degrees** ("Channel area", "min catchment", "delta catchment") are converted by the sphere's area, 41,253 square degrees, over the number of cells. Today the extent's flat area is used, which is right only at the equator. A stream then needs the same ground everywhere.
- **Sediment** needs cell areas, which the grid gives. The reach of a delta lobe, now counted in columns and rows, is measured on the ground, and its cells are found by stepping outwards through neighbours.
- **Valleys burned into the routing** are rasterised by stepping along each in half cells and locating each step.

### 6. Land, tectonics and islands

- Noise takes a cell's direction directly (`fbmAt(v)`), with the same values as at its longitude and latitude, and no trigonometry per sample.
- The coast's warp offsets places along the ground by a smooth 3D noise vector, laid flat on the ground there, not by degrees. An offset of so many kilometres east and north would tear at the poles, where east turns about.
- `continentalIslands.ts`, `cutChannels`, `keepIslands` and `halfLandRows` step through neighbours. The strait's distance comes from the sweep of §2.
- A volcano is drawn by spreading from the cell at its centre through neighbours, out to its cut-off, instead of over a rectangle.
- "Closed edges" and "Keep land off edges" stay for bounded worlds only.
- Region polygons are rasterised per face in the face's gnomonic plane, where great circles are straight.

### 7. The skeleton

- **Points** lie on one lattice per face, stacked like the fields. Ids keep the form `sk_v<level>_<i>_<j>`. Spacing is on the ground.
- **The graph** uses `sphericalDelaunay`, so the 12° band copied across the antimeridian goes.
- **The evaluator** keeps `E(lon, lat)`. On a planet its buckets are cells of a coarse cube-sphere, and its curves are followed as places in space, not in the local plane about each query first planned here. A straight line between two places is as good as the way over the ground at a valley's length, costs no trigonometry, and never needs an east or a north, so nothing changes at the poles. The path in degrees stays for bounded worlds, where the hashes guard it.
- The ice balance and rain-driven erosion read the preliminary climate of §4.

### 8. Rivers and close-zoom water measure on the ground

- `SegmentGrid` buckets segments by cells of a coarse cube-sphere on a planet, and measures in space, in degrees on the ground. Joining, splitting and delta branches read their distances from it, which become true.
- Places on a line are kept as a share along a stored segment, which does not depend on the plane.
- A line passing within a cell of a pole gets a point at the pole, on the longitudes of both sides, so its longitude jumps only there.
- `detail/rivers.ts`, `lakes.ts` and `valleys.ts` measure in space too. No tile reaches above 85.05°, so close zoom needs only to be continuous up to there and finite beyond.

### 9. Shapes are traced over a mesh of cell centres

- `vector/meshContour.ts` uses cell centres as the corners of one mesh: two triangles per square of four cells, squares across each face's edge, and one triangle at each corner. Tracing it leaves no seam.
- Rings are nested on the sphere. One that circles a pole is closed along ±90°.
- Coast, relief bands, biomes and contours use it on a planet, and `traceLattice` on a bounded world.
- Triangles give about 1.5 times more points than squares. The existing simplification follows.
- _Alternative: convert to a raster and trace as today._ The coast would no longer agree cell for cell with the land.

### 10. Detail, tiles and the poles on the globe

- **Detail** reads its 4 × 4 neighbourhood in the face's plane, from faces padded by two cells, built once per snapshot. Within half a cell of a face's side, what the two faces give is blended, so the ground is continuous across it.
- **Tiles** locate every lattice point exactly, once, and share the location between all reads. The 17 × 17 sub-lattice first planned was not needed: a tile stays within its budget without it.
- **Far-zoom images** read each pixel through the field's grid.
- **The poles.** A custom layer draws two caps from 85.05° to 90°, on the globe only:
  - their picture is an azimuthal image, made from the map's own layers, in their order and with the paint MapLibre works out for each, so that the caps follow every view and setting. Its ground is drawn by the tile worker, to the third level of detail, so it is softer than the map very close up;
  - the shapes given to the map's tiles end at 85.05°, areas and lines alike, on the lines the caps draw (`cutAtRims`). MapLibre brings places past its limit down onto it, which bent lines that cross it and, where a continent reaches over it, painted the sea over the land;
  - it laps 4 pixels over the map, since MapLibre flattens lines past its limit onto the limit, which left a thin ring there;
  - it covers the streaks MapLibre draws there, and follows the ground's height when 3D relief is on, with the relief's light;
  - labels and circles are not drawn on it, and stop at 85.05°.
- That such a layer can sit over the stretched tiles, with 3D relief and fog, was tried first (task 1.2), before any stage moved. It can.
- _Fallback:_ caps in the mean colour of the ring at 85°, which hide the streaks but show no land. The `map-view` requirement would then have to be reduced, so that is a decision to bring back, not to take silently.

### 11. Planets saved earlier

- A planet whose extent stops short of ±90° was saved before this change. The extent tells, not the fields, since a recipe has none.
- `migrateLoaded` first fills in older settings, as for any world, then:
  - sets "Latitude limit" to the latitude the extent stopped at;
  - sets the extent to ±90° and drops "Planet borders";
  - keeps the control points, the parameters and the edit log. Edits that put something beyond the old limit take the place they were held at;
  - marks the edits that name a river node, a skeleton anchor or a valley as lost (`lost` in the log). These names are cells of the old grid, and the same name could be another place on the new one, which the edit would move;
  - marks everything from the regions onwards as missing.
- **"Latitude limit"** bounds a planet's control points, less the margin wherever it stops short of a pole. At 85 both samplers draw the points they drew before. Without it, a recipe would come back with every point moved and its edits on the wrong ones.
- What an upgraded planet keeps and loses:

  | Kept                                               | Changed                                                       |
  | -------------------------------------------------- | ------------------------------------------------------------- |
  | seed, parameters, edit log                         | extent, ±85° to ±90°                                          |
  | control points, and their ids                      | regions next to the poles, which grow over them               |
  | region and plate ids, plate motion, land overrides | coast, elevation, flow and climate, in detail                 |
  | hotspots added or moved by hand                    | generated hotspots, up to the same latitude limit             |
  |                                                    | river, lake and skeleton ids, so edits that name one are lost |

- This breaks the rule that a saved world regenerates as it was made. Keeping the rule would mean keeping today's planet pipeline for good, beside the new one.
- _Alternative: open old planets as they are, and upgrade them only when they regenerate._ A planet would then hold fields on two grids after its first edit.

### 12. Expected cost

Estimates for one thread, from today's 8.8 s:

- Work per cell falls by 21%, except in the climate: about 1.1 s less.
- Added: margins and repeated sweeps 0.2 to 0.4 s, climate conversions 0.1 to 0.2 s, local planes in the skeleton and rivers 0.1 to 0.3 s, tracing over the mesh 0.1 s.
- Together 8.1 to 8.7 s: neutral to slightly faster. Task 9.3 checks it against the baseline of task 1.1, and blocks the flip if a planet is more than 5% slower.
- Locating a tile's points adds about 1 ms to tiles that take 70 to 210 ms.

## Risks / Trade-offs

- [The layer for the poles may not work with MapLibre's globe] → Tried first (task 1.2), with a fallback that needs a decision (§10).
- [`main` moves under this change again, as it did twice] → The interface's guard test stops new grid-bound code. Every phase lands on `main` with the switch off, rather than waiting on a branch.
- [Its spec texts go stale and erase newer ones when archived] → Task 10.4 compares every MODIFIED requirement with the main specs just before archiving.
- [Artefacts gather at the 8 corners] → Tests there for drainage, blurs, contours and detail.
- [Margins are interpolated, so blurs differ slightly across an edge] → Below one cell. The scenarios allow a seam no larger than the differences within a face.
- [The evaluator's port is large] → Its arithmetic stays, and only the index and the mapping to a local plane change. It has a phase of its own.
- [Rain, rivers and lakes shift in amount as conversions become true to the ground] → Task 7.5 compares land share, rainfall, river count and lake area with the baseline, and explains any that moves by more than 15%.
- [Old planets lose some edits] → Counted, reported and kept in the log.
- [Two configurations to test while the switch exists] → The unit tests run twice, once with it on.

## Migration Plan

Each phase is merged to `main` when it is done, with the switch off, so nothing visible changes until phase 8.

0. Baseline, and the trial of the polar layer.
1. The cube-sphere, its margins, the adapters and the switch.
2. The shared kernels.
3. Control points, regions, land mask, plates, tectonics and intra-plate relief.
4. The skeleton, with its preliminary climate.
5. The height, with sediment and islands.
6. Flow, climate, water, rivers and biomes.
7. Traced shapes, detail, tiles and the poles.
8. The flip: saved planets, budgets and after-screenshots.
9. Removal of the switch, and the documentation.

**Going back.** Until phase 8, nothing to undo. Between 8 and 9, set the default back. After that, revert. Planets saved after the flip are refused by earlier builds with a clear error, from `planet-grid-interface` onwards.

## Open Questions

- Should the cube be turned differently for each seed, so that its corners are not always in the same places? Fixed is simpler, and puts the poles at the centres of faces. It can be added in phase 1 without changing the rest.
- Picking above 85.05° on the globe: MapLibre may return clamped latitudes there. Left for a later change.
