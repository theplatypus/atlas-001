# Design

## Context

See proposal.md for motivation. What the code offers today:

- **Recreatable noise.** The coast's detail noise is `createSurfaceNoise(rng.forStep('landMask::coast'))`, three octaves at a base wavelength of 5 mask cells, amplitude `coastRoughness * 0.3`, added to the land potential before it is stored as `FIELD_LAND_POTENTIAL`. The terrain's channels are `createSurfaceNoise(rngFromString('<seed>::height::<channel>'))`, with octaves clamped by `usableOctaves` to what the grid can hold. All of these are continuous functions of position, rebuildable from the world seed alone.
- **Stored fields** are `ScalarField`s (Float32Array at cell centres, bilinear `sample`). The coast is traced from the land potential by marching squares (`traceAreas`/`traceLines` over a `ContourGrid` with its own extent) - the same tracer works on any grid, a tile's included.
- **Region outlines** are polygon rings whose shared runs are identical between neighbours; `tectonics.ts` already extracts a pair's shared runs (`sharedBorder`, with ±360 shifts on planets). Adjacency edges carry only the centroid distance, not the border.
- **The map** uses whole-world GeoJSON sources, one image source for field rasters (relief shading included) and vector relief bands; no tiles. MapLibre 5.24 provides `addProtocol`, `raster-dem` sources, `hillshade` and `color-relief` layers.
- **Place details** (`describePlace(world, lon, lat)`) and region selection (`queryRenderedFeatures` on `region-fill`) read stored data only.

## Goals / Non-Goals

**Goals:**

- One pure detail module (`src/lib/world/detail`) answering land/sea, elevation and borders at (position, level), used unchanged on the main thread and in the tile worker.
- Seamless, cached, off-thread tiles for close zoom; far zoom drawn exactly as today.
- Pin and selection consistent with what is drawn at the current zoom.

**Non-Goals:**

- Rivers, lakes, biomes, sea ice: stored geometry at every zoom (later changes).
- Re-running the height kernel per point; detail approximates the kernel's fine octaves rather than reproducing its non-linear steps exactly.
- 3D terrain (the elevation tiles make it possible; not enabled here).
- Editing at close zoom.

## Decisions

**1. A snapshot-based, pure detail model.** `snapshotForDetail(world)` gathers what detail needs into plain data - seed, extent, relevant step parameters (coast roughness, height noise scale and persistence, micro-relief), the height and land-potential fields as typed arrays, and each region's ring plus the pair keys of its shared runs. `createWorldDetail(snapshot)` returns functions `levelForZoom(zoom)`, `potential(x, y, level)`, `elevation(x, y, level)`, `borderRun(pairKey, level)`, `regionRing(regionId, level)` and `regionAt(x, y, level)`. Being plain data, the snapshot is posted to the worker once per world version (fields transferred as copies). _Alternative:_ pass the `World` itself - rejected, it holds graphology instances that cannot cross to a worker and couples detail to the store.

**2. Level from cell size in pixels.** With MapLibre's 512-pixel world at zoom 0, a stored cell spans `cellDeg * 512 * 2^z / 360` pixels. `level = 0` while that is at most 8, then `floor(log2(cellPx / 8)) + 1`, never past the level reached at zoom 18. This makes the threshold the same for every world size and grid resolution. For a region world (0.23-degree cells) detail starts around zoom 5.

**3. Land/sea: interpolate, then continue the coast octaves.** `potential(x, y, L) = bicubic(FIELD_LAND_POTENTIAL) + roughness * 0.3 * sum_{k=1..L} 0.5^(3+k) * noise_k(x, y)`, where `noise_k` is octave 3+k of the very coast detail noise the land mask used (same seed, frequency doubled per octave). A Catmull-Rom bicubic passes through the samples, so at level 0 each cell centre keeps the stored mask's sign. The added octaves sum to at most `0.075 * roughness`, while the potential changes by about 0.3 per cell near the coast, so the detailed coast moves at most about a quarter of a cell: inside the one-cell bound of the spec. _Alternative:_ fresh noise unrelated to the coast's - rejected, continuing the same spectrum keeps the coast's character.

**4. Elevation: interpolate, add bounded fine relief, lock the sign.** `elevation(x, y, L) = bicubic(height) + A(x, y) * sum_{k=1..L} 0.5^k * relief_k(x, y)`, where `relief_k` continues the terrain's relief channel past the octaves the grid kept, and `A` is a quarter of the elevation range among the stored cell's 3x3 neighbourhood plus 20 m - so plains get metres, ranges get hundreds. Then the sign is locked to the detailed coast at the same level: land values are raised to at least 1 m, sea values lowered below 0. The coast is the master; elevation never contradicts it. _Alternative:_ trace the coast as elevation's zero contour - rejected, the stored coast comes from the land potential, not elevation, and the two would drift apart.

**5. Borders: finer wiggles along each shared run, keyed by its pair.** A run is resampled along its own arc length from its start, six samples per finest wavelength, so every tile samples the same points. Each point is pushed along a normal interpolated between averaged vertex normals by `sum_{k=1..L} 0.06 * w_k * noise1D(pairSeed, s / w_k)`, with wavelengths `w_k = maskCell / 2^(k-1)` halving per level. Two bounds keep detailed borders from ever crossing:

- the push fades in smoothly over two cells (or half the run) from each end, since borders can meet at a junction at a sharp angle;
- the push never exceeds 30% of the _room_ at that point - the distance, interpolated from the run's vertices, to the nearest segment of either region's outline that does not end there, the run's own folds included. Two borders facing each other across a sliver each use at most 30% of the gap, so they cannot meet. The room is measured on both regions' outlines, so both compute the same detailed border.

