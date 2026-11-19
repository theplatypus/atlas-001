# Design

## Context

- **Detail model.** add-zoom-detail made detailed elevation a pure function of a plain-data snapshot, `createWorldDetail(snapshot).elevation(x, y, level)` (`src/lib/world/detail/detail.ts`). It is the bicubic stored height, plus an amplitude (from a bilinear `amplitudeField`) times fBm octaves of the `${seed}::height::relief` surface noise. Octave k has weight 0.5^(k+1) and frequency 2^k / heightCell, one octave per level. The result is sign-locked to `landAt`.
- **Relief tiles.** They are 256-pixel RGBA images built in the tile worker (`reliefTile.ts`). They are sampled on the zoom lattice with a one-pixel margin and shaded by `shadeFromGradient`: one light, slope in metres per degree, strength 1.4, i.e. about ×155 in metres per metre.
- **Contours.**
  - At far zoom they are traced on the main thread from the stored height field (`src/lib/rendering/contours.ts`) into the `contours` GeoJSON source.
  - At close zoom they are traced in vector tiles from detailed elevation (`vectorTile.ts`) into the `contours` source-layer.
  - Both feed the `contour-line` layer and its `-detail` twin. Paint changes are mirrored onto the twin by the patched `setPaintProperty`.
- **Rivers.** The world stores them as `GRAPH_RIVERS` edges carrying `order` (Strahler), `distributary` and a `geometryId`. Their geometries are smoothed, meandering polylines (rivers spec).
- **Shapes from the comparison board.** The parameter values below were tuned on the board: the scratch prototype `zz-board.test.ts` on seed `cobalt-fjord-42`, at zooms 7, 10 and 13.

## Goals / Non-Goals

**Goals:**

- Keep every add-zoom-detail guarantee:
  - determinism, nothing stored;
  - seamless tiles;
  - level 0 equals stored at cell centres;
  - elevation sign-locked to the coast;
  - tiles under 50 ms at zoom 14 on a planet.
- One elevation function serves the relief tiles, the vector tiles, the place details and the pin, so all report the same carved terrain.

**Non-Goals:**

- Detailed river geometry. Rivers and valleys follow the stored lines, so a valley inherits any corner of its river line.
- Changing the stored height or the pipeline. Valleys exist only in the detail.
- GPU shading or 3D terrain.

## Decisions

**1. Redder spectrum.** Octave k gets weight 0.5·0.42^k and frequency 2^k / heightCell.

- Each octave then adds about 0.84 times the slope of the one before (0.42 × 2), so the shading converges instead of being dominated by the finest octave.
- Σ weights < 0.87 ≤ 1, so the existing amplitude bound still holds with |noise| ≤ 1.
- _Alternatives:_
  - Keep 0.5 and blur in the shader: rejected, it hides the noise without fixing the model the contours also read.
  - A persistence of 0.35: rejected, too smooth on the board at zoom 13.

**2. Soft ridges in mountains.** A mountain weight `m = clamp((amplitude - 120 m) / 400 m, 0, 1)` blends each octave towards a softened ridge, `1.6·(1 - sqrt(n² + 0.1)) - 0.55`, with weight `0.6·m·0.55^k`, so only the broad octaves ridge.

- _Alternatives:_
  - Sharp ridges (`1 - |n|`): rejected, they read as worms and crease lines on the board.
  - Slope-damped "erosion" octaves and domain warping: rejected, they gave terrace-like folds and smears, needed three noise samples per octave, and add little once valleys give the structure.

**3. C2 amplitude.** The amplitude field is sampled with a uniform cubic B-spline instead of bilinearly.

- The bilinear sampler's slope breaks at stored cell lines, where hillshading shows them as a grid.
- Elevation itself keeps Catmull-Rom, which must pass through stored values; the B-spline does not.
- The amplitude bound holds: a B-spline is a convex combination of the stored amplitudes.

**4. River-guided valleys.**

- **Snapshot.** It gains `rivers: { points: Position[]; order: number }[]`, built from the non-distributary river edges. Deltas are left flat. Nothing new is serialized.
- **Index.** `createWorldDetail` builds a uniform grid of segment buckets with a cell of one valley half-width at the highest order. Columns wrap on a planet, and distance is measured with longitude scaled by cos(latitude), the scale clamped near the poles.
- **Profile** at distance d from a segment of order o (heightCell = c, local amplitude a):
  - half-width `w = c·(0.06 + 0.05·o)`;
  - depth `D = a·min(1.5, 0.6 + 0.15·o)`;
  - floor share `f = clamp((o - 2)·0.12, 0, 0.45)`;
  - `t = max(0, (d/w - f)/(1 - f))`;
  - shape `(1 - t)^1.4` for o ≤ 2 (V-shaped), `1 - smoothstep(t)` above (flat floor);
  - several segments combine by taking the deepest carve, so confluences merge.
- **Calming.** The added relief is multiplied by `0.3 + 0.7·smoothstep(min(1, d_min/w))`.
- **Caps.**
  - The carve is scaled by `min(1, level/3)`, so it fades in from level 1 and level 0 is untouched.
  - It is capped at `0.7·max(0, uncarved)`.
  - The sign lock still applies after it.
- _Alternatives:_
  - Simulate erosion on the fly: rejected, it is not local, so tiles could not be computed independently.
  - Carve the stored height in the pipeline: rejected, it changes stored data and every downstream stage, which is a different change.

