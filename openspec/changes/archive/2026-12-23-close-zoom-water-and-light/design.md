# Design

## Context

See proposal.md for the motivation. What the code does today, and the constraints it sets:

**Detail (`src/lib/world/detail`).**

- `createWorldDetail(snapshot)` answers `potential`, `isLand`, `elevation`, `warmestMonth`, `regionRing` and `regionAt` for a position and a level. Everything is a pure function of the `DetailSnapshot`, identical on the main thread and in the tile worker.
- The coast is a potential (the stored land potential, bicubic, plus coast noise octaves). Elevation is locked to it: `Math.max(value, 1)` on land, `Math.min(value, -1)` at sea.
- Plains valleys are carved by `createValleys` along the **stored** river polylines from `snapshot.rivers` (delta distributaries left out). The half-width is `cell · (0.06 + 0.05 · order)`, about 2.9 km for an order-1 stream at 26 km a cell. The floor keeps `VALLEY_FLOOR_RELIEF` (30%) of the fine relief, so on a flat-floored big river the lowest ground can lie anywhere on the floor.
- Inside the skeleton domain (`share` = 1) no plains valley is carved. The skeleton's own valleys shape the ground, and `rivers` already draws such reaches along the valley's inner channel (`RiverEdgeAttributes.valley`).
- `Valleys.within(bounds)` gathers the segments near a tile once, then measures **every** gathered segment for every sample (`among`). That is fine for a few stored segments, not for densely sampled detailed lines.
- `snapshot.lakes` holds, before this change, each lake's stored rings, level and bbox. Only `buildDemPixels` uses them (`flattenLakes`, an even-odd scanline fill).

**Tiles (`src/lib/rendering/tiles`).**

- `tile.worker.ts` builds three kinds of tile: `vector` (land, water, shore, contours, regions), `relief` (colour and baked shade) and `dem` (terrarium).
- A relief tile and the DEM tile at the same position share one `ElevationGrid` (`gridAt`, an LRU of 32 grids).
- The relief tile URL carries `shade=0|1`. Cache keys include it.

**Map (`MapView.svelte`).**

- Rivers, lakes and sea ice come from stored GeoJSON sources at every zoom.
- `DETAIL_TWINS` gives the coast, regions, contours and land/water a twin layer on the `detail` vector source from the threshold zoom. `setFilter`, `setPaintProperty` and `setLayoutProperty` are forwarded to the twins.
- Rotation and tilt are enabled only in 3D relief, so the flat map is always north-up.
- Other maps (temperature, biomes and so on) get their shading from `renderShadeImage`, a whole-world image baked with light from the north-west.

**Shading.**

- `shadeRelief(dzdx, dzdy, zoom)` uses `RELIEF_LIGHTS`: azimuths 315°, 270°, 0° and 225°, weights 0.45, 0.2, 0.2 and 0.15, all at 45° altitude. It uses `reliefExaggeration(zoom)` (2.5× to 20×), compression towards a slope of 1.5, and steep darkening.
- Illuminated contours carry a `facing` class (nine steps from -1 to 1) against a fixed north-west light (`facingOf` in `facing.ts`). Both the far-zoom tracer (`contours.ts`) and `vectorTile.ts` compute it.
- MapLibre 6.17's `hillshade` layer offers `hillshade-method: 'multidirectional'` with arrays of directions, altitudes and highlight and shadow colours, and `hillshade-illumination-anchor: 'viewport' | 'map'`.

**Tile budget.** The e2e test "relief, vector and elevation tiles build within budget over the highest range" in `tests/e2e/terrain3d.spec.ts` asserts median build times of **300 ms for DEM and relief tiles and 120 ms for vector tiles**, measured at zooms 8 to 14 over the highest summit. Its comment records about 210 ms a relief tile and 70 ms a vector tile today. The repository holds no 50 ms budget; see Open Questions.

## Goals / Non-Goals

**Goals:**

- One detailed answer per level for "where is the river, the lake, the sea ice": the elevation, the tiles, the 3D ground and the pin all read it.
- No step, gap or overlap where water meets ground, at any level.
- A 3D map lit from the screen's top-left at any bearing, with nothing rebuilt while turning.
- Tile medians within the current budget, and no more than 10% above the medians measured before this change (task 1.2).

**Non-Goals:**

