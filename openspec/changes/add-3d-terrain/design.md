# Design

## Context

See proposal.md for the motivation. These are the facts the approach builds on.

**Relief tiles today.** The relief map is drawn from 256-pixel raster tiles served through `addProtocol('wb')`.

- They are built by a module worker (`tile.worker.ts`), with an LRU of 300 encoded tiles.
- The builder is `renderRelief` in `reliefTile.ts`. It samples `detail.within(area).elevation(lon, lat, level)` on the zoom's lattice of 256-pixel tiles, at pixel centres, with a one-pixel margin, at `level = levelForZoom(z − 1)`. It then bakes colour and shading into a PNG.
- The `relief-tiles` source is bounded to a bounded world and goes up to `maxzoom: 19`.

**Other maps.** The other field maps are a single `image` source (`ELEVATION_LAYER`). The vector overlays are GeoJSON at far zoom and a `detail` vector-tile twin at close zoom.

**Camera today.**

- `NavigationControl({ showCompass: false })` is added before the ruler control. The ruler sits just above it.
- MapLibre's default handlers are on, so a right-drag already tilts and rotates the map today. Nothing in the editor expects it.
- `setSky` is already used for the globe's atmosphere.

**Clicks today.**

- Selection, the pin (a `Marker`), hover, the ruler and handle drags all read `event.lngLat`, `event.point` with `queryRenderedFeatures`, or `map.unproject`.
- With terrain set, MapLibre makes all three terrain-aware.

**Lakes today.**

- Lakes are nodes of the lakes graph, with a stored `level` (water surface, m) and a rounded outline geometry (`lakes/<id>`). That outline is the same polygon `lake-fill` draws.
- Lakes come from the `water` step, which is not in `TILE_INPUTS`, and whose recorded output hash is always `missing`.

**MapLibre 6.17** provides:

- `setTerrain({ source, exaggeration })` over a `raster-dem` source (`encoding: 'terrarium'`);
- `queryTerrainElevation`;
- terrain on the globe projection;
- markers that sit on the terrain.

## Goals / Non-Goals

**Goals:**

- A DEM tile that agrees exactly with the relief tile at the same position, so colours and heights never disagree.
- No extra cost while 3D is off. While it is on, a DEM tile costs no more than a relief tile, and less when the relief tile at the same position was just built.
- One switch, applied in one effect, that sets terrain, sky, handlers and camera together.

**Non-Goals:**

- Changing `detail.elevation`. Lake flattening exists only in the DEM, so the relief colours, contours and pin are unchanged.
- Camera-relative lighting, a hillshade layer on the terrain, or 3D buildings and objects.
- Remembering 3D across reloads beyond what `globeView` already does.

## Decisions

### 1. DEM tiles: terrarium PNG on the relief tile's lattice

**The tile.** A new tile kind `dem` at `wb://dem/{version}/{z}/{x}/{y}`, 256 px, `tileSize: 256`. Every pixel is sampled at the same pixel centre and at the same level (`levelForZoom(z − 1)`) as relief pixel (x, y) at zoom z.

**The encoding.** Elevation is encoded as terrarium: `v = e + 32768`, with `R = floor(v / 256)`, `G = floor(v) mod 256`, `B = floor(frac(v) · 256)`. Alpha is always 255, so the PNG round-trips bytes exactly.

**Seams.** Neighbouring tiles share no samples, but the lattice is global. MapLibre fills each DEM tile's border from its neighbours (DEM backfill), so heights are continuous across tiles. This is the same lattice argument that keeps the relief seamless.

**Alternatives considered:**

- _Mapbox encoding_: equivalent precision. Terrarium is simpler to decode in tests and reads naturally (metres plus an offset).
- _Custom encoding_: no benefit.
- _512-px DEM_: four times the samples for a terrain mesh that MapLibre draws far coarser than that.

### 2. One elevation grid feeds both relief and DEM

**The split.** `renderRelief` is split in two:

- `reliefElevation(detail, z, x, y)` returns the `(256+2)²` elevation grid with its margin;
- colouring and encoding read that grid.