**5. Cartographic shading** (`shadeRelief(dzdx, dzdy, zoom)` in `fieldImage.ts`, used by relief tiles only).

- **Slope** in metres per metre, using 111 195 m per degree (the sphere the surface noise uses) and cos(latitude) for longitude.
- **Exaggeration** `ex(z) = clamp(5·2^((11 - z)/3), 5, 60)` at relief tile zoom z: about 40 at zoom 2, 13 at zoom 7, 6 at zoom 10 and 5 from zoom 12 on. Retuned from a first `clamp(3·2^((12 - z)/3), 3, 60)`, which left zoom 10–13 nearly flat on the in-app board.
- **Compression.** The exaggerated slope m is scaled to `m / (1 + m/1.5)`, tending to 1.5 (about 56°). _Found during implementation:_ uncompressed, a 0.2 grade at zoom 7 became 68°, steeper than the 45° light. Sunlit faces then dulled to 0.83, darker than plains, and every shaded face clamped to the same 0.35, flattening the mountains. With compression, sunlit faces stay at about 1.0 and shaded faces keep their detail. The cost: past saturation (beyond about a 10% grade at zoom 7), less exaggeration no longer means less contrast, so the spec's "eases off up close" scenario is stated for slopes up to a 5% grade.
- **Lights** from azimuths 315°, 270°, 0° and 225°, weighted 0.45, 0.2, 0.2 and 0.15, all at 45°. The shade is `s = (1 + 1.1·(h - sin 45°))·(1 - 0.22·sin(atan(|∇z|·ex)))`, clamped to [0.35, 1.2], where h is the weighted Lambert term.
- **Flat ground.** A zero gradient returns exactly 1, so flat ground keeps its ramp colour bit for bit.
- **Other field maps** keep `lambertShade`.
- _Alternative:_ MapLibre's `hillshade` layer with `multidirectional` illumination: rejected, it needs `raster-dem` tiles, whose seams add-zoom-detail already ruled out.

**6. Generalised contours.** `elevation(x, y, level, reliefLevel = level)` gains an optional level for the relief term, while the coast stays at `level`. Vector tiles trace contours from `elevation(x, y, level, max(0, level - 2))`.

- Positive contours lie where elevation ≥ 1, which is detailed land, so they never cross the detailed coast.
- At far zoom, contours are already traced from the stored field.

**7. Illuminated contours.**

- **Facing.** Each traced chain is split into runs by a quantised facing: the downslope direction at the segment midpoint, dotted with the north-west light, rounded to steps of 0.25 in [-1, 1]. The downslope direction comes from the elevation gradient at close zoom and the stored field's at far zoom. Each run carries a `facing` property; adjacent runs share their end point.
- **Paint.** In plain style the paint ignores `facing`. In illuminated style:
  - `line-color` interpolates from dark brown (-1) through the plain colour (0) to warm white (+1) on land, and from deep blue through the plain blue to a pale blue at sea, kept softer than on land so depth lines do not crowd the sea;
  - `line-width` scales by `0.5 + 1.2·|facing|`;
  - caps are round so runs join cleanly.
- **Style switch.** Switching style is a paint change only, with no retrace. The patched `setPaintProperty` carries it to the `-detail` twin.
- **State.** The editor store gains `contourStyle: 'plain' | 'illuminated'` (default plain), next to `contourInterval` and outside the per-stage views, like the interval.
- _Alternative:_ emulate Tanaka in the relief raster, as the board did: rejected, it couples contour styling to tile rebuilds and loses vector sharpness.

## Risks / Trade-offs

- [Valley carving cost: a bucket lookup and a few segment distances per sample] → Each tile gathers the segments within reach of its bounds once and passes them to the samples. The integer-keyed buckets avoid allocation. The 50 ms budget at zoom 14 on a planet is re-measured.
- _Measured_ on a planet at zoom 14, building in the worker in Chromium, on a loaded machine (load average about 5):
  - relief tiles: median 38 ms, 95th percentile 42 ms, one outlier at 52 ms (was 33-37 ms before this change);
  - vector tiles: median 17 ms, 95th percentile 25 ms;
  - relief PNGs average about 34 KB at zoom 14, so the 300-tile LRU stays near 10 MB.
- _How the budget was kept:_
  - tiles sample a `within(bounds)` view of the detail that holds only the river segments whose own valley can reach the tile; answers are identical, since a carve is the deepest of the segments in reach;
  - candidate lists are reused without allocation;
  - the 4x4 samplers no longer allocate weights or recompute column indices.
  - Before these, relief tiles took 66 ms in Node with rivers.
- [Valleys inherit the corners of stored river lines] → Accepted until detailed meanders (deferred). The stored lines are already smoothed and meandering, and corners only show at the deepest zooms.
- [Splitting contours by facing multiplies line features] → Facing has only 9 classes and runs are split only where the class changes. The tile byte size is checked against the LRU estimate.
- [The far-zoom look changes (exaggeration about ×38–60 instead of ×155)] → Intended. The e2e checks of relief look at sources and visibility, not pixels.
- [Generalised contours are smoother than the shading at the same zoom] → Intended: it is the usual cartographic generalisation.

## Migration Plan

None. The world format is unchanged, and only the display and the detail functions change. Rollback is reverting the change; nothing is stored.

## Open Questions

- None left open: the exaggeration curve was retuned on an in-app board at zooms 2, 5, 7, 10 and 13 (decision 5), and the light weights were kept.