`regionRing(id, L)` rebuilds a ring by replacing each shared run with its detailed version (reversed and shifted by whole turns where the region holds it the other way), so a fill, its outline and the neighbour's agree exactly; frame edges stay as stored. Only runs near a given bounding box are detailed, which is all a tile needs. The shared-run extraction moves from `tectonics.ts` into `geometry/sharedRuns.ts`.

**6. Tiles through a custom protocol, in one worker.** `maplibregl.addProtocol('wb', ...)` routes tile requests to a dedicated worker holding the current snapshot:

- `wb://vector/{z}/{x}/{y}` - coast (land/water polygons and shore lines traced by marching squares over a 256x256 grid of `potential` at the tile's level), contour lines (traced from `elevation`), and region fills and borders (detailed rings clipped to the tile). Sample positions lie on a lattice aligned to the zoom level, not to the tile, and each tile samples a one-cell margin, so neighbours compute identical values at shared edges. Features are clipped to one tile with `geoJSONToTile` from `@maplibre/geojson-vt` and encoded to Mapbox Vector Tile with `@maplibre/vt-pbf` - MapLibre's own maintained, typed forks, already in the dependency tree through `maplibre-gl`, now declared directly. Lines are traced unsimplified, then simplified keeping every vertex on the tile's edge, so neither tile drops a point the other keeps.
- `wb://relief/{z}/{x}/{y}` - `elevation` at the tile's level, coloured and shaded (decision 7), as a PNG with transparency (OffscreenCanvas `convertToBlob`), for a `raster` source bounded to the world's extent.

Tile URLs carry the world's version, so a regenerated world never reuses cached tiles; the worker keeps an LRU of a few hundred tiles. _Alternative:_ update a viewport GeoJSON source on every move - rejected, it retiles everything on each pan and cannot express seams.

**7. Map layers by zoom.** Far zoom keeps today's sources. From the detail threshold, coast, contour, region fill and border layers switch to the `wb` vector source (`minzoom`/`maxzoom` split at the threshold, which depends on the world). The relief map is drawn at every zoom from a `raster` source of relief tiles (`wb://relief/...`), bounded to the world, replacing the relief image and the vector relief bands on screen; the relief stage stays, its bands still exported with the world. Other field maps keep the image source.

_Revised during implementation:_ the first version used a `raster-dem` source with MapLibre's `color-relief` and `hillshade` layers. Colours were seamless, but MapLibre's hillshade left a one-pixel seam at every elevation tile edge despite its border backfilling, and an outside-world sentinel drew a frame. Relief tiles now carry their colours and shading, computed in the worker with the same ramp and Lambert shading as the former image: elevation is sampled on the zoom level's pixel lattice with a one-pixel margin, so a pixel's colour and shade depend only on its position, never on its tile - seamless by construction. Pixels outside a bounded world are transparent. "Shade the relief" is a tile URL parameter. The cost is giving up GPU colouring and the `raster-dem` source; 3D terrain will need elevation tiles again when it is wanted.

**8. Pin and selection at the current zoom.** `describePlace` gains a `level` argument from `levelForZoom(map.getZoom())`. Land or sea comes from `potential`, elevation from `elevation`, and the region from `regionAt`, which tests the detailed rings of the stored candidate and its neighbours. The pin also refreshes on `zoomend`. Region clicks use `regionAt` at the current level instead of the rendered stored fill.

## Risks / Trade-offs

- [Worker snapshot of a planet: two fields of about 1.1M floats, about 9 MB per world version] → Posted once per version; tiles are not requested while the pipeline runs.
- [Tile cost: 258x258 samples times up to 15 octaves for potential and elevation] → The point is placed on the sphere once per sample for all octaves, and the coast octaves are skipped where they cannot change land or sea (no octave exceeds 4 in size, so a place further from the coast than 4 times their weights is decided by the stored field; a unit test checks the answer equals the full potential's); the cache absorbs panning; the octave count is bounded by level 18.
- _Measured_ on a planet at zoom 14 (level 9), building in the worker in Chromium: vector tiles 18-26 ms (median 19), relief tiles 33-37 ms, pixels only; the PNG is then encoded asynchronously by the browser. Before the two optimisations above, relief tiles took 73 ms.
- _Measured LRU memory:_ relief PNGs average 28-32 KB at zoom 14 (1-12 KB at far zoom, mostly sea), vector tiles under 1 KB, so the 300-tile LRU holds at most about 10 MB, next to the snapshot.
- [The detailed relief approximates rather than reproduces the kernel] → Bounded by decision 4's amplitude; the sign lock keeps it consistent with the coast, which is what is visible.
- [Rivers and lakes keep stored lines while the coast moves by up to a quarter cell] → A river mouth may sit slightly off the detailed shore at close zoom; accepted until rivers are detailed in a later change.
- [Mismatch at the far/close threshold] → Level 0 at the threshold reproduces the stored data (bicubic through the samples), so the switch is not visible.
- [MapLibre 6 upgrade, done with this change to clear a security advisory on 5.x] → Verified by the full unit and end-to-end suites.

## Migration Plan

None for data: the world format is unchanged and nothing is stored. Rollback is removing the tile sources; the far-zoom rendering is today's.

## Open Questions

- None left open: the 300-tile LRU measured at about 10 MB at most (see Risks), which needs no tuning.