**The cache.** The worker keeps a small LRU of grids, keyed by `version/z/x/y` (32 grids ≈ 8.5 MB). A relief tile and a DEM tile at the same position compute elevation once. The shade flag and the DEM-only water rules apply after the grid, so they do not split the cache key.

**Why it matters.** Elevation sampling is the whole cost of a relief tile (about 38 ms median). Encoding a DEM from a grid is under 2 ms.

**Alternative considered:** building both images in one request and returning a pair. This was rejected, because MapLibre requests the two sources independently and at its own pace. A cache handles any order.

**Measured in apply, without changing this design:** whether terrain asks for DEM tiles at the same z as the visible relief tiles, or one zoom lower. If lower, the grid is not shared, and each DEM tile costs about one relief tile. The budget (median ≤ 50 ms) still applies, and the fallback is in Risks.

### 3. Water rules applied only to the DEM

- **Sea:** `max(0, e)`. Land is already at least 1 m by the detail model, so the coast is a step of at least 1 m. Times the exaggeration, it reads as a shore.
- **Lakes:** the snapshot gains `lakes: { rings: Position[][]; level: number; bbox }[]`, every ring of each lake's stored outline geometry, so islands in a lake stay ground under even-odd.

**How a DEM tile flattens lakes:**

1. It picks the lakes whose bbox meets the tile, then rasterises each by scanline (crossings per pixel row, even-odd).
2. Pixels inside are set to the lake's `level`.
3. Rasterising uses the very polygon `lake-fill` draws, so the flat surface and the blue fill coincide.
4. Only a tile's own pixels are encoded, not its margin: MapLibre fills a DEM tile's border from its neighbours.

**Tile inputs.** The tile signature gains the digest of the lakes graph, so a lake change bumps the tile version. Relief tiles are rebuilt too, which costs a little only when the lakes change. The water stage's own recorded output hash cannot be used: its `water` artifact is neither a graph nor a field, so it always reads `missing`.

**Alternative considered:** flattening lakes inside `detail.elevation`. That would change the relief colours, the contours, the pin and the zoom-detail spec. Doing that properly belongs with the planned water-detail change, together with meanders.

### 4. The terrain source and switch in MapView

**The source.** A `raster-dem` source `terrain-dem`, added with the relief source in `addRelief`, so it shares the bounds and the extent rebuild. On a new world version it is removed and added again rather than re-pointed with `setTiles`: MapLibre ignores the answer to a DEM tile requested again while its first request is still out (`RasterDEMTileSource.loadTile` returns early once the tile has an actor), so re-pointing during a regeneration kept the heights of a half-built world, all at sea level. The terrain is set to `null` before the source goes and raised again by the terrain effect. It has:

- `encoding: 'terrarium'`;
- `tileSize: 256`;
- the same `maxzoom` and bounds as `relief-tiles`.

**Why adding it costs nothing while 3D is off.** A `raster-dem` source with no layer and no terrain asks for no tiles.

**When 3D is on, one `$effect` on `editor.terrain3d`, `editor.terrainExaggeration` and `editor.globeView`:**

- calls `map.setTerrain({ source: 'terrain-dem', exaggeration })`, or `null` when off;
- calls `setSky`: the globe keeps its current atmosphere, and a tilted flat map gets a sky and horizon fog, so the horizon is not a black void;
- sets the handlers:
  - on: `setMaxPitch(75)`, `dragRotate`, `touchPitch` and touch and keyboard rotation enabled;
  - off: `setMaxPitch(0)`, and those handlers disabled;
- moves the camera, but only when `terrain3d` itself changes:
  - on: `easeTo({ pitch: 55 })` if the pitch is under 10°;
  - off: `easeTo({ pitch: 0, bearing: 0 })` first, with the max pitch set to 0 on `moveend`, so the camera eases instead of snapping.

**The exaggeration.** A change calls `setTerrain` again with the same source. MapLibre keeps the DEM tiles, so nothing is rebuilt (spec: "no change to what the map draws").

**The navigation control.** It is created once with `showCompass: true, visualizePitch: true`. A class on the map container hides the compass while 3D is off. Recreating the control instead would reorder it against the ruler.

