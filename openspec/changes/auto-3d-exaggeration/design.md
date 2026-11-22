# Design

## Context

See proposal.md for the motivation.

**Today:**

- `editor.terrainExaggeration` (1 to 5, 1.5 by default) is bound to a range input in `MapLayers.svelte`, shown only while 3D relief is on.
- A `$effect` in `MapView.svelte` calls `map.setTerrain({ source: 'terrain-dem', exaggeration })` whenever 3D relief or the value changes.
- The 2D relief shading has its own curve, `reliefExaggeration(zoom)` in `src/lib/rendering/fieldImage.ts`: 2.5× to 20×, less the closer one looks.

**MapLibre (6.17).**

- `terrain.exaggeration` is a plain number in the style spec. Zoom expressions are not supported.
- `setTerrain` destroys and rebuilds the `Terrain` object and its render-to-texture resources on every call, which is too heavy for every frame of a zoom.
- The live `Terrain` object has a public `exaggeration` field, which the terrain shaders read as a uniform each frame. `getTerrain()` returns its `options`.

**Zooms.**

- A region preset fills the view at about zoom 3 to 4; a planet at about zoom 1 to 2.
- Detail starts around zoom 5.
- At zoom 12 a view spans a few tens of kilometres, where real slopes read without help.

## Goals / Non-Goals

**Goals:**

- An exaggeration that follows the zoom, and the slider removed.
- At least 3× with a whole region in view, and exactly 1× from zoom 12 in.
- No step while zooming, no tile rebuilt, and no visible camera jump.

**Non-Goals:**

- A user multiplier on top of the automatic value. It can come back later if wanted.
- Changing the 2D shading curve.

## Decisions

### 1. The curve

`terrainExaggeration(zoom) = clamp(1.5 · 2^((9 − zoom) / 2.5), 1, 5)`

| Zoom         | 2   | 4   | 6   | 7   | 9   | 11  | ≥ 11.6 |
| ------------ | --- | --- | --- | --- | --- | --- | ------ |
| Exaggeration | 5   | 5   | 3.4 | 2.6 | 1.5 | 1.1 | 1      |

- **Smooth.** It halves every 2.5 zoom levels: about 7 % per quarter zoom level, well under a fifth.
- **Monotone,** and clamped to the spec's bounds.
- **Kept today's default** at zoom 9, 1.5×.
- **Next to `reliefExaggeration`.** It lives in `src/lib/rendering/fieldImage.ts`, beside the shading curve, so both curves sit side by side. It is exported and unit-tested.
- The constants (1.5, 9, 2.5, 5) are tuned by eye in apply. The spec only fixes ≥ 3× at a whole region, 1× from zoom 12, between 1× and 5×, monotone and smooth.

### 2. Following the zoom without rebuilding the terrain

**Turning 3D relief on, or rebuilding the DEM source,** still calls `setTerrain({ source, exaggeration: terrainExaggeration(map.getZoom()) })`.

**While 3D relief is on,** a `zoom` handler on the map sets:

- `map.terrain.exaggeration`;
- `map.terrain.options.exaggeration`, so `getTerrain()` reports it;

and calls `triggerRepaint()`. The handler does nothing when the value is unchanged, which is the case under 1× or at 5×. It is removed when 3D relief is turned off.

**Fallback.** Apply checks that this direct update is safe. If camera elevation, picking or `queryTerrainElevation` lag behind, the handler instead calls `setTerrain` on `zoomend`, and on `zoom` only when the value has moved by more than 5 %. Either way no DEM tile is rebuilt, since the exaggeration is applied when the terrain is drawn.

### 3. Removing the control

- The range input and its output go from `MapLayers.svelte`.
- `terrainExaggeration` goes from the editor store.
- Nothing saved referred to it, so there is nothing to migrate.

### 4. Tests

**Unit test:** the curve is monotone, never above 5, 1 from zoom 12 in, at least 3 at the zoom a region preset opens at, and changes by less than a fifth per quarter zoom level.

**E2E (`terrain3d.spec.ts`):**

- **"3D relief raises the map, and the exaggeration stretches it"** becomes:
  - at two zooms, `getTerrain().exaggeration` equals the curve;
  - the summit stands higher above the plain in proportion, by `queryTerrainElevation` at a fixed point.
- **The menu:** no `terrain-exaggeration` control, on or off.
- **Zooming:** one zoom step builds no more DEM tiles than the same step with 3D relief at a fixed exaggeration would. In practice: an exaggeration change alone, with no move, builds none.
- **`tiltedOverSummit`** no longer fills 5×. It relies on the zoom's own value: at `thresholdZoom + 1` (about zoom 6), that is about 3.4×. The picking, ruler and click tests that use it must still pass.
- **The whole suite.**

## Risks / Trade-offs

- **[Changing the exaggeration under the camera makes the view bob as it zooms]** → Mitigation: the curve is gentle, about 7 % per quarter zoom level. MapLibre keeps the camera's centre on the terrain each frame. Check by eye while zooming over a range in 3D.
- **[Writing to `map.terrain` relies on a field MapLibre does not document as settable]** → Mitigation: the `setTerrain`-on-`zoomend` fallback in decision 2, chosen in apply if anything misbehaves. A MapLibre upgrade is covered by the e2e checks of `getTerrain().exaggeration` and of heights.
- **[Someone wanted 3D at true scale from afar, or more drama up close]** → Accepted for now. A multiplier can be added later without changing the curve.

## Migration Plan

Nothing to migrate: the slider's value was never saved. Rollback restores the slider and the store field.

## Open Questions

_None._ The curve constants are tuned in apply within the spec's bounds.
