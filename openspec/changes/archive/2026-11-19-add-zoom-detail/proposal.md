# Proposal

## Why

The world is stored at one scale: a grid cell is about a quarter of a degree, and stored lines are simplified to that scale. Zoomed past roughly level 7, the coast becomes straight segments tens of kilometres long, the relief a blocky image, and region borders plain curves - the map stops being a map exactly where zooming should reveal more. Everything in the world is already a deterministic function of its seed, parameters and edits, and the generator's noise is continuous and recreatable from the seed, so the missing detail can be computed on demand instead of stored.

## What Changes

- A **detail model**: pure, deterministic functions of the world giving land/sea, elevation and region borders at any position and any level of detail, continuing the noise octaves the stored grid could not hold. Nothing new is serialized; the world format is unchanged.
- The detail is **true at the scale shown** (the "B1" choice): the place pin and region selection read the detail at the current zoom, so what the map shows and what it reports agree.
- **Coast**: past the scale the stored world holds, the shoreline is traced per map tile from the detailed land/sea function, growing finer as one zooms in, and staying within a small, bounded distance of the stored coast.
- **Relief**: elevation is served as map tiles of detailed elevation, coloured by height and hillshaded by the map renderer; contour lines at close zoom are traced from the same detailed elevation. Elevation always agrees with the coast: above sea level on land, below it at sea.
- **Region borders**: borders gain finer wiggles at close zoom, still shared exactly by both neighbours and never crossing.
- Detail is added down to zoom 18 (a few metres per pixel); beyond, the map magnifies without adding detail. Below the zoom where stored data suffices, the map is drawn exactly as today.
- Rivers, lakes and biomes are out of scope for this change and keep their stored geometry at every zoom.

## Capabilities

### New Capabilities

- `zoom-detail`: the detail model - deterministic, unserialized refinement of land/sea, elevation and region borders by level of detail, its consistency with the stored world and between layers, and how the level follows zoom.

### Modified Capabilities

- `vector-map`: coast, relief and contour lines are drawn from the detail model at close zoom, as seamless tiles; contours are traced from detailed elevation there.
- `map-view`: the relief map is drawn from elevation tiles coloured and shaded by the renderer.
- `map-interaction`: the place pin and region selection read the detail at the current zoom.

## Impact

- New `src/lib/world/detail/` (pure, no DOM): land/sea, elevation and border refinement, shared by the main thread and a worker.
- New tile worker and MapLibre custom protocol in `src/lib/rendering/` / `src/lib/editor/`: vector tiles (coast, contours, borders) and elevation tiles.
- `src/lib/editor/components/MapView.svelte`: tile sources and layers (`color-relief`, `hillshade`) for close zoom, alongside today's sources for far zoom.
- `src/lib/editor/describe.ts`: place details and region lookup take the current zoom.
- A dependency to encode vector tiles (Mapbox Vector Tile format) in the worker.
- No change to generation stages or to the world format.