### 5. State and UI

**State.** `editorStore` gains `terrain3d = $state(false)` and `terrainExaggeration = $state(1.5)`. Like `globeView`, they sit outside `MapViewSettings`, so `applyView` (default view, stage views) never touches them.

**UI.** MapLayers' Display section gets a "3D relief" toggle button after Flat map / Globe (`data-testid="terrain-3d"`). While it is on, it shows a range input from 1 to 5, step 0.5, with its value (`data-testid="terrain-exaggeration"`).

### 6. Interaction on raised ground

MapLibre already resolves `event.lngLat`, `unproject` and `queryRenderedFeatures` against the terrain, and markers (the pin, the ruler label) sit on it. So the editor's code paths stay as they are.

**The one addition is a sky guard.** Click, context-menu and ruler handlers first check that the point is on the map surface. The check asks the camera's transform (`isPointOnMapSurface`), which MapLibre's own handlers use; the map holds it as `_camera.transform`, outside its public typings. If a future MapLibre moves it, every point counts as surface, as before 3D relief, and the sky-click e2e test fails loudly. Over the sky, the handler returns early. The same check also ignores clicks in the space around a globe.

**Drags** keep tracking on the window. `pointerLngLat` via `unproject` is already terrain-aware.

### 7. Tests

**Unit tests (worker-free builders):**

- a terrarium round trip within 1/256 m of `detail.elevation`;
- the sea at 0 and land at least 1 m;
- every pixel inside a lake outline at exactly its level, on a sloping-bed fixture;
- identical samples for the same lattice point computed from two neighbouring tiles' grids, including the margins;
- the grid cache gives the same relief bytes whether the DEM or the relief is requested first.

**E2E tests**, through `__atlas001Map` and `__atlas001TileTimings`, whose `kind` now includes `'dem'`:

- off by default with no DEM builds;
- on: `getTerrain()` set, pitch > 0, and `queryTerrainElevation` higher on a mountain than on a plain;
- exaggeration from 1.5 to 3 doubles the queried elevation with no new DEM builds;
- the setting survives "Generate";
- off: pitch 0, bearing 0, and a right-drag no longer tilts;
- a tilted region click, a pin on a summit, a control point drag, the ruler, and a sky click;
- the DEM median build time ≤ 50 ms.

## Risks / Trade-offs

- **[Terrain asks for DEM tiles one zoom off the relief tiles, so the grid cache misses]** → Mitigation: each DEM tile then costs about one relief tile, still within budget. If the measurement exceeds 50 ms, build DEM tiles from a half-resolution grid (129² samples, the terrain mesh is coarser anyway) at the same lattice spacing ×2. This change is internal to the worker.
- **[Globe + terrain misbehaves with our planets (poles, antimeridian, framing)]** → Mitigation: covered by an e2e test on a planet. If it fails, raise it with the user before narrowing the spec to "flat map only". Do not narrow it silently.
- **[A lake's flat surface meets terrain that the detail model puts below the lake level just outside the outline, leaving a small wall at the shore]** → Accepted. It is a few metres times the exaggeration, and less visible than a tilted lake. The water-detail change can reconcile it properly.
- **[The sky guard relies on a transform method outside the public typings]** → Mitigation: wrap it in one helper that falls back to "surface everywhere", and cover it with the sky-click e2e test (which calls the method directly), so a MapLibre upgrade that drops it fails loudly.
- **[The baked shading assumes light from the north-west in screen space, so a rotated 3D map lights slopes from an odd side]** → Accepted for now. The shading stays correct in geographic terms, which is how printed relief maps behave when turned.
- **[Re-enabling right-drag tilt only in 3D changes today's accidental behaviour, where right-drag tilted the flat map]** → This is intended (spec: neither tiltable nor rotatable while off). The pin's right-click is unaffected, because MapLibre only suppresses the context menu after an actual drag.

## Migration Plan

Nothing is stored, so there is nothing to migrate. Rollback is reverting the change. Saved worlds are unaffected either way.

## Open Questions

- The exact tilt on turning 3D on (55°) and the max pitch (75°) can be tuned by eye during apply without touching the specs.