- Detailed borders between biomes. They keep their stored lines between each other and stop at the detailed coast, as today.
- Detailed delta distributaries. They stay flat and stored, as `snapshotForDetail` leaves them out of valleys today.
- New lakes, ponds or tarns at close zoom. Only stored lakes are detailed.
- Moving rivers onto the lowest ground of the detailed relief by tracing it. The valley follows the river, not the other way round (decision 2).
- Performance work beyond keeping the budget. That is the next change.
- Changing the flat map's shading.

## Decisions

### 1. Detailed river lines: smoothed, meandered, keyed by the reach

A new `detail/rivers.ts` makes `line(river, level, near?)` (`WorldDetail.riverLine`):

- **Level 0** returns the stored line.
- **Smoothing.** From level 1 the line follows a centripetal Catmull–Rom curve through the stored vertices. The ends take their tangent from the neighbouring reach along the stem (the highest orders meeting at the node, then the straightest), so a confluence does not kink.
- **Meanders.** It is sampled on a lattice of its own arc length, `cell / 2^(level − 1) / 6`, so every tile samples the same points. It is pushed along a smoothly varying normal by noise octaves keyed by a hash of the reach's edge id, one octave a level, each half the wavelength of the one before. An octave swings 0.05 of its wavelength where the valley leaves room, less where it does not. The newest enters at half weight, and all fade to zero within two stored cells of each end.
- **Bounds.** The whole move away from the stored line, curve and meanders together, is held (`tanh`, so no corner) within the smallest of a quarter of the valley's half-width, 0.09 of a stored cell, and 0.3 of the room to other water. Room is measured every 1/32 cell. Two lines each kept within 0.3 of their distance can never touch, so detail adds no crossing.
- **Stored crossings.** The generator's own stored lines cross or share a stretch in places (4 pairs in the test region, about 60 on a continent, most of them in shared skeleton valleys). Detail keeps those: it neither removes nor adds any. Fixing them belongs to the river stage.
- **Corners that remain.** Where a stored line folds back on itself, or runs right beside another, there is no room to round it. On the test continent 8 of 1,272 reaches keep such a corner; none in the test regions.
- **Skeleton valleys.** A reach drawn down a skeleton valley is its stored line wherever the skeleton shapes the ground, and its detail grows over the stored cell beyond. Other reaches' detail is weighted by `1 − share`.
- **Pieces.** A stored segment is the unit of work and of caching (a _stretch_). With `near`, only stretches that can reach it are detailed.

_Alternative: draw the stored line at close zoom and only fix the mouth._ That leaves the corners the README names, and the valley would still follow them.

_Alternative: trace each river down the detailed elevation (a steepest-descent path per tile)._ The path would depend on where a tile starts, would not be seamless across tiles, and would cost a flow routing per tile.

### 2. Valleys follow the detailed line, with an inner channel

- **Per level.** `Valleys.along(level)` gives the valleys along the lines of that level. `elevationWith` takes them at `reliefLevel`, so contours follow a coarser river, as they already generalise the relief.
- **Search.** The bucket grid of stored segments stays. A stored segment near enough to a point, given how far its line may stray, is then measured along its detailed stretch, which carries a hierarchy of chords with radii (16 segments a block), so only a few of its thousands of points are looked at. The answer is exact, so a tile's view and the whole world agree to the last bit.
- **Areas.** `within(bounds)` shares its segments over a 16 × 16 grid, each part listing only those that reach into it, and keeps its stretches at hand.
- **Inner channel.** Each valley gets an inner channel along the line:
  - half-width `max(30 m, 10 m · order)`. At levels too coarse to show that, it is a pixel wide, up to 0.3 of the valley's half-width, so it reads as a line and not as dots;
  - depth `max(2 m, 1.5 · VALLEY_FLOOR_RELIEF · relief amplitude)`, so it is always deeper than the floor relief left beside it;
  - a smoothstep profile, fading in over the first three levels with the valley, under the same 70% cap and 1 m floor on land.
- **Floor relief.** `VALLEY_FLOOR_RELIEF` is unchanged elsewhere on the floor.

_Alternative: calm the floor relief to zero at the axis._ It makes the axis smooth but not lower, and flat floors would still put the lowest ground anywhere.

### 3. Mouths cut or lengthened to the detailed shore

For a reach whose downstream node is a sea mouth:

