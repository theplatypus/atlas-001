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

`terrainExaggeration(zoom) = clamp(2^((12 − zoom) / 1.8), 1, 10)`

| Zoom         | 2   | 4   | 6   | 8   | 9   | 10  | ≥ 12 |
| ------------ | --- | --- | --- | --- | --- | --- | ---- |
| Exaggeration | 10  | 10  | 10  | 4.7 | 3.2 | 2.2 | 1    |

- **Why 10× and this slope.** The first curve, `clamp(1.5 · 2^((9 − zoom) / 2.5), 1, 5)`, was tried first and kept today's 1.5× at zoom 9. On before/after boards it changed almost nothing from afar. Even 10× at zoom 4 barely shows on a whole region, since a 3 km range is tiny in a view of about 1,000 km. At zoom 6, where ranges are looked at, the first curve gave only 3.4×, while 10× read clearly. The user chose a cap of 10× and this curve, which also lifts zoom 9 from 1.5× to 3.2×.
- **Smooth.** It halves every 1.8 zoom levels: about 10 % per quarter zoom level, under a fifth.
- **Monotone,** and clamped to the spec's bounds of 1× and 10×.
- **Next to `reliefExaggeration`.** It lives in `src/lib/rendering/fieldImage.ts`, beside the shading curve, so both curves sit side by side. It is exported and unit-tested.

### 2. Following the zoom without rebuilding the terrain

**Turning 3D relief on, or rebuilding the DEM source,** still calls `setTerrain({ source, exaggeration: terrainExaggeration(map.getZoom()) })`.

**Tried first, and dropped:** updating the live terrain in place. A `zoom` handler set `map.terrain.exaggeration` and `map.terrain.options.exaggeration`, then triggered a repaint. That changed the drawing, but MapLibre's `TerrainCoverage` keeps the exaggeration it was built with. Elevation queries and picking therefore stayed at the old value: heights did not scale, and clicks and drags on tilted ground landed off.

**Tried second, and dropped: `setTerrain` while zooming.** A `setTerrain` on `zoomend`, and on `zoom` whenever the value had moved by more than 5 %, kept queries right. But the user found that tilting, then zooming, threw the view about like a roller coaster. Per-frame measures over a range at a 65° pitch showed why. MapLibre holds the camera on the height of the ground at the centre (about 50 km there at 10×) while it moves, and re-anchors it whenever the terrain changes:

- **Stepwise `setTerrain`** dropped that height by 2 to 5 km at each step. The summit moved _down_ the screen while zooming in toward it, and the zoom itself went back by hundredths. The same 14 wheel clicks reached zoom 7.3 instead of 9.8.
- **Per-frame in-place updates** were smooth, but the final re-anchor threw the view 85 px and a quarter zoom level.

**Applied: nothing changes while the camera moves; the relief eases once it rests.**

- On `movestart`, any pending or running ease stops.
- On `moveend`, after the camera has been still for 250 ms (each wheel click ends a move), the exaggeration eases from its current value to the zoom's over 400 ms, with a smoothstep:
  - each frame sets `map.terrain.exaggeration` for the drawing;
  - the centre is unclamped from the ground (`setCenterClampedToGround(false)`) and its elevation is set to the ground's own height times the current value, so the camera rides on the ground at the centre instead of being re-anchored to the stale query terrain.
- At the end, `setTerrain({ source, exaggeration })` brings queries and picking up to date. The centre is clamped again, and `jumpTo` puts the camera back at its centre, zoom, pitch and bearing before anything is drawn. The summit moved 4 px between the start and the end of an ease from 10× to 5.8×.
- The ease's own camera moves carry a marker, so they neither stop nor restart it.
- A user move during an ease stops it where it got to. What is drawn and what is queried may then differ until the next rest finishes the ease.
- Turning 3D relief off or rebuilding the DEM source cancels any ease.

During a gesture the camera behaves exactly as over fixed terrain. No DEM tile is rebuilt: the exaggeration is applied when the terrain is drawn.

### 3. Removing the control

- The range input and its output go from `MapLayers.svelte`.
- `terrainExaggeration` goes from the editor store.
- Nothing saved referred to it, so there is nothing to migrate.

### 4. Tests

**Unit test:** the curve is monotone, never above 10, 1 from zoom 12 in, at least 3 at the zoom a region preset opens at, and changes by less than a fifth per quarter zoom level.

**E2E (`terrain3d.spec.ts`):**

- **"3D relief raises the map, and the exaggeration stretches it"** becomes:
  - at two zooms, `getTerrain().exaggeration` equals the curve;
  - the summit stands higher above the plain in proportion, by `queryTerrainElevation` at a fixed point.
- **The menu:** no `terrain-exaggeration` control, on or off.
- **Zooming:** one zoom step builds no more DEM tiles than the same step with 3D relief at a fixed exaggeration would. In practice: an exaggeration change alone, with no move, builds none.
- **`tiltedOverSummit`** no longer fills the slider. Its view, about zoom 6, now gets 10×, the strongest raise the map applies and the hardest case for picking under the cursor.
  - With the first curve's 3.4×, the click test's parallax between raised and flat ground was only 0.040°, under its 0.05° threshold; at 10× it passes.
  - The drag test's 0.02° tolerance was about a pixel or two on tilted ground, and the landing missed it by 0.001° to 0.002° at 3.4× and 10× alike. Its tolerance is now what two pixels cover on the ground where the point is released, and at least 0.02°.
- **The whole suite.**

## Risks / Trade-offs

- **[Changing the exaggeration under the camera makes the view bob as it zooms]** → Mitigation: the curve is gentle, about 10 % per quarter zoom level. MapLibre keeps the camera's centre on the terrain each frame. Check by eye while zooming over a range in 3D.
- **[Writing to `map.terrain` relies on a field MapLibre does not document as settable]** → Mitigation: the `setTerrain`-on-`zoomend` fallback in decision 2, chosen in apply if anything misbehaves. A MapLibre upgrade is covered by the e2e checks of `getTerrain().exaggeration` and of heights.
- **[Someone wanted 3D at true scale from afar, or more drama up close]** → Accepted for now. A multiplier can be added later without changing the curve.

## Migration Plan

Nothing to migrate: the slider's value was never saved. Rollback restores the slider and the store field.

## Open Questions

_None._ The curve constants are tuned in apply within the spec's bounds.
