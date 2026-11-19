# Design

## Context

See proposal.md for the motivation.

**Contours today.**

- **Far zoom.** `traceContours` (`src/lib/rendering/contours.ts`) returns a GeoJSON source `contours`: one MultiLineString per level and facing class, with properties `level`, `kind` (`elevation` or `depth`), `index` and `facing`.
- **Close zoom.** Vector tiles (`vectorTile.ts`) carry a `contours` layer of LineStrings with the same properties, each chain split into stretches by `splitByFacing`.
- **Drawing.** The `contour-line` layer draws both through the twin mechanism (`DETAIL_TWINS` in `MapView.svelte`): the far layer stops at the threshold zoom and its `-detail` twin, reading the tile source, starts there. The style (plain or illuminated) is a paint change.
- **Contour preferences.** `contourInterval` and `contourStyle` live in the editor store, outside the view settings, so changing stage does not change them.

**Text.** The map style (`MapView.svelte`, `style: { version: 8, sources: {} … }`) declares no `glyphs`, and no layer draws text. MapLibre draws text only from SDF glyph files (protobuf, one per 256-codepoint range per font stack) fetched from the style's `glyphs` URL.

**Tooling already installed.**

- `@mapbox/tiny-sdf` 2.x and `pbf` 5.x, both dependencies of `maplibre-gl`;
- Playwright's Chromium, which has a canvas;
- no font files in the repository.

## Goals / Non-Goals

**Goals:**

- Index contours labelled with their height, at both zooms, in both styles, in 2D, on the globe and in 3D.
- Fonts served from the app's own static files, with no network dependency on another origin.
- A small, reproducible glyph build: one font and one range.

**Non-Goals:**

- Other labels (region names, places). The glyph setup makes them possible later, with more ranges if needed.
- Labelling every contour, or units in the label.
- Localised number formatting: heights are written as plain digits.

## Decisions

### 1. Glyphs: Noto Sans Regular, Latin-1, built once by a script and committed

**The output.**

- `static/glyphs/Noto Sans Regular/0-255.pbf` (about 50–80 KB), with the font's `OFL.txt` beside it.
- Labels use only digits, so MapLibre never asks for another range.
- The style sets `glyphs` to `${location.origin}${base}/glyphs/{fontstack}/{range}.pbf`, with `base` from `$app/paths`, since MapLibre needs an absolute template and the `{fontstack}` and `{range}` tokens kept literal.

**The script** (`scripts/build-glyphs.mjs`, run by hand with `node scripts/build-glyphs.mjs <font.ttf>`):

1. Launch Playwright's Chromium and load the font as a `FontFace` from the given file.
2. Render codepoints 0–255 with TinySDF, using MapLibre's glyph conventions: font size 24, buffer 3, radius 8, cutoff 0.25.
3. Convert metrics as MapLibre does for its locally rendered glyphs: `width`, `height`, `left` and `advance` from TinySDF, and `top = glyphTop − 27`, so that the files and MapLibre agree on placement.
4. Encode the glyphs protobuf with `pbf`: `glyphs { stacks = 1 { name = 1, range = 2, glyphs = 3 { id = 1, bitmap = 2, width = 3, height = 4, left = 5, top = 6, advance = 7 } } }`.
5. Write the file.

The script records the font's source URL (the Noto project's release of Noto Sans Regular) and its SHA-256 and checks it. The TTF itself is not committed. Downloading it is a one-time step at apply time, with the user's approval.

`@mapbox/tiny-sdf` and `pbf` become explicit dev dependencies at the versions already installed, so the script does not rely on MapLibre's transitive dependencies.

**Alternatives considered:**

- _A public glyph server:_ declined by the user, since it depends on another origin.
- _Prebuilt glyph files from the OpenMapTiles fonts release:_ no build step, but a large archive and binaries of unclear origin.
- _Native `fontnik`:_ a native build, fragile across Node versions.
- _Labels drawn as images on a canvas (`styleimagemissing` and `icon-image`):_ needs no glyphs at all, but every future text layer would need the same trick, and collision and halo would be hand-made.