- **Earlier sea.** Walking downstream, the line is cut at the first crossing into the detailed sea, found by bisection to 1e-9°. The drawn shore is the marching-squares trace of the same potential, so it lies within a fraction of a lattice step of it.
- **On land.** If the whole line is on land, it is lengthened along its last segment until it reaches the sea, by at most one stored cell. Where that misses - a river reaching the shore at a slant - it turns aside by 30°, 60° or 90°, the least that works.
- **Drowned.** Where the detailed sea covers a whole last reach, it is not drawn, and the reach above it ends on the shore instead.
- **Deltas.** Distributaries keep their stored lines, cut or lengthened in the same way.

Lake ends do the same with the lake potential (decision 4): an inflow is cut where it first enters the detailed lake, and an outflow starts where it last leaves it. The valley is carved along the final line, extension included, so the river mouth has a valley under it.

### 4. Lakes: a lake potential, and elevation locked to it

- **Potential.** `snapshotForDetail` adds the stored lake field (`FIELD_LAKES`, lake index + 1 per cell) as a `DetailField`. `lakePotential(x, y, level)` is the bicubic sample of a ±1 indicator ("in a lake") plus shore noise octaves (`${seed}::lakes::shore`) from a wavelength of 1.5 stored cells, summing to under 1, so no cell centre ever changes sides and the shore stays within one stored cell.
  - `lakeAt(x, y, level)` returns the lake of the nearest stored lake cell, or none where the potential is not positive or the point is sea at that level.
- **Elevation lock.** From level 1, `elevationWith` ends with a lake lock beside the coast lock, using the lake's level `L`:
  - inside a lake, `min(value, L − 1)`;
  - outside and on land, `max(value, L + 1 − max(0, d − 200 m) · 0.05)`, where `d` is a distance the shore is certainly not nearer than: the potential over the steepest it can rise, or the distance to the stored lake cells less half a cell. The estimate `−p / |∇p|` first planned here could overshoot where the slope flattens, and let the ground dip inside the 200 m.
  - It applies only within two stored cells of a lake cell.
- **The shore.** With this lock the elevation jumps by at least 2 m across `p = 0`, as it does across the coast. The shore traced from `p` is therefore where elevation crosses the level, which is what the scope asked for. The tiles trace `p`, which is cheaper than a contour of the elevation.

_Alternative: trace the shore as the contour `elevation = L` near the lake, with no lock._ Below a lake's outlet the ground lies below its level, so the "lake" would flood down the outflow valley, and hollows near the shore would fill as stray ponds at the lake's level. Neither is a pure function that a tile can decide on its own without knowing what is connected.

_Alternative: keep the stored outline and only lift the ground around it._ The outline would keep its stored, simplified corners against a detailed shore of ground.

### 5. Sea ice traced per tile

- **Cover field.** `snapshotForDetail` adds an ice cover field: for each water cell, `2 · share − 1`, where `share` is the blurred ice over the blurred water. It is the first term of the cut in `biomeMapStep`, from one function both share (`coverOf`), and the stage's output is unchanged. It is carried on a few cells inland, so ice fills the coves close zoom cuts there.
- **Trace.** `vectorTile.ts` samples `min(cover, −k · potential(x, y, level))` on its lattice and traces it with `traceAreas`, as it traces land and water. `k` is the stage's `COAST_CUT` over the potential's reach.
- **Result.** The ice cannot lie where the detailed potential is positive, and it meets the shore along the same zero line the shore is traced from. Its open-water edge is the interpolated cover's zero, within one cell of the stored edge.

### 6. Water in tiles and on the map

- **Vector tiles.** `buildVectorTile` adds three layers:
  - `rivers`: detailed reaches near the tile, with `edgeId`, `order` and `intermittent`;
  - `lakes`: `lakePotential` traced on the lattice for lakes whose bbox reaches the tile, with `lakeId`, `kind` and `color`;
  - `seaIce`.
- **One shore.** Sea mouths end on the shore as the tile traces it, not on the exact one: the shore crosses each lattice cell in a straight line, up to a fraction of a cell off. The cells they end in, and icy coasts, keep their shore vertices unsimplified, so river, ice and shore are one line.
- **Contours.** Samples inside a lake are set to 0.99 m above the lake's level before tracing, a hair under the lowest ground beside it, so no contour hugs the shore. A vertex that still falls inside a lake is moved along its lattice edge to the shore.
- **Map twins.** `DETAIL_TWINS` gains `rivers`, `rivers-intermittent`, `river-path`, `river-selected` → `rivers`; `lake-fill`, `lake-line` → `lakes`; `sea-ice` and `biome-ice` → `seaIce`. The click handler's `queryRenderedFeatures` adds the river twins. Filters on `edgeId` are forwarded as today.
- **River nodes.** Node handles stay at their stored positions. Close up, a mouth handle may sit a little off the drawn mouth.
- **Far contours.** `traceContours` takes the lake field and sets lake cells to their level, so far-zoom contours stop at the stored outline, within a cell.

