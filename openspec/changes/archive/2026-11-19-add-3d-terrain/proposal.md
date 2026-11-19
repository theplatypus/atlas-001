# Proposal

## Why

The relief is now rich enough to be worth seeing in the round: rivers run in carved valleys and mountains have ridges. Today it can only be seen from straight above, through shading. MapLibre 6, which we already use, can raise the map into real 3D terrain from an elevation source. We have already computed the elevation for every pixel the relief tiles draw. So a 3D view costs us an elevation tile format, a toggle and some care with water and interaction.

## What Changes

- **A "3D relief" option in the layers menu's Display section.** Off by default. While it is on:
  - the map is raised by detailed elevation and can be tilted and rotated;
  - an exaggeration control sets how much heights are stretched.
- **Turning 3D on tilts the camera,** so the effect is visible at once. Turning it off brings the camera back to straight above, north up.
- **A new tile kind: elevation (DEM) tiles,** built by the tile worker from the same detailed elevation as the relief tiles and served through the same `wb://` protocol. They are requested only while 3D is on.
- **Water stays flat:**
  - the sea is raised to sea level, while its colours still show depth;
  - each lake's surface is flat at its stored water level, so a lake never lies tilted on a hillside.
- **Everything else drapes over the terrain unchanged:** every map (relief, biomes, temperature and the rest) and every overlay (coast, contours, rivers, lakes, regions, handles).
- **Every map interaction keeps working under tilt and on raised ground:** selection, hovering, dragging handles, the pin and the ruler.
- **The zoom buttons gain a compass and pitch indicator** while 3D is on.
- **The 3D choice is a display setting** like flat map or globe: generating a new world or opening a pipeline stage does not change it.

## Capabilities

### New Capabilities

- `terrain-3d`: the 3D relief view, covering:
  - what raises the ground (detailed elevation, flat sea, flat lakes);
  - the exaggeration control;
  - the camera on turning it on and off;
  - how it combines with the flat map and the globe.

### Modified Capabilities

- `map-view`: the layers menu's Display section offers "3D relief" and its exaggeration beside flat map or globe and Detail.
- `map-interaction`: selection, handles, the pin and the ruler work the same on a tilted map with raised terrain. A click hits what is drawn under the cursor, not the point on the flat map beneath it.

## Impact

- **Code:**
  - `src/lib/rendering/tiles/`:
    - a new DEM tile builder (terrarium encoding);
    - the worker and service learn the `dem` kind, sharing one elevation grid with the relief tile of the same position.
  - `src/lib/world/detail/snapshot.ts`: lakes (outline and water level) join the snapshot. The water stage joins the tile inputs.
  - `MapView.svelte`:
    - the `raster-dem` source and `setTerrain`;
    - camera easing;
    - navigation control options.
  - `MapLayers.svelte` and `editorStore`: the toggle and the exaggeration.
- **Dependencies:** none new. MapLibre 6.17 already provides `setTerrain`, terrarium DEM and globe terrain.
- **Performance:** with 3D on, the worker builds a DEM tile per relief tile. Sharing the elevation grid keeps the added cost to encoding. Nothing changes with 3D off.
- **Saved worlds:** unchanged. Nothing is stored.
- **Out of scope:**
  - finer river meanders and valley corners (a planned water-detail change);
  - lighting the 3D surface from the camera (the baked relief shading stays as the light).
