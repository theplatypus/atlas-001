# Proposal

## Why

3D relief stretches heights by a slider (1× to 5×, 1.5× by default) that has to be moved by hand as one zooms. At true scale a range is flat from afar: 5 km of height in a 500 km view is 1 %. At 1.5×, a whole region or planet still looks flat. Up close, though, 1.5× makes slopes steeper than they are. The 2D relief shading already eases its exaggeration with zoom on its own. The user asked for the 3D exaggeration to be automatic too.

## What Changes

- **3D relief is exaggerated by zoom, automatically.**
  - Heights are stretched strongly when the whole world is in view, and less the closer one looks, down to true scale (1×) up close.
  - The exaggeration changes smoothly and continuously as the map zooms, with no step and no rebuilt tile.
- **BREAKING (display):** the "Exaggeration" slider is removed from the layers menu. There is nothing to set: the display section offers "3D relief" alone. Its value was never saved, so no saved world changes.
- **Unchanged:**
  - what 3D relief raises and drapes;
  - water lying flat;
  - camera behaviour;
  - the 2D relief shading's own zoom-based exaggeration;
  - tiles.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `terrain-3d`:
  - "3D relief raises the map" now raises the map by the zoom's exaggeration, not a chosen one;
  - "Exaggeration" becomes automatic, with scenarios for far, close and continuous zooming.
- `map-view`: "Layers menu on the map" no longer lists an exaggeration under 3D relief, and its scenario "3D relief is a display choice" no longer offers one.

## Impact

- **Code:**
  - `src/lib/rendering/fieldImage.ts`, or a small sibling module: a `terrainExaggeration(zoom)` curve beside `reliefExaggeration`;
  - `src/lib/editor/components/MapView.svelte`: the exaggeration follows the camera's zoom while 3D relief is on;
  - `src/lib/editor/components/MapLayers.svelte`: the slider is removed;
  - `src/lib/editor/stores/editorStore.svelte.ts`: `terrainExaggeration` is removed.
- **Tests:**
  - e2e `terrain3d.spec.ts`: the slider checks become zoom checks, and `tiltedOverSummit` no longer sets the slider;
  - a unit test for the curve.
- **Docs:** README, the display paragraph.
- **Not affected:** saved worlds, generation, tiles, the 2D map.