### 7. One water surface for relief, DEM and the pin

- **Grid.** `reliefElevation` also fills a `lake` array on the `ElevationGrid`: the lake's level where `lakeAt` finds one, `NaN` elsewhere. Only samples inside a lake's grown bbox are tested.
- **DEM.** `buildDemPixels` writes the lake level where `lake` is set, and drops `flattenLakes` and the stored rings. `tile.worker.ts` no longer keeps `lakes`.
- **Relief.** `colourRelief` keeps the bed colour where `lake` is set and skips the shade, as it already does at sea (`e > 0`).
- **Pin.** `describePlace` asks `shown.detail.lakeAt` and reports the level as the elevation, with `depthHere = level − elevation(x, y, level)`.
- **Far zoom.** At level 0, `lakeAt` gives the stored lake cells' smooth outline. The relief tiles, DEM tiles and pin agree with each other at far zoom too, although the far-zoom lake layer draws the stored polygon.

### 8. In 3D, light from the viewport: MapLibre hillshade on the DEM

While 3D relief is on:

- **Unshaded tiles.** The relief tiles are requested with `shade=0`, and the other maps' `renderShadeImage` overlay is not drawn.
- **Choice (task 5.1).** The user picked this light over the per-sector fallback below.
- **Hillshade layer.** One `hillshade` layer draws over every map, below the region tint:
  - `hillshade-method: 'multidirectional'`, `hillshade-illumination-anchor: 'map'`, with the directions turned by the bearing and set again on every `rotate` (see the trial results for why not `viewport`);
  - directions 315°, 270°, 0° and 225° plus the bearing, at 30° altitude, so the light keeps the flat map's arrangement relative to the screen;
  - highlight and shadow colours whose opacities carry `RELIEF_LIGHTS`' weights;
  - its own `raster-dem` source on the same tiles (`tiles.lightUrl()`, the elevation tiles' address with a mark, so they are not held back while the camera moves), which MapLibre recommends over sharing the terrain's source. The worker's tile cache answers the second request for each DEM tile without building it again.
- **Water.** Sea and lakes are flat in the DEM, so they are unshaded.
- **Turning.** Turning moves the light with the screen, and no tile is built.
- **Trial results (task 5.1).** Measured over the `bench-1` continent, brightness against the unshaded map:
  - the lights stand at 30°, not 45°: MapLibre's formula leaves flat ground uncoloured only at that height;
  - flat ground and water keep their colour within 1% (5th percentile, median and 95th percentile 0.99, 1.00 and 1.00);
  - steep faces towards the light: median 0.97 to 1.05, 5th percentile 0.90 or more; faces away from it: median about 0.54;
  - an animated turn is lit right throughout. After an instant jump to another bearing, ground already drawn keeps the old light until something redraws it, so the light is anchored to the map and its directions are set again as it turns;
  - slopes facing the top of the screen are no lighter than flat ground, in the baked shading either (0.97 of it on a moderate slope): only those facing the top-left are. The `terrain-3d` scenario was corrected to say so;
  - turning costs nothing to draw: 8 ms a frame with and without the light on an Apple M3 Pro;
  - MapLibre keeps slopes in 8 bits, so nearly flat ground, snow above all but plains too, shows faint grey steps from about zoom 9, where the baked shading is smooth.
- **Flat map.** With 3D relief off, the map is north-up, and the baked cartographic shading is drawn exactly as today.
- **Contours.** Contour stretches carry `aspect`, the downhill azimuth rounded to 22.5° (16 classes, and none on flat ground), instead of `facing`. The illuminated paint computes `facing = round(4 · cos(aspect − light)) / 4` with `light = 315° + bearing`, using MapLibre's `cos`. The paint is reset on `rotateend`, so lines re-light once a turn ends and nothing is retraced. On the flat map `bearing = 0`, which gives the same classes as today within the aspect rounding.

_Alternative: bake the shading per bearing sector._ The relief tile URL would carry the light's azimuth rounded to 15°, and the source would be re-pointed when a turn ends in a new sector. It keeps the exact cartographic shading. But it rebuilds every visible relief tile per sector, colouring from cached grids where the 32-grid cache still holds them and sampling elevation again where not, and it re-renders the whole-world shade image for other maps. Asking again for the relief tiles in view, measured on the app as it is, takes 0.5 to 1 s; some of those came from the worker's cache, so a new direction takes at least that. **Kept as the fallback** if the spike (task 5.1) shows MapLibre's hillshade cannot meet the `terrain-3d` scenarios. The "Turning builds nothing" scenario would then be relaxed to "rebuilds relief tiles only when a turn ends in a new 15° sector".

_Alternative: a custom WebGL layer shading from a normal-map tile._ It gives exact shading with no rebuild, but it needs a shader, a fourth tile kind and draping by hand on the globe and terrain. That is too much for this change.

### 9. Tests

- **Unit, `closeZoomWater.test.ts`** (new; `zoomDetail.test.ts` keeps the valley, elevation and determinism tests)**:**
  - detailed rivers: level 0 is stored, no corners, ends on nodes, seamless `near`, no crossings, skeleton stretches unchanged;
  - lowest ground across the valley; the valley following the detailed line;
  - lakes: level 0 agreement, shore within a cell, no step, islands, lakes on land only;
  - sea ice;
  - the same answers on the main thread and in a second `createWorldDetail`.
- **Unit, `tiles.test.ts`:**
  - the `rivers`, `lakes` and `seaIce` layers are seamless across tile edges;
  - mouths on the drawn shore;
  - no contour inside a lake;
  - `aspect` on contour stretches.
- **Unit, `terrain3d.test.ts`:** DEM and relief tiles agree with `lakeAt`, and there is no shading inside lakes.
- **E2E:**
  - `zoomDetail.spec.ts`: rivers, lakes and sea ice switch to tiles at the threshold; selecting a river up close; a pin on a lake;
  - `terrain3d.spec.ts`: the hillshade layer shown in 3D and hidden on the flat map; a turned map lit from the top-left by pixel sampling over the highest range; no tile built during a second full turn; no step at a lake shore by `queryTerrainElevation`;
  - the tile budget test, unchanged.

## Risks / Trade-offs

- **[Detailed river lines make relief tiles slower]** → Mitigation: the bucket grid in `within`, lazy per-level detailing, and the `near` restriction. Task 1.2 measures before and after; the budget test must pass, and the medians rise by at most 10%.
- **[MapLibre's hillshade does not look like the cartographic shading]** → It has no zoom-dependent exaggeration like `reliefExaggeration`, no slope compression, and it may not keep flat ground exactly unshaded. Mitigation: the spike in task 5.1 compares both on before and after boards at bearing 0. If it fails the scenarios, use the per-sector fallback in decision 8.
- **[A shading change when 3D relief is turned on]** → Even at bearing 0 the 3D shading will differ a little from the flat map's. Accepted: the flat map stays exact, and in 3D the terrain itself carries the form.
- **[The lake lock raises ground that a valley or the coast lowered]** → A river carved into a lake's shore is lifted to 1 m above the water within 200 m. Mitigation: it is what a lake's shore is. The valley scenarios measure away from lakes, and the outflow drops at most 5% beyond the band.
- **[Two lakes in neighbouring stored cells]** → `lakeAt` takes the nearest stored cell's lake, so their shores meet where the cells meet. Rare; checked in the lake tests on a continent.
- **[Mouth handles off the drawn mouth up close]** → Accepted: handles edit the stored network. Dragging a node regenerates the reach, and its detail follows.
- **[More contour stretches]** → 16 aspect classes instead of 9 facing classes split lines more often. Mitigation: the vector budget covers it. If not, round to 45° (8 classes).

## Migration Plan

Nothing is saved, so there is nothing to migrate. Old worlds load and detail the same way. Rollback restores the stored GeoJSON water layers at close zoom, `flattenLakes` and the baked shading in 3D.

## Open Questions

- **The tile budget.** The brief for this change named a 50 ms median per tile kind. The e2e test asserts 300 ms for relief and DEM tiles and 120 ms for vector tiles, and records about 210 ms and 70 ms measured. This change keeps the test's budget and limits the rise to 10%. A 50 ms target belongs to the performance change.
- **Lake colour in the relief.** Inside a lake the relief keeps the bed's colour, unshaded, like the sea's depth (decision 7). It only shows when lakes are hidden. If the user prefers a flat colour at the water level there, only `colourRelief` changes.
- **The constants.** The meander amplitudes, the inner channel's size, the 200 m band and the 5% grade are first guesses, tuned in apply within the spec's bounds.