### 2. Label features: whole index lines in the contour sources

Labels need long lines, so they cannot sit on the facing stretches.

- **Far zoom.** `traceContours` adds, for each index level, one MultiLineString of the whole traced lines (quantised like the others), with properties `{ label: true, level, kind, height: |level| }`.
- **Close zoom.** `buildVectorTile` adds, for each index level, every simplified chain unsplit to the `contours` layer, with the same properties.
- **Kept out of the line layers.** `contour-line` and its twin get the filter `["!=", ["get", "label"], true]`, so label lines are never drawn as lines. The facing stretches are unchanged, so styles still switch without retracing.

The extra cost is the index chains once more, a quarter of the lines, which is negligible against tracing.

**Alternative considered:** a separate source and tile layer for labels. It is cleaner in principle, but needs a second GeoJSON source, a second tile layer and another twin mapping for the same data.

### 3. The label layer

- **Layer.** `contour-label`, type `symbol`, filter `["==", ["get", "label"], true]`, added after rivers and lakes (so labels read over them) and before selection and handles. Its close-zoom twin comes from `DETAIL_TWINS` (`'contour-label': 'contours'`).
- **Layout:**
  - `symbol-placement: line`, `symbol-spacing: 320`, `text-max-angle: 25`, `text-keep-upright: true`, `text-padding: 4`;
  - `text-field: ["to-string", ["get", "height"]]`, `text-font: ["Noto Sans Regular"]`;
  - `text-size` from 10 px at zoom 4 to 12 px at zoom 10.
- **Paint:**
  - `text-color` a darker brown on land and a darker blue at sea than the plain line colours, for contrast;
  - `text-halo-color` translucent white, `text-halo-width: 1.2`.
- **No overlap.** MapLibre's symbol collision keeps labels from overlapping one another.
- **Visibility.** `visible` only while `showContours && contourLabels`, set by an effect, like the other overlays. Toggling changes only layout visibility, so nothing is retraced or rebuilt.

### 4. The preference

- `contourLabels = $state(true)` in the editor store, beside `contourStyle`: a way of reading contours, not part of what a stage shows, so views do not change it.
- `MapLayers.svelte` shows the checkbox "Contour heights" (`data-testid="contour-labels"`) under the interval and style, only while contours are shown.

### 5. Tests

**Unit tests:**

- far `traceContours` and close `buildVectorTile` emit label features only for index levels, as whole lines (each label line is the concatenation of that level's stretches, with no gap), with `height = |level|`;
- the glyph file decodes: stack name, range `0-255`, digits 48–57 present with non-empty bitmaps of size `(width + 6) × (height + 6)`.

**E2E:**

- with contours on, `queryRenderedFeatures` on the label layers returns labels whose text is an index level's height, at far and at close zoom;
- unchecking removes them while `contour-line` features stay the same;
- the checkbox is only offered while contours are shown;
- every glyph request goes to the app's origin;
- labels render on the globe and in 3D relief, with no console errors.

**Screenshots:** labels on the relief map at zooms 6, 9 and 12, sent to the user.

## Risks / Trade-offs

- **[Glyph metrics off by a few pixels if the conversion does not match MapLibre's]** → Mitigation: follow MapLibre's own local-glyph conversion (step 3), and check by eye that digits sit centred on their line at two sizes.
- **[Labels clipped or doubled at vector tile edges]** → MapLibre's symbol placement and cross-tile index handle line labels across tiles. Labels too close to a tile edge are dropped rather than cut, which is accepted.
- **[Dense mountains: few labels fit among the contours]** → Collision drops labels that do not fit. Index lines only and a 320 px spacing keep it readable.
- **[A codepoint outside 0–255 would make MapLibre request a missing range, a 404]** → The text is digits only. A test asserts that the text field yields only digits.
- **[The font's licence]** → SIL OFL 1.1 allows bundling and conversion. `OFL.txt` ships beside the glyphs, and the README credits it.
